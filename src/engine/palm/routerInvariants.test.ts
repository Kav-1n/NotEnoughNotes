// @vitest-environment jsdom
/**
 * The palm shield, the recogniser and the router together (B12 item 2; ARCH §9 invariants E2–E4; B1b-fix ruling 17).
 * Everything here is real except the engine around it: `installGestures` builds the shield and the recogniser the way
 * `createEngine` does, `createRouter` routes injected events through them (`router.inject`), and a fake
 * `PointerClaim` interceptor claims contacts that start near the left edge.
 *
 * fast-check drives random interleavings of finger, palm and pen contacts, waits, palm reclassifications and
 * lifecycle exits, and checks:
 * - E4: a contact holds one scheduler token unless it is a palm, every token is released exactly once, `liveTokens`
 *   always matches the tokens still held and the router's non-palm contacts, and none is left once every contact ended;
 * - E3: a palm reclassification ends the contact's stroke or claim with `onPointerCancel(p, 'palm')` exactly once and
 *   nothing reaches it afterwards; a pen-down or a hover leaves no finger stroke or claim open;
 * - E2: every stroke or claim that starts ends exactly once; a system cancel or a lifecycle exit commits it
 *   (`onPointerUp`) unless it is shorter than `cancelShortMs` or started in a bottom corner (`cornerPt`), so visible
 *   ink is never dropped silently.
 */
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Scheduler } from '@/lib/scheduler';
import { DEFAULT_GESTURES, type NotebookHistory, type PrefsAccessor } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock } from '@/test/data/fakeClock';
import { createActionRegistry } from '../actions/registry';
import { installGestures, type GesturesEnv } from '../gestures';
import { resolveInputConfig } from '../input/config';
import {
  createRouter,
  type RawPointerEvent,
  type RawPointerKind,
  type Router,
} from '../input/router';
import type {
  CameraApi,
  CameraState,
  CancelReason,
  DeviceSettings,
  EngineStrings,
  HistoryMeta,
  PointerClaim,
  Tool,
  ToolPointer,
} from '../types';

const CONFIG = resolveInputConfig();
const SCREEN = { width: 1000, height: 800 } as const;
const T0 = 1000;
const PEN = 99;
/** Contacts that start left of this client x are claimed by the fake interceptor (when the world claims). */
const CLAIM_X = 150;

type Call = 'down' | 'move' | 'up' | `cancel:${CancelReason}`;

interface Session {
  readonly kind: 'tool' | 'claim';
  readonly pointerId: number;
  readonly calls: Call[];
  readonly pointers: ToolPointer[];
  open: boolean;
}

/** One contact as the browser sees it. */
interface Contact {
  readonly pointerId: number;
  readonly type: 'touch' | 'pen';
  readonly downT: number;
  readonly downX: number;
  readonly downY: number;
  x: number;
  y: number;
  end: { readonly kind: 'up' | 'cancel'; readonly t: number } | null;
}

type Op =
  | {
      readonly kind: 'touchDown';
      readonly finger: number;
      readonly x: number;
      readonly y: number;
      readonly size: number;
    }
  | {
      readonly kind: 'touchMove';
      readonly finger: number;
      readonly dx: number;
      readonly dy: number;
      readonly size: number;
    }
  | { readonly kind: 'touchUp'; readonly finger: number }
  | { readonly kind: 'touchCancel'; readonly finger: number }
  | { readonly kind: 'penDown'; readonly x: number; readonly y: number }
  | { readonly kind: 'penMove'; readonly dx: number; readonly dy: number }
  | { readonly kind: 'penUp' }
  | { readonly kind: 'penCancel' }
  | { readonly kind: 'penHover'; readonly x: number; readonly y: number }
  | { readonly kind: 'reclassify'; readonly finger: number }
  | { readonly kind: 'endAll' }
  | { readonly kind: 'hidden' }
  | { readonly kind: 'wait' };

interface Step {
  /** Milliseconds that pass before the op (timers due in between fire first). */
  readonly dt: number;
  readonly op: Op;
}

interface WorldOptions {
  readonly mode: DeviceSettings['oneFingerMode'];
  readonly standalone: boolean;
  /** The fake interceptor claims contacts that start left of `CLAIM_X`. */
  readonly claimLeft: boolean;
  /** Every page is unopened: `ownerAt(…, draws = true)` refuses the contact (B1b-fix ruling 17). */
  readonly refuseDraws?: boolean;
}

function clampTo(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

function world(options: WorldOptions) {
  const clock = createFakeClock(1_700_000_000_000, T0);
  const violations: string[] = [];
  const error = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    violations.push(`console.error: ${args.map(String).join(' ')}`);
  });

  // --- what the tool and the claims receive ------------------------------------------------------------------
  const sessions: Session[] = [];
  const open = new Map<number, Session>();
  const contacts = new Map<number, Contact>();
  let lifecycle = false;

  function discards(c: Contact, tEnd: number): boolean {
    const corner =
      c.downY >= SCREEN.height - CONFIG.cornerPt &&
      (c.downX <= CONFIG.cornerPt || c.downX >= SCREEN.width - CONFIG.cornerPt);
    return tEnd - c.downT < CONFIG.cancelShortMs || corner;
  }

  function start(kind: Session['kind'], p: ToolPointer): void {
    if (open.has(p.pointerId)) violations.push(`${kind} ${String(p.pointerId)} started twice`);
    const s: Session = { kind, pointerId: p.pointerId, calls: ['down'], pointers: [p], open: true };
    sessions.push(s);
    open.set(p.pointerId, s);
  }

  /** E2: how a stroke or claim ended must match how its contact ended. */
  function checkEnd(s: Session, call: Call): void {
    const c = contacts.get(s.pointerId);
    const id = String(s.pointerId);
    if (c === undefined) {
      violations.push(`${s.kind} ${id} ended for a contact that never went down`);
      return;
    }
    const now = clock.monotonic();
    switch (call) {
      case 'cancel:palm':
        return;
      case 'up':
        if (c.end?.kind === 'cancel' && discards(c, c.end.t))
          violations.push(`${s.kind} ${id} was committed on a cancel the rule discards`);
        if (c.end === null && !lifecycle)
          violations.push(`${s.kind} ${id} was committed while its contact was still down`);
        if (c.end === null && lifecycle && discards(c, now))
          violations.push(`${s.kind} ${id} was committed on a lifecycle exit the rule discards`);
        return;
      case 'cancel:system':
        if (c.end?.kind !== 'cancel' || !discards(c, c.end.t))
          violations.push(`${s.kind} ${id} was dropped on a system cancel`);
        return;
      case 'cancel:lifecycle':
        if (!lifecycle || !discards(c, now))
          violations.push(`${s.kind} ${id} was dropped on a lifecycle exit`);
        return;
      default:
        violations.push(`${s.kind} ${id} ended with ${call}`);
    }
  }

  function receive(kind: Session['kind'], p: ToolPointer, call: Call): void {
    const s = open.get(p.pointerId);
    if (s?.kind !== kind) {
      violations.push(
        `${call} reached ${kind} ${String(p.pointerId)} without an open stroke or claim`,
      );
      return;
    }
    s.calls.push(call);
    s.pointers.push(p);
    if (call === 'move') return;
    s.open = false;
    open.delete(p.pointerId);
    checkEnd(s, call);
  }

  const tool: Tool = {
    onPointerDown: (p) => {
      start('tool', p);
    },
    onPointerMove: (p) => {
      receive('tool', p, 'move');
    },
    onPointerUp: (p) => {
      receive('tool', p, 'up');
    },
    onPointerCancel: (p, reason) => {
      receive('tool', p, `cancel:${reason}`);
    },
    onHover: () => undefined,
    cursor: () => ({ css: 'crosshair' }),
    deactivate: () => undefined,
  };

  function interceptor(p: ToolPointer): PointerClaim | null {
    if (!options.claimLeft || p.client.x >= CLAIM_X) return null;
    start('claim', p);
    return {
      onPointerMove: (q) => {
        receive('claim', q, 'move');
      },
      onPointerUp: (q) => {
        receive('claim', q, 'up');
      },
      onPointerCancel: (q, reason) => {
        receive('claim', q, `cancel:${reason}`);
      },
    };
  }

  // --- contact tokens (E4) -----------------------------------------------------------------------------------
  const releases: number[] = [];
  function beginContact(): () => void {
    const token = releases.length;
    releases.push(0);
    return () => {
      releases[token] = (releases[token] ?? 0) + 1;
      if (releases[token] !== 1)
        violations.push(`token ${String(token)} released ${String(releases[token])} times`);
    };
  }
  const held = (): number => releases.filter((n) => n === 0).length;

  // --- the engine around the shield and the recogniser -------------------------------------------------------
  const viewport = document.createElement('div');
  const canvas = document.createElement('canvas');
  viewport.append(canvas);
  document.body.append(viewport);

  let cam: CameraState = { pageId: 'p1', topPt: 0, xPt: 0, zoom: 1.25, fitWidth: true };
  const camera = {
    state: () => cam,
    zoom: () => cam.zoom,
    fitWidthZoom: () => 1.25,
    isFitWidth: () => cam.fitWidth,
    maxZoom: () => 4,
    setZoom: (zoom: number) => {
      cam = { ...cam, zoom, fitWidth: false };
    },
    fitWidth: () => {
      cam = { ...cam, zoom: 1.25, fitWidth: true };
    },
    restore: (state: CameraState) => {
      cam = state;
    },
    reducedMotion: false,
  } satisfies Partial<CameraApi>;

  const actions = createActionRegistry({ strict: true });
  for (const id of ['history.undo', 'history.redo', 'menu.context', 'selection.selectAt'])
    actions.register({ id, title: id, group: 'edit', enabled: () => true, run: () => undefined });

  const palmEvents: number[] = [];
  /** The kind of every gesture event, in order. */
  const gestureKinds: string[] = [];
  let routerRef: Router | null = null;
  const env: GesturesEnv = {
    router: {
      reclassifyAsPalm: (id) => routerRef?.reclassifyAsPalm(id),
      setSpacePanActive: (active) => routerRef?.setSpacePanActive(active),
    },
    camera: camera as Partial<CameraApi> as CameraApi,
    pages: {
      pageAt: (point: { x: number; y: number }) => ({ pageId: 'p1', at: point }),
      page: () => ({}),
    } as unknown as GesturesEnv['pages'],
    hit: { strokesAt: () => [], itemsAt: () => [] } as unknown as GesturesEnv['hit'],
    tools: { activeId: () => 'ballpoint' } as unknown as GesturesEnv['tools'],
    actions,
    history: {} as NotebookHistory<HistoryMeta>,
    overlay: { element: canvas, request: () => undefined },
    device: {
      palm: {},
      oneFingerMode: options.mode,
      subscribe: () => () => undefined,
    } as unknown as DeviceSettings,
    prefs: {
      get: (key: string): unknown =>
        key === 'gestures'
          ? DEFAULT_GESTURES
          : key === 'pencil'
            ? { doubleTap: 'system', squeeze: 'system' }
            : undefined,
      observe: () => () => undefined,
    } as unknown as PrefsAccessor,
    bridge: createFakeBridge({ caps: { standalone: options.standalone } }),
    scheduler: {} as Scheduler,
    clock,
    strings: {
      undoRepeatHud: (count: number) => `Undo ×${String(count)}`,
      redoRepeatHud: (count: number) => `Redo ×${String(count)}`,
      panHold: 'Pan with Space',
    } as unknown as EngineStrings,
    announce: () => undefined,
    emit: () => undefined,
    emitGesture: (event) => {
      gestureKinds.push(event.kind);
      if (event.kind === 'palm') palmEvents.push(clock.monotonic());
    },
  };
  const install = installGestures(env);
  if (install === null) throw new Error('installGestures returned null');

  let visibility: ((state: 'visible' | 'hidden') => void) | null = null;
  const router = createRouter({
    viewport,
    window,
    onVisibility: (cb) => {
      visibility = cb;
      return () => {
        visibility = null;
      };
    },
    clock,
    host: {
      tool: () => tool,
      interceptor: () => interceptor,
      ownerAt: (x, y, draws = false) =>
        options.refuseDraws === true && draws ? null : { pageId: 'p1', at: { x, y } },
      toPage: (_pageId, x, y) => ({ x, y }),
      config: () => CONFIG,
      caps: { coalescedEvents: true, predictedEvents: false, twistSeen: false },
      markPenSeen: () => undefined,
      setPenActive: () => undefined,
      beginContact,
      camera: {
        begin: () => undefined,
        dragBy: () => undefined,
        zoomAt: () => undefined,
        release: () => undefined,
        scrollBy: () => undefined,
        rollback: () => undefined,
        hold: () => undefined,
        unhold: () => undefined,
      },
      invoke: () => undefined,
      screen: () => SCREEN,
      isCanvasTarget: () => true,
      now: () => clock.monotonic(),
    },
    recognizer: install.recognizer,
    palm: install.palm,
  });
  routerRef = router;

  // --- the driver --------------------------------------------------------------------------------------------
  /** Finger slot → the pointer id of the touch it holds down (browsers give every new touch a new id). */
  const fingers = new Map<number, number>();
  let nextTouchId = 1;
  let penDown = false;

  function raw(kind: RawPointerKind, c: Contact, size: number, t: number): RawPointerEvent {
    const pressure = kind === 'up' || kind === 'hover' ? 0 : 0.5;
    const buttons = kind === 'down' || kind === 'move' ? 1 : 0;
    const reading = { x: c.x, y: c.y, t, pressure, tiltX: 0, tiltY: 0, twist: 0, buttons };
    return {
      kind,
      pointerId: c.pointerId,
      pointerType: c.type,
      button: 0,
      buttons,
      t,
      x: c.x,
      y: c.y,
      width: size,
      height: size,
      pressure,
      shiftKey: false,
      altKey: false,
      samples: kind === 'cancel' || kind === 'leave' ? [] : [reading],
      predicted: [],
    };
  }

  function openTouchSessions(): Session[] {
    return [...open.values()].filter((s) => contacts.get(s.pointerId)?.type === 'touch');
  }

  /** E3: a pen-down or a hover makes every finger still down a palm (ADR-0006 §2 rule 4). */
  function expectPalmCancels(before: readonly Session[], cause: string): void {
    for (const s of before) {
      if (s.open || s.calls[s.calls.length - 1] !== 'cancel:palm')
        violations.push(`${cause} left ${s.kind} ${String(s.pointerId)} with ${s.calls.join(',')}`);
    }
  }

  function endLifecycle(run: () => void): void {
    lifecycle = true;
    try {
      run();
    } finally {
      lifecycle = false;
    }
    if (open.size > 0)
      violations.push(`a lifecycle exit left ${String(open.size)} strokes or claims open`);
  }

  function apply(step: Step): void {
    if (step.dt > 0) clock.advance(step.dt);
    const t = clock.monotonic();
    const op = step.op;
    switch (op.kind) {
      case 'touchDown': {
        if (fingers.has(op.finger)) return;
        const pointerId = nextTouchId++;
        fingers.set(op.finger, pointerId);
        const c: Contact = {
          pointerId,
          type: 'touch',
          downT: t,
          downX: op.x,
          downY: op.y,
          x: op.x,
          y: op.y,
          end: null,
        };
        contacts.set(pointerId, c);
        router.inject(raw('down', c, op.size, t));
        break;
      }
      case 'touchMove': {
        const c = contacts.get(fingers.get(op.finger) ?? -1);
        if (c === undefined) return;
        c.x = clampTo(c.x + op.dx, SCREEN.width);
        c.y = clampTo(c.y + op.dy, SCREEN.height);
        router.inject(raw('move', c, op.size, t));
        break;
      }
      case 'touchUp':
      case 'touchCancel': {
        const c = contacts.get(fingers.get(op.finger) ?? -1);
        if (c === undefined) return;
        fingers.delete(op.finger);
        const kind = op.kind === 'touchUp' ? 'up' : 'cancel';
        c.end = { kind, t };
        router.inject(raw(kind, c, 8, t));
        break;
      }
      case 'penDown': {
        if (penDown) return;
        penDown = true;
        const c: Contact = {
          pointerId: PEN,
          type: 'pen',
          downT: t,
          downX: op.x,
          downY: op.y,
          x: op.x,
          y: op.y,
          end: null,
        };
        contacts.set(PEN, c);
        const before = openTouchSessions();
        router.inject(raw('down', c, 1, t));
        expectPalmCancels(before, 'a pen-down');
        break;
      }
      case 'penMove': {
        const c = contacts.get(PEN);
        if (!penDown || c === undefined) return;
        c.x = clampTo(c.x + op.dx, SCREEN.width);
        c.y = clampTo(c.y + op.dy, SCREEN.height);
        router.inject(raw('move', c, 1, t));
        break;
      }
      case 'penUp':
      case 'penCancel': {
        const c = contacts.get(PEN);
        if (!penDown || c === undefined) return;
        penDown = false;
        const kind = op.kind === 'penUp' ? 'up' : 'cancel';
        c.end = { kind, t };
        router.inject(raw(kind, c, 1, t));
        break;
      }
      case 'penHover': {
        if (penDown) return;
        const before = openTouchSessions();
        const hover: Contact = {
          pointerId: PEN,
          type: 'pen',
          downT: t,
          downX: op.x,
          downY: op.y,
          x: op.x,
          y: op.y,
          end: null,
        };
        router.inject(raw('hover', hover, 1, t));
        expectPalmCancels(before, 'a hover');
        break;
      }
      case 'reclassify': {
        const pointerId = fingers.get(op.finger);
        if (pointerId === undefined) return;
        const s = open.get(pointerId);
        router.reclassifyAsPalm(pointerId);
        if (s !== undefined) expectPalmCancels([s], 'reclassifyAsPalm');
        break;
      }
      case 'endAll':
        endLifecycle(() => {
          router.endAll();
        });
        break;
      case 'hidden':
        endLifecycle(() => {
          visibility?.('hidden');
          visibility?.('visible');
        });
        break;
      case 'wait':
        break;
    }
    if (router.liveTokens !== held())
      violations.push(
        `after ${op.kind}: liveTokens ${String(router.liveTokens)}, tokens held ${String(held())}`,
      );
    // Every contact that is not a palm (or refused) holds exactly one token; a palm holds none.
    const routed = router.contacts().filter((c) => c.route !== 'ignored').length;
    if (router.liveTokens !== routed)
      violations.push(
        `after ${op.kind}: liveTokens ${String(router.liveTokens)}, routed contacts ${String(routed)}`,
      );
  }

  /** Every contact ends (a lifecycle exit), then every timer runs out. */
  function finish(): void {
    endLifecycle(() => {
      router.endAll();
    });
    clock.advance(5000);
    if (router.liveTokens !== 0 || held() !== 0)
      violations.push(`tokens left: live ${String(router.liveTokens)}, held ${String(held())}`);
  }

  return {
    apply,
    finish,
    router,
    viewport,
    sessions,
    violations,
    palmEvents,
    gestures: gestureKinds,
    tokensHeld: held,
    destroy(): void {
      router.destroy();
      install.destroy();
      viewport.remove();
      error.mockRestore();
    },
  };
}

type World = ReturnType<typeof world>;

let current: World | null = null;
afterEach(() => {
  current?.destroy();
  current = null;
});

function make(options: WorldOptions): World {
  current = world(options);
  return current;
}

// ---------------------------------------------------------------------------------------------------------------
// Ruling 17: a 1-finger Draw claim
// ---------------------------------------------------------------------------------------------------------------

describe('[GEST-1] a 1-finger draw claim (B1b-fix ruling 17)', () => {
  it('starts the stroke after the grazing buffer and feeds the down sample as its first move', () => {
    const w = make({ mode: 'draw', standalone: true, claimLeft: false });
    w.apply({ dt: 0, op: { kind: 'touchDown', finger: 1, x: 300, y: 320, size: 8 } });
    expect(w.sessions).toEqual([]);
    expect(w.tokensHeld()).toBe(1);

    w.apply({ dt: CONFIG.grazingMs, op: { kind: 'wait' } });
    const [s] = w.sessions;
    expect(s?.kind).toBe('tool');
    expect(s?.calls).toEqual(['down', 'move']);
    const [down, first] = s?.pointers ?? [];
    expect(down?.samples).toEqual([]);
    expect(first?.samples).toHaveLength(1);
    expect(first?.samples[0]).toMatchObject({ x: 300, y: 320, t: T0, pointerType: 'touch' });
    expect(first?.at).toEqual({ x: 300, y: 320 });

    w.apply({ dt: 10, op: { kind: 'touchUp', finger: 1 } });
    expect(s?.calls).toEqual(['down', 'move', 'up']);
    expect(w.tokensHeld()).toBe(0);
    expect(w.violations).toEqual([]);
  });

  it('refuses the touch over an unopened page: no stroke, and its token is released', () => {
    const w = make({ mode: 'draw', standalone: true, claimLeft: false, refuseDraws: true });
    w.apply({ dt: 0, op: { kind: 'touchDown', finger: 1, x: 300, y: 320, size: 8 } });
    w.apply({ dt: CONFIG.grazingMs, op: { kind: 'wait' } });
    w.apply({ dt: 10, op: { kind: 'touchMove', finger: 1, dx: 30, dy: 0, size: 8 } });
    expect(w.sessions).toEqual([]);
    expect(w.tokensHeld()).toBe(0);
    w.apply({ dt: 10, op: { kind: 'touchUp', finger: 1 } });
    expect(w.sessions).toEqual([]);
    expect(w.violations).toEqual([]);
  });

  it('does not draw with one finger in Scroll mode', () => {
    const w = make({ mode: 'scroll', standalone: true, claimLeft: false });
    w.apply({ dt: 0, op: { kind: 'touchDown', finger: 1, x: 300, y: 320, size: 8 } });
    w.apply({ dt: CONFIG.grazingMs, op: { kind: 'touchMove', finger: 1, dx: 0, dy: 40, size: 8 } });
    w.apply({ dt: 10, op: { kind: 'touchUp', finger: 1 } });
    expect(w.sessions).toEqual([]);
    expect(w.tokensHeld()).toBe(0);
    expect(w.violations).toEqual([]);
  });

  it('hands the stroke over to a 2-finger gesture when a second finger lands within handoverMs', () => {
    const w = make({ mode: 'draw', standalone: true, claimLeft: false });
    w.apply({ dt: 0, op: { kind: 'touchDown', finger: 1, x: 300, y: 320, size: 8 } });
    w.apply({ dt: CONFIG.grazingMs, op: { kind: 'wait' } });
    w.apply({ dt: 20, op: { kind: 'touchDown', finger: 2, x: 400, y: 320, size: 8 } });
    w.apply({ dt: CONFIG.grazingMs, op: { kind: 'wait' } });
    expect(w.sessions.map((s) => s.calls)).toEqual([['down', 'move', 'cancel:palm']]);
    w.apply({ dt: 10, op: { kind: 'touchUp', finger: 1 } });
    w.apply({ dt: 10, op: { kind: 'touchUp', finger: 2 } });
    expect(w.tokensHeld()).toBe(0);
    expect(w.violations).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The grazing buffer's merged replay
// ---------------------------------------------------------------------------------------------------------------

describe('[GEST-1] fingers held by the grazing buffer replay in one order', () => {
  it.each([
    [2, 'undo2'],
    [3, 'redo3'],
  ] as const)(
    'replays a %i-finger tap whose events share one timestamp as one tap (%s): landings before lifts',
    (n, kind) => {
      const w = make({ mode: 'scroll', standalone: true, claimLeft: false });
      // WebKit's event clock steps by 1 ms, so a fast tap can carry one timestamp on every event.
      for (let f = 1; f <= n; f++)
        w.apply({ dt: 0, op: { kind: 'touchDown', finger: f, x: 200 + f * 120, y: 320, size: 8 } });
      for (let f = n; f >= 1; f--) w.apply({ dt: 0, op: { kind: 'touchUp', finger: f } });
      expect(w.gestures).toEqual([]);

      w.apply({ dt: CONFIG.grazingMs, op: { kind: 'wait' } });
      expect(w.gestures).toEqual([kind]);
      // No 1-finger tap follows once its arrival window has passed.
      w.apply({ dt: 400, op: { kind: 'wait' } });
      expect(w.gestures).toEqual([kind]);
      expect(w.tokensHeld()).toBe(0);
      expect(w.violations).toEqual([]);
    },
  );

  it('keeps each finger in its own order: a finger that lifts at the timestamp another lands still taps with it', () => {
    const w = make({ mode: 'scroll', standalone: true, claimLeft: false });
    w.apply({ dt: 0, op: { kind: 'touchDown', finger: 1, x: 320, y: 320, size: 8 } });
    w.apply({ dt: 20, op: { kind: 'touchDown', finger: 2, x: 440, y: 320, size: 8 } });
    w.apply({ dt: 0, op: { kind: 'touchUp', finger: 1 } });
    w.apply({ dt: 10, op: { kind: 'touchUp', finger: 2 } });
    w.apply({ dt: CONFIG.grazingMs + 400, op: { kind: 'wait' } });
    expect(w.gestures).toEqual(['undo2']);
    expect(w.violations).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The router's touch guard with the shield installed (ADR-0006 §2 rule 7, §3)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Dispatches a cancelable `touchstart` on `target` with `touches` fingers down; `changed` holds the client x of each
 * new touch (`undefined`: the event has no `changedTouches`, like a script-made event in a browser without touch
 * constructors).
 */
function touchStart(target: EventTarget, touches: number, changed?: readonly number[]): Event {
  const ev = new Event('touchstart', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'touches', { value: { length: touches } });
  if (changed !== undefined)
    Object.defineProperty(ev, 'changedTouches', {
      value: {
        length: changed.length,
        item: (i: number) => {
          const clientX = changed[i];
          return clientX === undefined ? null : { clientX };
        },
      },
    });
  target.dispatchEvent(ev);
  return ev;
}

/** A focused canvas text box (`.text-layer [contenteditable="true"]`) inside the world's viewport. */
function focusTextBox(w: World): HTMLElement {
  const layer = document.createElement('div');
  layer.className = 'text-layer';
  const box = document.createElement('div');
  box.setAttribute('contenteditable', 'true');
  box.tabIndex = 0;
  layer.append(box);
  w.viewport.append(layer);
  box.focus();
  expect(document.activeElement).toBe(box);
  return box;
}

describe('[GEST-1][TXT-1] the touch guard with the shield (ADR-0006 §2 rule 7, §3)', () => {
  const right = (): number => window.innerWidth - 10;

  it('prevents a touchstart in either Safari-tab edge band, even over a focused text box', () => {
    const w = make({ mode: 'scroll', standalone: false, claimLeft: false });
    const box = focusTextBox(w);
    expect(touchStart(box, 1, [300]).defaultPrevented).toBe(false);
    expect(touchStart(box, 1, [10]).defaultPrevented).toBe(true);
    expect(touchStart(box, 1, [right()]).defaultPrevented).toBe(true);
    // One new touch in the band is enough.
    expect(touchStart(box, 1, [300, 10]).defaultPrevented).toBe(true);
  });

  it('leaves the edges alone in a standalone app: one finger over a focused text box is not prevented', () => {
    const w = make({ mode: 'scroll', standalone: true, claimLeft: false });
    const box = focusTextBox(w);
    expect(touchStart(box, 1, [10]).defaultPrevented).toBe(false);
    expect(touchStart(box, 1, [right()]).defaultPrevented).toBe(false);
  });

  it('lets three or more fingers through to iPadOS while a canvas text box is focused, and still guards two', () => {
    const w = make({ mode: 'scroll', standalone: true, claimLeft: false });
    const canvas = w.viewport.querySelector('canvas');
    if (canvas === null) throw new Error('no canvas');
    expect(touchStart(canvas, 3, [300, 340, 380]).defaultPrevented).toBe(true);
    const box = focusTextBox(w);
    expect(touchStart(canvas, 2, [300, 340]).defaultPrevented).toBe(true);
    expect(touchStart(canvas, 3, [300, 340, 380]).defaultPrevented).toBe(false);
    expect(touchStart(box, 4, [300, 340, 380, 420]).defaultPrevented).toBe(false);
  });

  it('reads a touchstart without changedTouches as no edge touch: no exception, the guard still prevents it', () => {
    const w = make({ mode: 'scroll', standalone: false, claimLeft: false });
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent): void => {
      errors.push(e.error);
    };
    window.addEventListener('error', onError);
    try {
      expect(touchStart(w.viewport, 2).defaultPrevented).toBe(true);
    } finally {
      window.removeEventListener('error', onError);
    }
    expect(errors).toEqual([]);
    expect(w.violations).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// E2, E3, E4 under random interleavings
// ---------------------------------------------------------------------------------------------------------------

const finger = fc.integer({ min: 1, max: 4 });
const xArb = fc.oneof(fc.integer({ min: 0, max: SCREEN.width }), fc.constantFrom(4, 20, 100, 996));
const yArb = fc.oneof(fc.integer({ min: 0, max: SCREEN.height }), fc.constantFrom(100, 790));
/** Mostly fingers; sometimes a contact larger than `contactSizePt` (88). */
const sizeArb = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom(16, 40, 80) },
  { weight: 1, arbitrary: fc.constantFrom(94, 120) },
);
const delta = fc.integer({ min: -60, max: 60 });

const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant('touchDown' as const),
      finger,
      x: xArb,
      y: yArb,
      size: sizeArb,
    }),
  },
  {
    weight: 8,
    arbitrary: fc.record({
      kind: fc.constant('touchMove' as const),
      finger,
      dx: delta,
      dy: delta,
      size: sizeArb,
    }),
  },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('touchUp' as const), finger }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('touchCancel' as const), finger }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('penDown' as const), x: xArb, y: yArb }) },
  {
    weight: 3,
    arbitrary: fc.record({ kind: fc.constant('penMove' as const), dx: delta, dy: delta }),
  },
  { weight: 2, arbitrary: fc.constant<Op>({ kind: 'penUp' }) },
  { weight: 1, arbitrary: fc.constant<Op>({ kind: 'penCancel' }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('penHover' as const), x: xArb, y: yArb }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('reclassify' as const), finger }) },
  { weight: 1, arbitrary: fc.constant<Op>({ kind: 'endAll' }) },
  { weight: 1, arbitrary: fc.constant<Op>({ kind: 'hidden' }) },
  { weight: 2, arbitrary: fc.constant<Op>({ kind: 'wait' }) },
);

const stepArb: fc.Arbitrary<Step> = fc.record({
  dt: fc.oneof(
    { weight: 4, arbitrary: fc.integer({ min: 0, max: 40 }) },
    { weight: 1, arbitrary: fc.integer({ min: 0, max: 900 }) },
  ),
  op: opArb,
});

type PropertyInput = [
  mode: DeviceSettings['oneFingerMode'],
  standalone: boolean,
  claimLeft: boolean,
  steps: Step[],
];

/** Runs one input, checks E2, E3 and E4, and returns how each stroke and claim ended (`tool up`, …). */
function endings(...[mode, standalone, claimLeft, steps]: PropertyInput): string[] {
  const w = world({ mode, standalone, claimLeft });
  try {
    for (const step of steps) w.apply(step);
    w.finish();
    expect(w.violations).toEqual([]);
    return w.sessions.map((s) => {
      // E2: every stroke or claim that started ended exactly once, and nothing followed its end.
      expect(s.open).toBe(false);
      expect(s.calls.filter((c) => c !== 'down' && c !== 'move')).toHaveLength(1);
      return `${s.kind} ${s.calls[s.calls.length - 1] ?? ''}`;
    });
  } finally {
    w.destroy();
  }
}

const after = (dt: number, op: Op): Step => ({ dt, op });
const fingerDown = (x: number): Step =>
  after(0, { kind: 'touchDown', finger: 1, x, y: 400, size: 8 });
/** Past the grazing buffer: a 1-finger Draw contact is a stroke now (a claim left of `CLAIM_X`). */
const grazed = after(CONFIG.grazingMs, { kind: 'wait' });
const penLands = [after(10, { kind: 'penDown', x: 600, y: 400 }), after(10, { kind: 'penUp' })];

/**
 * One fixed input per ending the property must reach. Random runs reach some of them only rarely (a claimed finger
 * that turns into a palm), so these run first in every run of the property, whatever its seed.
 */
const ENDINGS: readonly (readonly [key: string, input: PropertyInput])[] = [
  [
    'tool up',
    ['draw', true, false, [fingerDown(300), grazed, after(10, { kind: 'touchUp', finger: 1 })]],
  ],
  ['tool cancel:palm', ['draw', true, false, [fingerDown(300), grazed, ...penLands]]],
  [
    'tool cancel:system',
    ['draw', true, false, [fingerDown(300), grazed, after(10, { kind: 'touchCancel', finger: 1 })]],
  ],
  [
    'tool cancel:lifecycle',
    ['draw', false, false, [fingerDown(300), grazed, after(10, { kind: 'hidden' })]],
  ],
  [
    'claim up',
    ['draw', true, true, [fingerDown(100), grazed, after(10, { kind: 'touchUp', finger: 1 })]],
  ],
  ['claim cancel:palm', ['draw', true, true, [fingerDown(100), grazed, ...penLands]]],
];

describe('[GEST-1] random pen, finger and palm interleavings (fast-check)', () => {
  it.each(ENDINGS)('reaches "%s" in its fixed example', (key, input) => {
    expect(endings(...input)).toContain(key);
  });

  it('keep E2, E3 and E4 in every 1-finger mode, standalone or in a Safari tab, with and without claims', () => {
    /** How often each ending happened over all runs, so the property is never vacuous. */
    const seen = new Map<string, number>();
    fc.assert(
      fc.property(
        fc.constantFrom<DeviceSettings['oneFingerMode']>('scroll', 'draw', 'nothing'),
        fc.boolean(),
        fc.boolean(),
        fc.array(stepArb, { minLength: 1, maxLength: 60 }),
        (mode, standalone, claimLeft, steps) => {
          for (const key of endings(mode, standalone, claimLeft, steps))
            seen.set(key, (seen.get(key) ?? 0) + 1);
        },
      ),
      { numRuns: 300, examples: ENDINGS.map(([, input]) => input) },
    );
    for (const [key] of ENDINGS) expect(seen.get(key) ?? 0, key).toBeGreaterThan(0);
  });
});
