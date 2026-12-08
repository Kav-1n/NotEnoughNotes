/**
 * Contact tokens (ARCH §7.1; ADR-0006 §1 "Lifecycle safety"; B1b item 8, E4).
 *
 * Every contact that is not a palm holds one `scheduler.beginContact()` token: pen and mouse contacts that reach a
 * tool, a claim or a pan, and touch contacts that drive a gesture, a claim or a tool or wait for the palm shield's
 * verdict (B1b-fix ruling 7.2). Background work then yields while a pen or finger is down. The token's unsubscribe
 * must run exactly once, whatever ends the contact: `pointerup`, `pointercancel`, `lostpointercapture`, `blur`,
 * hidden, palm reclassification or rejection, or `engine.destroy()`. This registry is the single place that holds
 * and releases them.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';

export interface ContactTokens {
  /** Takes a token for `pointerId`; a second acquire for a live id is a no-op. */
  acquire(pointerId: number): void;
  /** Releases the token of `pointerId`; returns `false` when it holds none (already released). */
  release(pointerId: number): boolean;
  /** Releases every live token (destroy). */
  releaseAll(): void;
  has(pointerId: number): boolean;
  /** Number of live tokens. */
  readonly live: number;
}

export function createContactTokens(begin: () => Unsubscribe): ContactTokens {
  const tokens = new Map<number, Unsubscribe>();
  const runOnce = (unsub: Unsubscribe): void => {
    try {
      unsub();
    } catch (error) {
      console.error('[engine] contact token release failed', error);
    }
  };
  return {
    acquire(pointerId) {
      if (tokens.has(pointerId)) return;
      tokens.set(pointerId, begin());
    },
    release(pointerId) {
      const unsub = tokens.get(pointerId);
      if (unsub === undefined) return false;
      tokens.delete(pointerId);
      runOnce(unsub);
      return true;
    },
    releaseAll() {
      const all = [...tokens.values()];
      tokens.clear();
      for (const unsub of all) runOnce(unsub);
    },
    has(pointerId) {
      return tokens.has(pointerId);
    },
    get live() {
      return tokens.size;
    },
  };
}
