import type { Locator } from './test.ts';

export interface TouchPoint {
  readonly x: number;
  readonly y: number;
}

export interface FingerContactOptions {
  readonly basePointerId?: number;
  readonly width?: number;
  readonly height?: number;
}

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

  await target.evaluate(
    (el, payload: { list: SerializedContact[]; dx: number; dy: number; steps: number }) => {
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

      for (let step = 1; step <= payload.steps; step++) {
        const t = step / payload.steps;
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
              width: c.width,
              height: c.height,
              pressure: 0.5,
              button: -1,
              buttons: 1,
            }),
          );
        }
      }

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
            width: c.width,
            height: c.height,
            pressure: 0,
            button: 0,
            buttons: 0,
          }),
        );
      }
    },
    { list: contacts, dx: delta.x, dy: delta.y, steps },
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
            width: 22,
            height: 22,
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
    },
  );
}

/**
 * Simulates a large resting palm contact (`width >= 64`, `height >= 80`, R4a §1 & §5) for palm-rejection tests.
 */
export async function palmContact(
  target: Locator,
  point: TouchPoint,
  options: { pointerId?: number; width?: number; height?: number } = {},
): Promise<void> {
  await fingerTap(target, [point], {
    basePointerId: options.pointerId ?? 301,
    width: options.width ?? 68,
    height: options.height ?? 84,
  });
}
