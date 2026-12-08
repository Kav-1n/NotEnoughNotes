import type { Engine } from '@/engine/types';
import type { Unsubscribe } from '@/lib/pure/geometry';
import { DEFAULT_TEXT_STYLE } from './style';
import type { TextSnapshot } from './types';
import type { TextController } from './controller';

export const INITIAL_SNAPSHOT: TextSnapshot = {
  editing: null,
  marks: { bold: false, italic: false, underline: false, strike: false },
  block: 'paragraph',
  list: null,
  face: DEFAULT_TEXT_STYLE.face,
  size: DEFAULT_TEXT_STYLE.size,
  color: DEFAULT_TEXT_STYLE.color,
  handleArmed: null,
  linkPrompt: null,
};

export interface TextState {
  subscribe(cb: () => void): Unsubscribe;
  getSnapshot(): TextSnapshot;
}

export interface MutableTextState extends TextState {
  set(patch: Partial<TextSnapshot>): void;
}

export function createTextState(onChange: () => void): MutableTextState {
  let snapshot = INITIAL_SNAPSHOT;
  const listeners = new Set<() => void>();
  return {
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getSnapshot: () => snapshot,
    set(patch) {
      const next = { ...snapshot, ...patch };
      if (
        (Object.keys(next) as (keyof TextSnapshot)[]).every((k) => Object.is(next[k], snapshot[k]))
      )
        return;
      snapshot = next;
      onChange();
      for (const l of [...listeners]) l();
    },
  };
}

const states = new WeakMap<Engine, TextState>();
const controllers = new WeakMap<Engine, TextController>();

export function bindText(engine: Engine, state: TextState, controller: TextController): () => void {
  states.set(engine, state);
  controllers.set(engine, controller);
  return () => {
    states.delete(engine);
    controllers.delete(engine);
  };
}

/** `null` before the extension factory runs and after `destroy()`. */
export function textStateOf(engine: Engine): TextState | null {
  return states.get(engine) ?? null;
}

export function textControllerOf(engine: Engine): TextController | null {
  return controllers.get(engine) ?? null;
}
