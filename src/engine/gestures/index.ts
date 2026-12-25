/**
 * Gestures and palm-shield install (B12 items 2–4; ADR-0006 §1–§5, J4, J5, J8, J10, J11). **Owner: B12.**
 *
 * `createEngine` calls `installGestures` once per engine. It creates the palm shield (`../palm/shield.ts`) and wraps
 * the pure recogniser (`./recognizer.ts`) as the router's `GestureRecognizer`: camera, claim and canvas-control
 * `press` (HF7) effects pass through,
 * everything else (actions with `source: 'gesture'` and `ctx.point`, gesture events, fit-width snaps, text-box blur)
 * becomes an in-order `call` effect. It also registers `view.panHold` (Space-drag pans) and maps the Apple Pencil
 * double-tap and squeeze (`./pencil.ts`). Everything it subscribes to is released by `destroy()`.
 *
 * A feature that takes the next one-finger tap (B5's armed text-box handle) registers a tap owner on the engine's
 * overlay (`./tapOwners.ts`); the shield asks the owners at each touch's raw down and the recogniser stands aside.
 * The shield's per-touch verdicts are registered on the same overlay (`./touchVerdicts.ts`, T14h), so a feature that
 * reads raw pointer events (B5's armed placement) never lets a palm or a relaxed touch act as a finger tap.
 */
import { monotonicNow } from '@/lib/clock';
import type { Clock } from '@/lib/clock';
import type { Point } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import type { GestureSettings, NotebookHistory, PrefsAccessor } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { ActionRegistry } from '../actions/types';
import { canvasControlAt } from '../input/canvasControls';
import { resolveInputConfig } from '../input/config';
import type { GestureConfig, GestureEffect, GestureRecognizer, PalmShield } from '../input/gesture';
import { createPalmShield } from '../palm/shield';
import type {
  CameraApi,
  DeviceSettings,
  EngineStrings,
  EngineToolRegistry,
  EngineTopic,
  GestureEvent,
  HistoryMeta,
  HitTestApi,
  OverlayApi,
  PagesApi,
} from '../types';
import { subscribePencil } from './pencil';
import { readPencilPrefs, resolveGestureAction, type PencilPrefs } from './prefs';
import {
  initialRecognizerState,
  stepRecognizer,
  tickRecognizer,
  type RecognizerEffect,
  type RecognizerEnv,
  type RecognizerState,
} from './recognizer';
import { isTapOwned } from './tapOwners';
import { registerTouchVerdicts } from './touchVerdicts';

/** The router hooks B12 drives. */
export interface GesturesRouter {
  reclassifyAsPalm(pointerId: number): void;
  setSpacePanActive(active: boolean): void;
}

export interface GesturesEnv {
  readonly router: GesturesRouter;
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly hit: HitTestApi;
  readonly tools: EngineToolRegistry;
  readonly actions: ActionRegistry;
  readonly history: NotebookHistory<HistoryMeta>;
  readonly overlay: OverlayApi;
  readonly device: DeviceSettings;
  readonly prefs: PrefsAccessor;
  readonly bridge: PlatformBridge;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly strings: EngineStrings;
  announce(message: string): void;
  emit(topic: EngineTopic): void;
  emitGesture(event: GestureEvent): void;
  /** NEN-PULL-ADD: screen pt left to scroll down when the last page's end is in view, else `null`. */
  pullRoom?(): number | null;
  /** NEN-PULL-ADD: the pull sign's progress (`null` hides it). */
  setPull?(progress: number | null): void;
}

export interface GesturesInstall {
  readonly recognizer: GestureRecognizer;
  readonly palm: PalmShield;
  destroy(): void;
}

/** Tools that lay ink (the finger-draw tip watches 1-finger drags with one of these active, J14). */
const INK_TOOLS: ReadonlySet<string> = new Set([
  'ballpoint',
  'fountain',
  'fineliner',
  'highlighter',
  'pencil',
]);

/** A tap counts as "on empty canvas" when no ink or item lies within this many screen pt (J11). */
const EMPTY_TOLERANCE_PT = 8;

/** Zoom levels this close are the same zoom (fit width ↔ previous zoom). */
const ZOOM_EPSILON = 1e-3;

type ActionEffect = Extract<RecognizerEffect, { readonly kind: 'action' }>;

export function installGestures(env: GesturesEnv): GesturesInstall | null {
  const viewport = env.overlay.element.parentElement ?? env.overlay.element;
  const doc = viewport.ownerDocument;
  const now = (): number => monotonicNow(env.clock);
  let destroyed = false;
  let config: GestureConfig = resolveInputConfig(env.device.palm);
  let gestures: GestureSettings | null = null;
  let pencil: PencilPrefs | null = null;
  /** The zoom a double tap left for fit width (restored by the next one). */
  let previousZoom: number | null = null;

  const settings = (): GestureSettings => (gestures ??= env.prefs.get('gestures'));
  const pencilPrefs = (): PencilPrefs => (pencil ??= readPencilPrefs(env.prefs.get('pencil')));

  const shield = createPalmShield({
    config: () => config,
    standalone: () => env.bridge.caps.standalone,
    viewportWidth: () => doc.defaultView?.innerWidth ?? 0,
    now,
    clock: env.clock,
    camera: env.camera,
    onPalm(reason, pointerId) {
      env.emitGesture({ kind: 'palm', at: env.clock.now(), detail: { reason, pointerId } });
    },
    tapOwned: () => isTapOwned(env.overlay),
    oneFingerMode: () => env.device.oneFingerMode,
  });
  const offVerdicts = registerTouchVerdicts(env.overlay, (pointerId) =>
    shield.touchVerdict(pointerId),
  );

  /** The focused canvas text box (`[contenteditable="true"]` inside `.text-layer`), if any. */
  function focusedTextBox(): HTMLElement | null {
    const active = doc.activeElement;
    if (
      active?.getAttribute('contenteditable') !== 'true' ||
      !viewport.contains(active) ||
      active.closest('.text-layer') === null
    )
      return null;
    return active as HTMLElement;
  }

  const recognizerEnv: RecognizerEnv = {
    oneFingerMode: () => env.device.oneFingerMode,
    action: (key) => resolveGestureAction(settings(), key, env.actions),
    holdDelayMs: () => settings()['hold.delayMs'],
    textTool: () => env.tools.activeId() === 'text',
    textEditing: () => focusedTextBox() !== null,
    enabled(actionId) {
      const action = env.actions.get(actionId);
      if (action === undefined) return false;
      try {
        return action.enabled({ screen: 'editor', source: 'gesture' });
      } catch {
        return false;
      }
    },
    emptyAt(point) {
      const at = env.pages.pageAt(point);
      if (at === null || env.pages.page(at.pageId) === null) return true;
      const tolerance = EMPTY_TOLERANCE_PT / Math.max(env.camera.zoom(), ZOOM_EPSILON);
      return (
        env.hit.strokesAt(at.pageId, at.at, tolerance).length === 0 &&
        env.hit.itemsAt(at.pageId, at.at, tolerance).length === 0
      );
    },
    pageAt: (point) => env.pages.pageAt(point) !== null,
    lastPenAt: () => shield.lastPenAt(),
    penBusy: (t) => shield.penBusy(t),
    tapOwned: (id) => shield.tapOwned(id),
    heldDeadlineWithin: (sinceT, windowMs) => shield.heldDeadlineWithin(sinceT, windowMs),
    relaxed: (id) => shield.isRelaxed(id),
    controlAt: (point) => canvasControlAt(viewport, point.x, point.y) !== null,
    pullRoom: () => (canPullAdd() ? (env.pullRoom?.() ?? null) : null),
    reducedMotion: () => env.camera.reducedMotion,
  };

  /** NEN-PULL-ADD: never while a text box is edited, on a read-only note or while presenting. */
  function canPullAdd(): boolean {
    const ctx = { screen: 'editor', source: 'gesture' } as const;
    return (
      focusedTextBox() === null &&
      env.actions.get('view.presentToggle')?.checked?.(ctx) !== true &&
      recognizerEnv.enabled('page.insertAfter')
    );
  }

  /** NEN-PULL-ADD: the end card's "Add new page", after the last page. */
  function pullAdd(): void {
    if (!canPullAdd()) return;
    const last = env.pages.list().at(-1);
    void env.actions.invoke(
      'page.insertAfter',
      { screen: 'editor', source: 'gesture' },
      last && { pageId: last.id },
    );
  }

  function emit(kind: string, extra: Omit<GestureEvent, 'kind' | 'at'> = {}): void {
    env.emitGesture({ kind, at: env.clock.now(), ...extra });
  }

  /** Runs a recognised gesture's action (J10: `source: 'gesture'`, client `ctx.point`) and reports it (J8). */
  function runAction(e: ActionEffect): void {
    const count = typeof e.detail?.count === 'number' ? e.detail.count : null;
    // A hold whose action is disabled reports the gesture once (count 0) and invokes nothing.
    if (count !== 0)
      void env.actions.invoke(e.actionId, { screen: 'editor', source: 'gesture', point: e.point });
    let detail = e.detail;
    if (count !== null && count >= 1) {
      const label =
        e.actionId === 'history.undo'
          ? env.strings.undoRepeatHud?.(count)
          : e.actionId === 'history.redo'
            ? env.strings.redoRepeatHud?.(count)
            : undefined;
      if (label !== undefined) detail = { ...detail, label };
    }
    emit(e.gesture, { actionId: e.actionId, ...(detail === undefined ? {} : { detail }) });
  }

  /** Empty-canvas double tap (J11): fit width ↔ the zoom it left, around the tap. */
  function toggleZoom(point: Point): void {
    const camera = env.camera;
    if (camera.isFitWidth()) {
      const fit = camera.fitWidthZoom();
      const back =
        previousZoom !== null && Math.abs(previousZoom - fit) > ZOOM_EPSILON
          ? previousZoom
          : Math.min(camera.maxZoom(), fit * 2);
      camera.setZoom(back, point);
    } else {
      previousZoom = camera.zoom();
      camera.fitWidth();
    }
    emit('doubleTap1');
  }

  /** A fast pinch-in that ends below `pinchSnapFitRatio` × fit width snaps to fit width (P1 `pinch.snapFit`). */
  function pinchEnd(fast: boolean): void {
    if (!fast || !settings()['pinch.snapFit']) return;
    const camera = env.camera;
    if (camera.isFitWidth() || camera.zoom() >= config.pinchSnapFitRatio * camera.fitWidthZoom())
      return;
    camera.fitWidth();
    emit('pinchFit');
  }

  function call(run: () => void): GestureEffect {
    return { kind: 'call', run };
  }

  /** Router effects pass through; the rest run as `call` effects in recogniser order. */
  function adapt(effects: readonly RecognizerEffect[]): GestureEffect[] {
    const out: GestureEffect[] = [];
    for (const e of effects) {
      switch (e.kind) {
        case 'claimTool':
        case 'claimCamera':
        case 'pan':
        case 'zoom':
        case 'momentum':
        case 'release':
        case 'timer':
        case 'press':
          out.push(e);
          break;
        case 'action':
          out.push(
            call(() => {
              runAction(e);
            }),
          );
          break;
        case 'scroll1':
          out.push(
            call(() => {
              emit('scroll1');
            }),
          );
          break;
        case 'claimed':
          out.push(
            call(() => {
              if (e.join) shield.extendCameraClaim(e.ids);
              else shield.noteCameraClaim(e.ids, e.since);
            }),
          );
          break;
        case 'dragEnd':
          out.push(
            call(() => {
              emit('drag1', {
                detail: { mode: e.mode, inkTool: INK_TOOLS.has(env.tools.activeId() ?? '') },
              });
            }),
          );
          break;
        case 'toggleZoom':
          out.push(
            call(() => {
              toggleZoom(e.point);
            }),
          );
          break;
        case 'pinchEnd':
          out.push(
            call(() => {
              pinchEnd(e.fast);
            }),
          );
          break;
        case 'blurText':
          out.push(call(() => focusedTextBox()?.blur()));
          break;
        case 'pull':
          out.push(
            call(() => {
              env.setPull?.(e.progress);
            }),
          );
          break;
        case 'pullAdd':
          out.push(call(pullAdd));
          break;
      }
    }
    return out;
  }

  const recognizer: GestureRecognizer<RecognizerState> = {
    initial: initialRecognizerState,
    step(state, input, cfg) {
      const r = stepRecognizer(state, input, cfg, recognizerEnv);
      return { state: r.state, effects: adapt(r.effects) };
    },
    tick(state, t, _contacts, cfg) {
      const r = tickRecognizer(state, t, cfg, recognizerEnv);
      return { state: r.state, effects: adapt(r.effects) };
    },
  };

  const offDevice = env.device.subscribe(() => {
    config = resolveInputConfig(env.device.palm);
  });
  const offPrefs = env.prefs.observe(() => {
    gestures = null;
    pencil = null;
  });
  // One engine per registry at a time; a second live engine on the same registry keeps the first's action (J5).
  const offPanHold =
    env.actions.get('view.panHold') === undefined
      ? env.actions.register<{ readonly active: boolean } | undefined>({
          id: 'view.panHold',
          title: env.strings.panHold ?? '',
          group: 'view',
          shortcuts: [{ key: ' ' }],
          displayOnly: true,
          enabled: () => true,
          run(_ctx, args) {
            env.router.setSpacePanActive(args?.active === true);
          },
        })
      : () => undefined;
  const offPencil = subscribePencil({
    bridge: env.bridge,
    actions: env.actions,
    prefs: pencilPrefs,
    lastPenPoint: () => shield.lastPen()?.point ?? null,
    viewportCentre() {
      const r = viewport.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
  });

  return {
    recognizer,
    palm: shield,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      offDevice();
      offPrefs();
      offPanHold();
      offPencil();
      offVerdicts();
      shield.destroy();
    },
  };
}
