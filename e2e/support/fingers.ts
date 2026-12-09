import type { Locator } from './test.ts';

export interface TouchPoint {
  readonly x: number;
  readonly y: number;
}

export interface FingerContactOptions {
  readonly basePointerId?: number;
  /** Contact size in CSS px (default 22 × 22, smaller than a real iPad fingertip: see `IPAD_FINGERTIP_PT`). */
  readonly width?: number;
  readonly height?: number;
}

/**
 * The contact width and height of a light fingertip on a real iPad, in CSS px (1:1 with pt on iPadOS), for the
 * `width`/`height` options (HF1). WebKit on iOS sets `PointerEvent.width/height` to 2 × `UITouch.majorRadius`
 * (WebCore `PointerEventIOS.cpp`), which UIKit reports in steps of about 5.21 pt, so fingertips arrive about 41.7 to
 * 62.5 wide and palms from about 83.4 (step values from developer reports, unverified on a device).
 */
export const IPAD_FINGERTIP_PT = 41.7;

interface SerializedContact {
  readonly pointerId: number;
  readonly isPrimary: boolean;
  readonly clientX: number;
  readonly clientY: number;
  readonly width: number;
  readonly height: number;
}

async function resolveContacts(
  target: Locator,
  points: readonly TouchPoint[],
  opts: FingerContactOptions = {},
): Promise<SerializedContact[]> {
  if (points.length < 1 || points.length > 4) {
    throw new Error(`Multi-touch helper supports 1 to 4 fingers; got ${String(points.length)}.`);
  }
  const box = await target.boundingBox();
  if (!box) {
    throw new Error('Target element for touch gesture is not visible.');
  }
  const baseId = opts.basePointerId ?? 101;
  const width = opts.width ?? 22;
  const height = opts.height ?? 22;

  return points.map((pt, idx) => ({
    pointerId: baseId + idx,
    isPrimary: idx === 0,
    clientX: box.x + pt.x,
    clientY: box.y + pt.y,
    width,
    height,
  }));
}

/**
 * Dispatches a 1–4 finger simultaneous tap (`pointerdown` → `pointerup`) on `target`.
 */
export async function fingerTap(
  target: Locator,
  points: readonly TouchPoint[],
  options: FingerContactOptions = {},
): Promise<void> {
  const contacts = await resolveContacts(target, points, options);
  await target.evaluate((el, list: SerializedContact[]) => {
    const PointerEventCtor = (
      globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
      }
    ).PointerEvent;
    const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };

    for (const c of list) {
      targetEl.dispatchEvent(
        new PointerEventCtor('pointerdown', {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: c.pointerId,
          pointerType: 'touch',
          isPrimary: c.isPrimary,
          clientX: c.clientX,
          clientY: c.clientY,
          width: c.width,
          height: c.height,
          pressure: 0.5,
          button: 0,
          buttons: 1,
        }),
      );
    }

    for (const c of [...list].reverse()) {
      targetEl.dispatchEvent(
        new PointerEventCtor('pointerup', {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: c.pointerId,
          pointerType: 'touch',
          isPrimary: c.isPrimary,
          clientX: c.clientX,
          clientY: c.clientY,
          width: c.width,
          height: c.height,
          pressure: 0,
          button: 0,
          buttons: 0,
        }),
      );
    }
  }, contacts);
}

/**
 * Dispatches a 1–4 finger hold (`pointerdown` → wait `durationMs` → `pointerup`) on `target`.
 */
export async function fingerHold(
  target: Locator,
  points: readonly TouchPoint[],
  durationMs: number,
  options: FingerContactOptions = {},
): Promise<void> {
  const contacts = await resolveContacts(target, points, options);
  await target.evaluate(
    async (el, payload: { list: SerializedContact[]; durationMs: number }) => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };

      for (const c of payload.list) {
        targetEl.dispatchEvent(
          new PointerEventCtor('pointerdown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: c.pointerId,
            pointerType: 'touch',
            isPrimary: c.isPrimary,
            clientX: c.clientX,
            clientY: c.clientY,
            width: c.width,
            height: c.height,
            pressure: 0.5,
            button: 0,
            buttons: 1,
          }),
        );
      }

      await new Promise<void>((resolve) => {
        setTimeout(resolve, payload.durationMs);
      });

      for (const c of [...payload.list].reverse()) {
        targetEl.dispatchEvent(
          new PointerEventCtor('pointerup', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: c.pointerId,
            pointerType: 'touch',
            isPrimary: c.isPrimary,
            clientX: c.clientX,
            clientY: c.clientY,
            width: c.width,
            height: c.height,
            pressure: 0,
            button: 0,
            buttons: 0,
          }),
        );
      }
    },
    { list: contacts, durationMs },
  );
}

export interface FingerDragOptions extends FingerContactOptions {
  readonly steps?: number;
  /** Optional contact diameter per step (index 0 = down, subsequent indices = moves/up). */
  readonly widths?: readonly number[];
}

/**
 * Drags 1–4 fingers simultaneously by `(delta.x, delta.y)` across `steps` increments.
 */
export async function fingerDrag(
  target: Locator,
  startPoints: readonly TouchPoint[],
  delta: TouchPoint,
  options: FingerDragOptions = {},
): Promise<void> {
  const contacts = await resolveContacts(target, startPoints, options);
  const steps = Math.max(1, options.steps ?? 5);
  const widths = options.widths ?? null;

  await target.evaluate(
    (
      el,
      payload: {
        list: SerializedContact[];
        dx: number;
        dy: number;
        steps: number;
        widths: readonly number[] | null;
      },
    ) => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
      const sizeAt = (stepIdx: number, fallbackW: number, fallbackH: number) => {
        if (payload.widths === null || payload.widths.length === 0) {
          return { width: fallbackW, height: fallbackH };
        }
        const s = payload.widths[Math.min(stepIdx, payload.widths.length - 1)] ?? fallbackW;
        return { width: s, height: s };
      };

      const downSize = sizeAt(0, payload.list[0]?.width ?? 22, payload.list[0]?.height ?? 22);
      for (const c of payload.list) {
        targetEl.dispatchEvent(
          new PointerEventCtor('pointerdown', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: c.pointerId,
            pointerType: 'touch',
            isPrimary: c.isPrimary,
            clientX: c.clientX,
            clientY: c.clientY,
            width: payload.widths !== null ? downSize.width : c.width,
            height: payload.widths !== null ? downSize.height : c.height,
            pressure: 0.5,
            button: 0,
            buttons: 1,
          }),
        );
      }

      for (let step = 1; step <= payload.steps; step++) {
        const t = step / payload.steps;
        const moveSize = sizeAt(step, payload.list[0]?.width ?? 22, payload.list[0]?.height ?? 22);
        for (const c of payload.list) {
          targetEl.dispatchEvent(
            new PointerEventCtor('pointermove', {
              bubbles: true,
              cancelable: true,
              composed: true,
              pointerId: c.pointerId,
              pointerType: 'touch',
              isPrimary: c.isPrimary,
              clientX: c.clientX + payload.dx * t,
              clientY: c.clientY + payload.dy * t,
              width: payload.widths !== null ? moveSize.width : c.width,
              height: payload.widths !== null ? moveSize.height : c.height,
              pressure: 0.5,
              button: -1,
              buttons: 1,
            }),
          );
        }
      }

      const upSize = sizeAt(
        payload.steps,
        payload.list[0]?.width ?? 22,
        payload.list[0]?.height ?? 22,
      );
      for (const c of [...payload.list].reverse()) {
        targetEl.dispatchEvent(
          new PointerEventCtor('pointerup', {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: c.pointerId,
            pointerType: 'touch',
            isPrimary: c.isPrimary,
            clientX: c.clientX + payload.dx,
            clientY: c.clientY + payload.dy,
            width: payload.widths !== null ? upSize.width : c.width,
            height: payload.widths !== null ? upSize.height : c.height,
            pressure: 0,
            button: 0,
            buttons: 0,
          }),
        );
      }
    },
    { list: contacts, dx: delta.x, dy: delta.y, steps, widths },
  );
}

export interface FingerFlingOptions extends FingerContactOptions {
  /** Moves per finger (default 10). */
  readonly steps?: number;
  /** Milliseconds between two moves of one finger (default 8, a 120 Hz touch rate). */
  readonly stepMs?: number;
}

/**
 * Drags 1–4 fingers by `(delta.x, delta.y)` with one finger moving per event, as touch hardware delivers a
 * multi-finger drag, then lifts them at full speed (a fling). Every event carries a deterministic `timeStamp`, ending
 * just before the dispatch, so the release velocity is `delta / (steps × stepMs)` however slowly the browser runs.
 */
export async function fingerFling(
  target: Locator,
  startPoints: readonly TouchPoint[],
  delta: TouchPoint,
  options: FingerFlingOptions = {},
): Promise<void> {
  const contacts = await resolveContacts(target, startPoints, options);
  const steps = Math.max(1, options.steps ?? 10);
  const stepMs = Math.max(1, options.stepMs ?? 8);

  await target.evaluate(
    (
      el,
      p: { list: SerializedContact[]; dx: number; dy: number; steps: number; stepMs: number },
    ) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
        performance: { now(): number };
      };
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
      // Timestamps run from `base` to just before now, in the event clock (`performance.now()`).
      const base = g.performance.now() - (p.steps + 2) * p.stepMs;
      const emit = (
        type: string,
        c: SerializedContact,
        f: number,
        buttons: number,
        timeStamp: number,
      ): void => {
        const ev = new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: c.pointerId,
          pointerType: 'touch',
          isPrimary: c.isPrimary,
          clientX: c.clientX + p.dx * f,
          clientY: c.clientY + p.dy * f,
          width: c.width,
          height: c.height,
          pressure: buttons > 0 ? 0.5 : 0,
          button: type === 'pointermove' ? -1 : 0,
          buttons,
        });
        Object.defineProperty(ev, 'timeStamp', { value: timeStamp });
        targetEl.dispatchEvent(ev);
      };
      p.list.forEach((c, i) => {
        emit('pointerdown', c, 0, 1, base + i * 0.1);
      });
      for (let step = 1; step <= p.steps; step++) {
        p.list.forEach((c, i) => {
          emit('pointermove', c, step / p.steps, 1, base + step * p.stepMs + i * 0.5);
        });
      }
      p.list.forEach((c, i) => {
        emit('pointerup', c, 1, 0, base + p.steps * p.stepMs + 1 + i * 0.5);
      });
    },
    { list: contacts, dx: delta.x, dy: delta.y, steps, stepMs },
  );
}

export interface FingerPinchOptions {
  readonly center: TouchPoint;
  readonly startDistance: number;
  readonly endDistance: number;
  readonly steps?: number;
  readonly basePointerId?: number;
  /** Contact size of each finger in CSS px (default 22 × 22). */
  readonly width?: number;
  readonly height?: number;
}

/**
 * Performs a symmetric two-finger pinch/spread gesture around `center`.
 */
export async function fingerPinch(target: Locator, options: FingerPinchOptions): Promise<void> {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error('Target element for fingerPinch is not visible.');
  }
  const cx = box.x + options.center.x;
  const cy = box.y + options.center.y;
  const steps = Math.max(1, options.steps ?? 6);
  const idA = options.basePointerId ?? 201;
  const idB = idA + 1;

  await target.evaluate(
    (
      el,
      p: {
        cx: number;
        cy: number;
        startHalf: number;
        endHalf: number;
        steps: number;
        idA: number;
        idB: number;
        width: number;
        height: number;
      },
    ) => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };

      const emit = (
        type: string,
        pointerId: number,
        isPrimary: boolean,
        x: number,
        y: number,
        buttons: number,
      ): void => {
        targetEl.dispatchEvent(
          new PointerEventCtor(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId,
            pointerType: 'touch',
            isPrimary,
            clientX: x,
            clientY: y,
            width: p.width,
            height: p.height,
            pressure: buttons > 0 ? 0.5 : 0,
            button: type === 'pointermove' ? -1 : 0,
            buttons,
          }),
        );
      };

      emit('pointerdown', p.idA, true, p.cx - p.startHalf, p.cy, 1);
      emit('pointerdown', p.idB, false, p.cx + p.startHalf, p.cy, 1);

      for (let s = 1; s <= p.steps; s++) {
        const half = p.startHalf + (p.endHalf - p.startHalf) * (s / p.steps);
        emit('pointermove', p.idA, true, p.cx - half, p.cy, 1);
        emit('pointermove', p.idB, false, p.cx + half, p.cy, 1);
      }

      emit('pointerup', p.idB, false, p.cx + p.endHalf, p.cy, 0);
      emit('pointerup', p.idA, true, p.cx - p.endHalf, p.cy, 0);
    },
    {
      cx,
      cy,
      startHalf: options.startDistance / 2,
      endHalf: options.endDistance / 2,
      steps,
      idA,
      idB,
      width: options.width ?? 22,
      height: options.height ?? 22,
    },
  );
}

/**
 * Simulates a large resting palm contact (`width >= 115`, `height >= 125`, > 112 pt relaxed cap) for palm-rejection tests.
 */
export async function palmContact(
  target: Locator,
  point: TouchPoint,
  options: { pointerId?: number; width?: number; height?: number } = {},
): Promise<void> {
  await fingerTap(target, [point], {
    basePointerId: options.pointerId ?? 301,
    width: options.width ?? 115,
    height: options.height ?? 125,
  });
}

// --- Timed touch and pen sequences (B12) -----------------------------------------------------------------------------

/** One event of a timed touch-and-pen sequence (`pointerSequence`). */
export interface TimedPointerStep {
  readonly type: 'down' | 'move' | 'up' | 'cancel';
  readonly pointerType: 'touch' | 'pen';
  readonly pointerId: number;
  /** Relative to the target's box. */
  readonly x: number;
  readonly y: number;
  /** Milliseconds after the sequence starts. */
  readonly t: number;
  /** Contact size in CSS px (default 22 × 22 for a finger, 0.5 × 0.5 for the pen). */
  readonly width?: number;
  readonly height?: number;
}

/**
 * Dispatches a timed sequence of touch and pen events on `target`, in array order. Every event carries a deterministic
 * `timeStamp` (as `fingerFling` does): the latest step lands just before the dispatch and the others `t` apart from
 * it, so time-based rules (tap windows, hold delays, the pen lockout, the grazing buffer, release velocity) see the
 * intended timing however slowly the browser runs. `isPrimary` follows the browser rule: a pointer is primary when no
 * other pointer of its type is down as it lands, and stays so until it lifts.
 */
export async function pointerSequence(
  target: Locator,
  steps: readonly TimedPointerStep[],
): Promise<void> {
  const box = await target.boundingBox();
  if (!box) {
    throw new Error('Target element for pointerSequence is not visible.');
  }
  await target.evaluate(
    (el, p: { steps: readonly TimedPointerStep[]; left: number; top: number }) => {
      const g = globalThis as unknown as {
        PointerEvent: new (type: string, init?: Record<string, unknown>) => object;
        performance: { now(): number };
      };
      const targetEl = el as unknown as { dispatchEvent: (ev: unknown) => boolean };
      let end = 0;
      for (const s of p.steps) end = Math.max(end, s.t);
      const base = g.performance.now() - end - 2;
      /** Pointers down now: their type and the `isPrimary` they landed with. */
      const down = new Map<number, { readonly type: string; readonly primary: boolean }>();
      for (const s of p.steps) {
        let state = down.get(s.pointerId);
        if (s.type === 'down' || state === undefined) {
          let alone = true;
          for (const [id, other] of down) {
            if (id !== s.pointerId && other.type === s.pointerType) alone = false;
          }
          state = { type: s.pointerType, primary: alone };
          if (s.type === 'down') down.set(s.pointerId, state);
        }
        if (s.type === 'up' || s.type === 'cancel') down.delete(s.pointerId);
        const pressed = s.type === 'down' || s.type === 'move';
        const pen = s.pointerType === 'pen';
        const ev = new g.PointerEvent(`pointer${s.type}`, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: s.pointerId,
          pointerType: s.pointerType,
          isPrimary: state.primary,
          clientX: p.left + s.x,
          clientY: p.top + s.y,
          width: s.width ?? (pen ? 0.5 : 22),
          height: s.height ?? (pen ? 0.5 : 22),
          pressure: pressed ? 0.5 : 0,
          button: s.type === 'move' ? -1 : 0,
          buttons: pressed ? 1 : 0,
        });
        Object.defineProperty(ev, 'timeStamp', { value: base + s.t });
        targetEl.dispatchEvent(ev);
      }
    },
    { steps, left: box.x, top: box.y },
  );
}

/** One touch event of a timed sequence: `t` ms after the sequence starts, `(x, y)` relative to the target's box. */
export interface TimedTouchStep {
  readonly type: 'down' | 'move' | 'up' | 'cancel';
  /** Finger index (0–3): pointer id `basePointerId + finger`. `isPrimary` is set as `pointerSequence` sets it. */
  readonly finger: number;
  readonly x: number;
  readonly y: number;
  readonly t: number;
  /** Optional per-step contact diameter override (CSS px). */
  readonly width?: number;
  readonly height?: number;
}

/**
 * Dispatches a timed touch sequence on `target` through `pointerSequence` (deterministic timestamps, browser
 * `isPrimary`): the sequence's last step lands just before the dispatch, earlier steps `t` apart from it, so
 * time-based rules (tap windows, hold delays, release velocity) see the intended timing however slowly the browser
 * runs.
 */
export async function fingerSequence(
  target: Locator,
  steps: readonly TimedTouchStep[],
  options: FingerContactOptions = {},
): Promise<void> {
  const baseId = options.basePointerId ?? 101;
  const width = options.width ?? 22;
  const height = options.height ?? 22;
  await pointerSequence(
    target,
    steps.map((s) => ({
      type: s.type,
      pointerType: 'touch',
      pointerId: baseId + s.finger,
      x: s.x,
      y: s.y,
      t: s.t,
      width: s.width ?? width,
      height: s.height ?? height,
    })),
  );
}

export interface FingerDoubleTapOptions extends FingerContactOptions {
  /** Milliseconds from the first lift to the second touch (default 150: past the 75 ms arrival window). */
  readonly gapMs?: number;
  /** Milliseconds each tap stays down (default 40). */
  readonly holdMs?: number;
}

/**
 * A 1-finger double tap at `point` (relative to the target's box), with deterministic timestamps. Each tap has its
 * own pointer id (`basePointerId`, then `basePointerId + 1`), as browsers give every new touch a new id.
 */
export async function fingerDoubleTap(
  target: Locator,
  point: TouchPoint,
  options: FingerDoubleTapOptions = {},
): Promise<void> {
  const gap = options.gapMs ?? 150;
  const hold = options.holdMs ?? 40;
  const { x, y } = point;
  await fingerSequence(
    target,
    [
      { type: 'down', finger: 0, x, y, t: 0 },
      { type: 'up', finger: 0, x, y, t: hold },
      { type: 'down', finger: 1, x, y, t: hold + gap },
      { type: 'up', finger: 1, x, y, t: hold + gap + hold },
    ],
    options,
  );
}

export interface FingerPinchTimedOptions extends FingerPinchOptions {
  /** Milliseconds between two moves (default 8, a 120 Hz touch rate). */
  readonly stepMs?: number;
  /** Milliseconds the fingers rest at the end distance before they lift (default 0: still closing at the lift). */
  readonly restMs?: number;
  /** Optional contact diameter per step (index 0 = down, subsequent indices = moves/up). */
  readonly widths?: readonly number[];
}

/**
 * A symmetric two-finger pinch like `fingerPinch`, with deterministic timestamps: the distance changes over
 * `steps × stepMs`, then the fingers rest `restMs` before lifting. With no rest the pinch ends while still closing
 * fast; a rest longer than the 80 ms momentum window ends it at rest.
 */
export async function fingerPinchTimed(
  target: Locator,
  options: FingerPinchTimedOptions,
): Promise<void> {
  const steps = Math.max(1, options.steps ?? 6);
  const stepMs = Math.max(1, options.stepMs ?? 8);
  const rest = Math.max(0, options.restMs ?? 0);
  const { x: cx, y: cy } = options.center;
  const startHalf = options.startDistance / 2;
  const endHalf = options.endDistance / 2;
  const widths = options.widths;
  const sizeAt = (idx: number): { width?: number; height?: number } => {
    if (widths === undefined || widths.length === 0) return {};
    const s = widths[Math.min(idx, widths.length - 1)];
    return s === undefined ? {} : { width: s, height: s };
  };
  const seq: TimedTouchStep[] = [
    { type: 'down', finger: 0, x: cx - startHalf, y: cy, t: 0, ...sizeAt(0) },
    { type: 'down', finger: 1, x: cx + startHalf, y: cy, t: 0.1, ...sizeAt(0) },
  ];
  for (let s = 1; s <= steps; s++) {
    const half = startHalf + (endHalf - startHalf) * (s / steps);
    const sz = sizeAt(s);
    seq.push(
      { type: 'move', finger: 0, x: cx - half, y: cy, t: s * stepMs, ...sz },
      { type: 'move', finger: 1, x: cx + half, y: cy, t: s * stepMs + 0.5, ...sz },
    );
  }
  const liftAt = steps * stepMs + 1 + rest;
  const endSz = sizeAt(steps);
  seq.push(
    { type: 'up', finger: 1, x: cx + endHalf, y: cy, t: liftAt, ...endSz },
    { type: 'up', finger: 0, x: cx - endHalf, y: cy, t: liftAt + 0.5, ...endSz },
  );
  await fingerSequence(target, seq, {
    basePointerId: options.basePointerId ?? 201,
    ...(options.width === undefined ? {} : { width: options.width }),
    ...(options.height === undefined ? {} : { height: options.height }),
  });
}
