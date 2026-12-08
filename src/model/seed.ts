import * as Y from 'yjs';
import type { DocId } from './docId';

/**
 * Frozen Welcome seed bundle types and deterministic builder (ADR-0003 §1 as amended A4 F2; B2 §2).
 * B2 ships no placeholder Welcome content (`RESERVED_CLIENT_IDS` stays empty until B13).
 */

export interface SeedUpdate {
  readonly docId: DocId;
  readonly updateV2: Uint8Array;
}

export interface SeedBundle {
  readonly id: string;
  readonly clientId: number;
  readonly updates: readonly SeedUpdate[];
}

// region B13 ids
export const WELCOME_NOTEBOOK_ID = 'Welcome000000001';
export const WELCOME_SEED_ID = 'welcome-v1';
export const WELCOME_SEED_CLIENT_ID = 0x7e57_0001;
// endregion B13 ids

/**
 * Reserved Yjs client IDs owned by shipped frozen seed bundles.
 * Empty in B2; B13 adds its Welcome bundle client ID.
 */
export const RESERVED_CLIENT_IDS: ReadonlySet<number> = new Set<number>([
  // region B13 reserved
  WELCOME_SEED_CLIENT_ID,
  // endregion B13 reserved
]);

export function isReservedClientId(clientId: number, extraReserved?: ReadonlySet<number>): boolean {
  return RESERVED_CLIENT_IDS.has(clientId) || (extraReserved?.has(clientId) ?? false);
}

export interface BuildSeedBundleOptions {
  readonly id: string;
  readonly clientId: number;
  readonly populate: (openDoc: (docId: DocId) => Y.Doc) => void;
}

/**
 * Deterministically builds a `SeedBundle` with a fixed Yjs `clientID` so repeated builds
 * produce byte-identical V2 updates.
 */
export function buildSeedBundle(options: BuildSeedBundleOptions): SeedBundle {
  const { id, clientId, populate } = options;
  if (!Number.isInteger(clientId) || clientId <= 0 || clientId > 0x7fff_ffff) {
    throw new RangeError(
      `Seed clientId must be a positive 31-bit integer, got ${String(clientId)}.`,
    );
  }

  const docs = new Map<DocId, Y.Doc>();
  const openDoc = (docId: DocId): Y.Doc => {
    let doc = docs.get(docId);
    if (doc === undefined) {
      doc = new Y.Doc({ guid: docId, gc: true });
      doc.clientID = clientId;
      docs.set(docId, doc);
    }
    return doc;
  };

  populate(openDoc);

  const sortedIds = [...docs.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const updates: SeedUpdate[] = [];
  for (const docId of sortedIds) {
    const doc = docs.get(docId);
    if (doc === undefined) continue;
    const updateV2 = Y.encodeStateAsUpdateV2(doc);
    updates.push({ docId, updateV2 });
    doc.destroy();
  }

  return {
    id,
    clientId,
    updates,
  };
}
