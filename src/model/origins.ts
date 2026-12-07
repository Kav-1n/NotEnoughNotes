import * as Y from 'yjs';
import type { Unsubscribe } from '@/lib/emitter';

/**
 * Transaction origins and durability policies (ADR-0003 §4 as amended A4 F1 & F2; ARCHITECTURE §6.2).
 * `model` never imports `@tiptap/*`; `features/text` registers its `ySyncPluginKey` via `registerText`.
 */

export const LOCAL_ORIGIN = 'local' as const;
export const SYSTEM_ORIGIN = 'system' as const;
export const SEED_ORIGIN = 'seed' as const;
export const AUDIO_ORIGIN = 'audio' as const;
export const REMOTE_ORIGIN = 'remote' as const;
export const TAB_ORIGIN = 'tab' as const;
export const LOAD_ORIGIN = 'load' as const;

export const STRING_ORIGINS = [
  LOCAL_ORIGIN,
  SYSTEM_ORIGIN,
  SEED_ORIGIN,
  AUDIO_ORIGIN,
  REMOTE_ORIGIN,
  TAB_ORIGIN,
  LOAD_ORIGIN,
] as const;

export type StringOrigin = (typeof STRING_ORIGINS)[number];

export type WriteOrigin = 'local' | 'system' | 'seed' | 'audio';

export type OriginKind =
  | 'local'
  | 'text'
  | 'system'
  | 'seed'
  | 'audio'
  | 'remote'
  | 'tab'
  | 'load';

export interface OriginPolicy {
  readonly persist: boolean;
  readonly local: boolean;
  readonly userEdit: boolean;
}

export interface OriginRegistry {
  registerText(origin: object): void;
  classify(origin: unknown): OriginKind;
  attach(manager: Y.UndoManager): Unsubscribe;
  isTextOrigin(origin: unknown): boolean;
}

/**
 * Encodes the ADR-0003 §4 durability/dirty table for each classified `OriginKind`.
 * Note: `'remote'` returns `persist: false` for `DocStore`'s `updateV2` listener because
 * `DocStore.applyRemote` commits its own `{ local: false, userEdit: false }` op row before applying.
 */
export function originPolicy(kind: OriginKind): OriginPolicy {
  switch (kind) {
    case 'local':
    case 'text':
    case 'audio':
      return { persist: true, local: true, userEdit: true };
    case 'system':
      return { persist: true, local: true, userEdit: false };
    case 'seed':
      return { persist: true, local: false, userEdit: false };
    case 'remote':
    case 'tab':
    case 'load':
      return { persist: false, local: false, userEdit: false };
  }
}

/**
 * Creates a pure per-app `OriginRegistry` (ARCHITECTURE §6.2).
 * `registerText` is idempotent and adds the origin to every currently attached `Y.UndoManager`
 * as well as managers attached later via `attach()`.
 */
export function createOriginRegistry(): OriginRegistry {
  const textOrigins = new Set<object>();
  const attachedManagers = new Set<Y.UndoManager>();

  return {
    registerText(origin: object): void {
      if (textOrigins.has(origin)) {
        return;
      }
      textOrigins.add(origin);
      for (const manager of attachedManagers) {
        manager.addTrackedOrigin(origin);
      }
    },

    classify(origin: unknown): OriginKind {
      if (
        origin === 'local' ||
        origin === 'system' ||
        origin === 'seed' ||
        origin === 'audio' ||
        origin === 'remote' ||
        origin === 'tab' ||
        origin === 'load'
      ) {
        return origin;
      }
      if (origin instanceof Y.UndoManager) {
        return 'local';
      }
      if (typeof origin === 'object' && origin !== null && textOrigins.has(origin)) {
        return 'text';
      }
      // Invariant D9: unknown or unregistered origins classify as `'local'` (`persist: true, local: true, userEdit: true`).
      return 'local';
    },

    attach(manager: Y.UndoManager): Unsubscribe {
      attachedManagers.add(manager);
      for (const origin of textOrigins) {
        manager.addTrackedOrigin(origin);
      }
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        attachedManagers.delete(manager);
      };
    },

    isTextOrigin(origin: unknown): boolean {
      return typeof origin === 'object' && origin !== null && textOrigins.has(origin);
    },
  };
}
