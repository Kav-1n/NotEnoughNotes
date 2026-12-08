/**
 * Gesture events for app-side watchers (B12 item 7, J8): the Test Pad chips, the HUD's hold-repeat pill, the
 * finger-draw tip and B13's onboarding read the engine's `'gesture'` topic through `subscribeGestureEvents`, which
 * hands each new event over exactly once (by `GestureSnapshot.seq`).
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { Engine, GestureEvent } from '../types';

/** The seven Test Pad chips (J8, `11-settings.md` §2.3), in display order. */
export const CHIP_KINDS = [
  'undo2',
  'redo3',
  'scroll1',
  'longPress1',
  'palm',
  'scribbleErase',
  'holdShape',
] as const;

export type ChipKind = (typeof CHIP_KINDS)[number];

export function isChipKind(kind: string): kind is ChipKind {
  return (CHIP_KINDS as readonly string[]).includes(kind);
}

/**
 * Calls `cb` with every gesture event emitted after this call, in order. The engine emits its topics synchronously,
 * so no event is skipped; a snapshot whose `seq` did not move is not a new event.
 */
export function subscribeGestureEvents(
  engine: Pick<Engine, 'subscribe' | 'getSnapshot'>,
  cb: (event: GestureEvent) => void,
): Unsubscribe {
  let seq = engine.getSnapshot('gesture').seq;
  return engine.subscribe('gesture', () => {
    const snap = engine.getSnapshot('gesture');
    if (snap.seq === seq) return;
    seq = snap.seq;
    if (snap.last !== null) cb(snap.last);
  });
}
