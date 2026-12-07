import type * as Y from 'yjs';
import type { DocKind } from './docId';
import { SYSTEM_ORIGIN } from './origins';

/**
 * Document schema versions and convergent migration runner (ADR-0003 §8, B2 §2, Invariant D4).
 */

export const CURRENT_SCHEMA: Readonly<Record<DocKind, number>> = {
  lib: 1,
  prefs: 1,
  nb: 1,
  pg: 1,
} as const;

export type MigrationStep = (doc: Y.Doc) => void;

export interface KindMigrationSpec {
  readonly targetSchema: number;
  /** Keyed by `fromSchema` (`1` migrates v1 -> v2, `2` migrates v2 -> v3, etc.). */
  readonly steps: Readonly<Record<number, MigrationStep>>;
}

export type MigrationsMap = Partial<Readonly<Record<DocKind, KindMigrationSpec>>>;

export type MigrationResult =
  | { readonly status: 'empty'; readonly schema: number; readonly readOnly: false }
  | { readonly status: 'current'; readonly schema: number; readonly readOnly: false }
  | {
      readonly status: 'migrated';
      readonly fromSchema: number;
      readonly schema: number;
      readonly readOnly: false;
    }
  | {
      readonly status: 'newer-schema';
      readonly schema: unknown;
      readonly targetSchema: number;
      readonly readOnly: true;
    };

function isDocCompletelyEmpty(doc: Y.Doc): boolean {
  if (doc.store.clients.size > 0) {
    return false;
  }
  for (const sharedType of doc.share.values()) {
    const asMap = sharedType as unknown as { readonly size?: number; readonly length?: number };
    if (
      (typeof asMap.size === 'number' && asMap.size > 0) ||
      (typeof asMap.length === 'number' && asMap.length > 0)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Runs convergent schema migrations on `doc` in a single `'system'` transaction when `meta.schema < targetSchema`.
 * - A completely empty doc is untouched so opening an unstored doc writes nothing (ARCHITECTURE §6.2).
 * - A doc with `meta.schema > targetSchema` (or a non-integer `meta.schema`) is untouched and reported
 *   `readOnly: true` (Invariant D4).
 */
export function runMigrations(
  doc: Y.Doc,
  kind: DocKind,
  migrations?: MigrationsMap,
): MigrationResult {
  const custom = migrations?.[kind];
  const targetSchema = custom?.targetSchema ?? CURRENT_SCHEMA[kind];

  if (isDocCompletelyEmpty(doc)) {
    return { status: 'empty', schema: targetSchema, readOnly: false };
  }

  const meta = doc.getMap('meta');
  const hasExplicitSchema = meta.has('schema');
  const rawSchema = meta.get('schema');

  if (hasExplicitSchema) {
    if (typeof rawSchema !== 'number' || !Number.isInteger(rawSchema) || rawSchema < 1) {
      return {
        status: 'newer-schema',
        schema: rawSchema,
        targetSchema,
        readOnly: true,
      };
    }
    if (rawSchema > targetSchema) {
      return {
        status: 'newer-schema',
        schema: rawSchema,
        targetSchema,
        readOnly: true,
      };
    }
  }

  const currentSchema = typeof rawSchema === 'number' ? rawSchema : 1;
  if (currentSchema === targetSchema) {
    return { status: 'current', schema: currentSchema, readOnly: false };
  }

  const steps = custom?.steps ?? {};
  for (let v = currentSchema; v < targetSchema; v++) {
    if (steps[v] === undefined) {
      throw new Error(
        `Missing migration step for "${kind}" from schema v${String(v)} to v${String(v + 1)}.`,
      );
    }
  }

  doc.transact(() => {
    for (let v = currentSchema; v < targetSchema; v++) {
      const step = steps[v];
      step?.(doc);
    }
    meta.set('schema', targetSchema);
  }, SYSTEM_ORIGIN);

  return {
    status: 'migrated',
    fromSchema: currentSchema,
    schema: targetSchema,
    readOnly: false,
  };
}
