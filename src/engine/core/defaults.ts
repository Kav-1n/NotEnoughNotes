import { monotonicNow, type Clock } from '@/lib/clock';
import { createEmitter } from '@/lib/emitter';
import { createFrameSource } from '@/lib/scheduler';
import type { StrokeStyle } from '@/ink';
import type {
  SelectionApi,
  SelectionSnapshot,
  ToolId,
  ToolSettingsApi,
  ToolSettingsSnapshot,
  Unsubscribe,
} from '../types';

/**
 * The tool the engine selects when no install selected one (B1b-fix ruling 1). The core never imports a tool: the
 * factory comes from the tool registry, and without one no tool is active.
 */
export const DEFAULT_TOOL_ID: ToolId = 'ballpoint';

/**
 * Fallback style of the in-memory tool settings: the ballpoint's default, Obsidian `ink.pen.obsidian` (tokens.md
 * §2.2), 2 pt (03-tool-options §2.1), stabiliser 0. `ballpoint.test.ts` pins it equal to `BALLPOINT_DEFAULT_STYLE`.
 */
export const DEFAULT_TOOL_STYLE: StrokeStyle = Object.freeze({
  color: '#191820FF',
  width: 2,
  stabiliser: 0,
  dashed: false,
  nibAngle: 'auto',
});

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
  hasPen: false,
  highlighterOnly: false,
  penWidth: null,
  inkColor: null,
  // region C6
  fill: null,
  lineStyle: null,
  // endregion C6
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
  renderSelection: () => Promise.reject(new Error('selection is not installed')),
};

export function createDefaultToolSettings(): ToolSettingsApi {
  const changed = createEmitter();
  let snapshot: ToolSettingsSnapshot = Object.freeze({
    styles: Object.freeze({ [DEFAULT_TOOL_ID]: DEFAULT_TOOL_STYLE }),
  });
  const style: ToolSettingsApi['style'] = (id) =>
    Object.hasOwn(snapshot.styles, id)
      ? (snapshot.styles[id] ?? DEFAULT_TOOL_STYLE)
      : DEFAULT_TOOL_STYLE;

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
