/**
 * Apple Pencil double-tap and squeeze (B12 item 4; ADR-0006 §4, `GEST-2`). The bridge reports the system's preferred
 * action; the synced `pencil` prefs keep it (`'system'`) or override it. Squeeze acts on `phase === 'began'` only.
 * Actions run with `source: 'pencil'` and `ctx.point` from the hover pose, else the last pen point, else the viewport
 * centre.
 */
import type { Point } from '@/lib/pure/geometry';
import type { PencilEvent, PencilPreferredAction, PlatformBridge } from '@/platform';
import type { ActionRegistry } from '../actions/types';
import type { Unsubscribe } from '../types';
import type { PencilAction, PencilPrefs } from './prefs';

const SYSTEM_ACTIONS: Readonly<Record<PencilPreferredAction, string | null>> = Object.freeze({
  switchEraser: 'tool.toggleEraser',
  switchPrevious: 'tool.previous',
  showColorPalette: 'palette.colors',
  showInkAttributes: 'tool.options',
  showContextualPalette: 'palette.radial',
  ignore: null,
  runSystemShortcut: null,
});

const OVERRIDES: Readonly<Record<Exclude<PencilAction, 'system'>, string | null>> = Object.freeze({
  eraserToggle: 'tool.toggleEraser',
  previousTool: 'tool.previous',
  colorPalette: 'palette.colors',
  radialPalette: 'palette.radial',
  off: null,
});

/** The action id a Pencil event runs under `choice`, or `null` for none. */
export function pencilActionId(
  choice: PencilAction,
  preferred: PencilPreferredAction,
): string | null {
  return choice === 'system' ? SYSTEM_ACTIONS[preferred] : OVERRIDES[choice];
}

export interface PencilDeps {
  readonly bridge: Pick<PlatformBridge, 'onPencilTap' | 'onPencilSqueeze'>;
  readonly actions: Pick<ActionRegistry, 'invoke'>;
  prefs(): PencilPrefs;
  /** The last pen point in client coordinates, if any. */
  lastPenPoint(): Point | null;
  viewportCentre(): Point;
}

export function subscribePencil(deps: PencilDeps): Unsubscribe {
  const run = (choice: PencilAction, e: PencilEvent): void => {
    const id = pencilActionId(choice, e.preferredAction);
    if (id === null) return;
    const pose = e.hoverPose;
    const point =
      pose !== undefined
        ? { x: pose.x, y: pose.y }
        : (deps.lastPenPoint() ?? deps.viewportCentre());
    void deps.actions.invoke(id, { screen: 'editor', source: 'pencil', point });
  };
  const offTap = deps.bridge.onPencilTap((e) => {
    run(deps.prefs().doubleTap, e);
  });
  const offSqueeze = deps.bridge.onPencilSqueeze((e) => {
    if (e.phase === 'began') run(deps.prefs().squeeze, e);
  });
  return () => {
    offTap();
    offSqueeze();
  };
}
