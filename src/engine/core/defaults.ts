import { monotonicNow, type Clock } from '@/lib/clock';
import { createEmitter } from '@/lib/emitter';
import { createFrameSource } from '@/lib/scheduler';
import { BALLPOINT_DEFAULT_STYLE, BALLPOINT_ID } from '../builtin/ballpoint';
import type {
  SelectionApi,
  SelectionSnapshot,
  ToolSettingsApi,
  ToolSettingsSnapshot,
  Unsubscribe,
} from '../types';

const noop = () => undefined;
const empty: SelectionSnapshot = Object.freeze({
  empty: true,
  pageId: null,
  strokeIds: Object.freeze([]),
  itemIds: Object.freeze([]),
  bounds: null,
  kinds: Object.freeze([]),
  hasInk: false,
  shape: null,
  phase: 'idle',
  preview: null,
  shapeDraft: null,
  filtersActive: false,
});

export const emptySelection: SelectionApi = {
  get: () => empty,
  set: noop,
  clear: noop,
  restore: noop,
  toMeta: () => null,
  subscribe: () => noop,
  registerPasteSource: () => noop,
  registerTapHandler: () => noop,
};

export function createDefaultToolSettings(): ToolSettingsApi {
  const changed = createEmitter();
  let snapshot: ToolSettingsSnapshot = Object.freeze({
    styles: Object.freeze({ [BALLPOINT_ID]: BALLPOINT_DEFAULT_STYLE }),
  });
  const style: ToolSettingsApi['style'] = (id) =>
    Object.hasOwn(snapshot.styles, id)
      ? (snapshot.styles[id] ?? BALLPOINT_DEFAULT_STYLE)
      : BALLPOINT_DEFAULT_STYLE;

  return {
    style,
    setStyle(id, patch) {
      const previous = style(id);
      const next = Object.freeze({ ...previous, ...patch });
      if (
        Object.keys(next).every((key) =>
          Object.is(next[key as keyof typeof next], previous[key as keyof typeof previous]),
        )
      )
        return;
      snapshot = Object.freeze({ styles: Object.freeze({ ...snapshot.styles, [id]: next }) });
      changed.emit();
    },
    snapshot: () => snapshot,
    subscribe: (cb) => changed.subscribe(cb),
  };
}

export interface EngineFrames {
  request(cb: (time: number) => void): number;
  cancel(id: number): void;
}

export function createEngineFrames(clock: Clock): EngineFrames {
  const source = createFrameSource();
  const pending = new Map<number, Unsubscribe>();
  let next = 0;
  return {
    request(cb) {
      const id = ++next;
      pending.set(
        id,
        source.request(() => {
          pending.delete(id);
          cb(monotonicNow(clock));
        }),
      );
      return id;
    },
    cancel(id) {
      pending.get(id)?.();
      pending.delete(id);
    },
  };
}
