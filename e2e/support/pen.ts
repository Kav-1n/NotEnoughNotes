import type { Locator, Page } from './test.ts';

export interface PenSubSample {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly altitudeAngle?: number;
  readonly azimuthAngle?: number;
  readonly twist?: number;
}

export interface PenStrokePoint extends PenSubSample {
  readonly width?: number;
  readonly height?: number;
  readonly delayMs?: number;
  readonly coalesced?: readonly PenSubSample[];
  readonly predicted?: readonly PenSubSample[];
}

export interface DrawPenStrokeOptions {
  readonly mode?: 'synthetic' | 'trusted';
  readonly pointerId?: number;
  readonly terminal?: 'up' | 'cancel';
}

interface SerializedSample {
  readonly clientX: number;
  readonly clientY: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly altitudeAngle: number | undefined;
  readonly azimuthAngle: number | undefined;
  readonly twist: number;
  readonly width: number;
  readonly height: number;
  readonly delayMs: number;
  /** Event time after the pen-down's (ms): the deterministic `timeStamp` offset. */
  readonly offsetMs: number;
  readonly coalesced: readonly {
    readonly clientX: number;
    readonly clientY: number;
    readonly pressure: number;
    readonly tiltX: number;
    readonly tiltY: number;
    readonly altitudeAngle: number | undefined;
    readonly azimuthAngle: number | undefined;
    readonly twist: number;
  }[];
  readonly predicted: readonly {
    readonly clientX: number;
    readonly clientY: number;
    readonly pressure: number;
    readonly tiltX: number;
    readonly tiltY: number;
    readonly altitudeAngle: number | undefined;
    readonly azimuthAngle: number | undefined;
    readonly twist: number;
  }[];
}

/** Synthetic points that have no `delayMs` are this far apart on their event timestamps. */
const SYNTHETIC_SAMPLE_GAP_MS = 1;

/**
 * Draws an Apple Pencil (`pointerType: 'pen'`) stroke on `target` (coordinates relative to `target`'s top-left).
 * - `mode: 'synthetic'` (default, all browsers): dispatches constructed `PointerEvent`s with pressure, tilt,
 *   altitude/azimuth, twist, contact size, and `coalescedEvents`/`predictedEvents` where `PointerEventInit` supports them.
 *   Each event carries a deterministic `timeStamp`: the pen-down has the time the helper starts, each later point
 *   comes `delayMs` after the one before it (1 ms when it has no delay), its coalesced samples are spread evenly in
 *   between, predicted samples share its time, and the lift or cancel has the last point's time. A short stroke
 *   therefore stays short however long the page takes to handle each event, as with trusted input, whose timestamps
 *   record when the input happened (B1b-fix ruling 11). `delayMs` still waits that long in real time.
 * - `mode: 'trusted'` (Chromium only): sends CDP `Input.dispatchMouseEvent` with `pointerType: 'pen'`, exercising
 *   the real browser hit-test, `isTrusted: true`, and `touch-action: none` path.
 */
export async function drawPenStroke(
  page: Page,
  target: Locator,
  points: readonly PenStrokePoint[],
  options: DrawPenStrokeOptions = {},
): Promise<void> {
  if (points.length === 0) {
    throw new Error('drawPenStroke requires at least 1 point.');
  }

  const box = await target.boundingBox();
  if (!box) {
    throw new Error('Target element for drawPenStroke is not visible.');
  }

  const mode = options.mode ?? 'synthetic';
  const pointerId = options.pointerId ?? 41;

  const offsets: number[] = [];
  for (const pt of points) {
    const previous = offsets[offsets.length - 1];
    const delay = pt.delayMs ?? 0;
    offsets.push(
      previous === undefined ? 0 : previous + (delay > 0 ? delay : SYNTHETIC_SAMPLE_GAP_MS),
    );
  }

  const normalized: SerializedSample[] = points.map((pt, index) => ({
    offsetMs: offsets[index] ?? 0,
    clientX: box.x + pt.x,
    clientY: box.y + pt.y,
    pressure: pt.pressure ?? 0.5,
    tiltX: pt.tiltX ?? 0,
    tiltY: pt.tiltY ?? 0,
    altitudeAngle: pt.altitudeAngle,
    azimuthAngle: pt.azimuthAngle,
    twist: pt.twist ?? 0,
    width: pt.width ?? 0.5,
    height: pt.height ?? 0.5,
    delayMs: pt.delayMs ?? 0,
    coalesced: (pt.coalesced ?? []).map((sub) => ({
      clientX: box.x + sub.x,
      clientY: box.y + sub.y,
      pressure: sub.pressure ?? pt.pressure ?? 0.5,
      tiltX: sub.tiltX ?? pt.tiltX ?? 0,
      tiltY: sub.tiltY ?? pt.tiltY ?? 0,
      altitudeAngle: sub.altitudeAngle ?? pt.altitudeAngle,
      azimuthAngle: sub.azimuthAngle ?? pt.azimuthAngle,
      twist: sub.twist ?? pt.twist ?? 0,
    })),
    predicted: (pt.predicted ?? []).map((sub) => ({
      clientX: box.x + sub.x,
      clientY: box.y + sub.y,
      pressure: sub.pressure ?? pt.pressure ?? 0.5,
      tiltX: sub.tiltX ?? pt.tiltX ?? 0,
      tiltY: sub.tiltY ?? pt.tiltY ?? 0,
      altitudeAngle: sub.altitudeAngle ?? pt.altitudeAngle,
      azimuthAngle: sub.azimuthAngle ?? pt.azimuthAngle,
      twist: sub.twist ?? pt.twist ?? 0,
    })),
  }));

  if (mode === 'trusted') {
    if (options.terminal === 'cancel')
      throw new Error('Cancellation requires synthetic pointer input');
    const cdp = await page.context().newCDPSession(page);
    try {
      const first = normalized[0];
      if (!first) {
        return;
      }
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: first.clientX,
        y: first.clientY,
        button: 'left',
        buttons: 1,
        clickCount: 1,
        pointerType: 'pen',
        force: first.pressure,
        tiltX: first.tiltX,
        tiltY: first.tiltY,
        twist: first.twist,
      });

      for (let i = 1; i < normalized.length; i++) {
        const sample = normalized[i];
        if (!sample) continue;
        if (sample.delayMs > 0) {
          await page.waitForTimeout(sample.delayMs);
        }
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: sample.clientX,
          y: sample.clientY,
          button: 'left',
          buttons: 1,
          pointerType: 'pen',
          force: sample.pressure,
          tiltX: sample.tiltX,
          tiltY: sample.tiltY,
          twist: sample.twist,
        });
      }

      const last = normalized[normalized.length - 1] ?? first;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: last.clientX,
        y: last.clientY,
        button: 'left',
        buttons: 0,
        clickCount: 1,
        pointerType: 'pen',
        force: 0,
        tiltX: last.tiltX,
        tiltY: last.tiltY,
        twist: last.twist,
      });
    } finally {
      await cdp.detach();
    }
    return;
  }

  await target.evaluate(
    async (el, payload: { samples: SerializedSample[]; pointerId: number; terminal: string }) => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init?: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;

      const targetEl = el as unknown as {
        dispatchEvent: (ev: unknown) => boolean;
      };

      const startedAt = (
        globalThis as unknown as { performance: { now(): number } }
      ).performance.now();
      const stamp = (ev: unknown, at: number): unknown => {
        Object.defineProperty(ev, 'timeStamp', { value: at, configurable: true });
        return ev;
      };
      /** True when `list` holds exactly `want`'s events, in order (so their stamped times survive). */
      const holds = (list: unknown, want: readonly unknown[]): boolean => {
        if (!Array.isArray(list)) return false;
        const got = list as readonly unknown[];
        return got.length === want.length && want.every((sub, j) => got[j] === sub);
      };

      const makeEvent = (
        type: string,
        sample: SerializedSample,
        buttons: number,
        pressure: number,
        includeSubEvents: boolean,
        previousOffsetMs: number = sample.offsetMs,
      ): unknown => {
        const at = startedAt + sample.offsetMs;
        const from = startedAt + previousOffsetMs;
        const coalescedEvents = includeSubEvents
          ? sample.coalesced.map((c, j) =>
              stamp(
                new PointerEventCtor(type, {
                  pointerId: payload.pointerId,
                  pointerType: 'pen',
                  isPrimary: true,
                  clientX: c.clientX,
                  clientY: c.clientY,
                  pressure: c.pressure,
                  tiltX: c.tiltX,
                  tiltY: c.tiltY,
                  twist: c.twist,
                  ...(c.altitudeAngle !== undefined ? { altitudeAngle: c.altitudeAngle } : {}),
                  ...(c.azimuthAngle !== undefined ? { azimuthAngle: c.azimuthAngle } : {}),
                  width: sample.width,
                  height: sample.height,
                  buttons,
                }),
                from + ((j + 1) * (at - from)) / (sample.coalesced.length + 1),
              ),
            )
          : [];

        const predictedEvents = includeSubEvents
          ? sample.predicted.map((p) =>
              stamp(
                new PointerEventCtor(type, {
                  pointerId: payload.pointerId,
                  pointerType: 'pen',
                  isPrimary: true,
                  clientX: p.clientX,
                  clientY: p.clientY,
                  pressure: p.pressure,
                  tiltX: p.tiltX,
                  tiltY: p.tiltY,
                  twist: p.twist,
                  ...(p.altitudeAngle !== undefined ? { altitudeAngle: p.altitudeAngle } : {}),
                  ...(p.azimuthAngle !== undefined ? { azimuthAngle: p.azimuthAngle } : {}),
                  width: sample.width,
                  height: sample.height,
                  buttons,
                }),
                at,
              ),
            )
          : [];

        const baseInit: Record<string, unknown> = {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: payload.pointerId,
          pointerType: 'pen',
          isPrimary: true,
          clientX: sample.clientX,
          clientY: sample.clientY,
          pressure,
          tiltX: sample.tiltX,
          tiltY: sample.tiltY,
          twist: sample.twist,
          ...(sample.altitudeAngle !== undefined ? { altitudeAngle: sample.altitudeAngle } : {}),
          ...(sample.azimuthAngle !== undefined ? { azimuthAngle: sample.azimuthAngle } : {}),
          width: sample.width,
          height: sample.height,
          button: type === 'pointerdown' || type === 'pointerup' ? 0 : -1,
          buttons,
        };

        let ev: unknown;
        try {
          ev = new PointerEventCtor(type, {
            ...baseInit,
            ...(coalescedEvents.length > 0 ? { coalescedEvents } : {}),
            ...(predictedEvents.length > 0 ? { predictedEvents } : {}),
          });
        } catch {
          ev = new PointerEventCtor(type, baseInit);
        }
        stamp(ev, at);

        // WinCairo WebKit on Windows clobbers `tiltX` to 90 in `new PointerEvent(...)` and omits
        // `altitudeAngle`, `azimuthAngle`, and `getCoalescedEvents` from `PointerEvent.prototype`.
        // Patch synthetic event instances whenever the host constructor drops or overwrites these fields.
        const rec = ev as Record<string, unknown>;
        if (rec.tiltX !== sample.tiltX) {
          Object.defineProperty(ev, 'tiltX', { value: sample.tiltX, configurable: true });
        }
        if (rec.tiltY !== sample.tiltY) {
          Object.defineProperty(ev, 'tiltY', { value: sample.tiltY, configurable: true });
        }
        if (sample.altitudeAngle !== undefined && rec.altitudeAngle !== sample.altitudeAngle) {
          Object.defineProperty(ev, 'altitudeAngle', {
            value: sample.altitudeAngle,
            configurable: true,
          });
        }
        if (sample.azimuthAngle !== undefined && rec.azimuthAngle !== sample.azimuthAngle) {
          Object.defineProperty(ev, 'azimuthAngle', {
            value: sample.azimuthAngle,
            configurable: true,
          });
        }
        // A host that copies the sub-events would also drop their stamped times.
        if (
          includeSubEvents &&
          (typeof rec.getCoalescedEvents !== 'function' ||
            !holds((rec.getCoalescedEvents as () => unknown).call(ev), coalescedEvents))
        ) {
          Object.defineProperty(ev, 'getCoalescedEvents', {
            value: () => coalescedEvents,
            configurable: true,
          });
        }
        if (
          includeSubEvents &&
          (typeof rec.getPredictedEvents !== 'function' ||
            !holds((rec.getPredictedEvents as () => unknown).call(ev), predictedEvents))
        ) {
          Object.defineProperty(ev, 'getPredictedEvents', {
            value: () => predictedEvents,
            configurable: true,
          });
        }
        return ev;
      };

      const sleep = (ms: number): Promise<void> =>
        new Promise((resolve) => {
          setTimeout(resolve, ms);
        });

      const first = payload.samples[0];
      if (!first) {
        return;
      }
      targetEl.dispatchEvent(makeEvent('pointerover', first, 0, 0, false));
      targetEl.dispatchEvent(makeEvent('pointerenter', first, 0, 0, false));
      targetEl.dispatchEvent(makeEvent('pointerdown', first, 1, first.pressure, false));

      for (let i = 1; i < payload.samples.length; i++) {
        const sample = payload.samples[i];
        if (!sample) continue;
        if (sample.delayMs > 0) {
          await sleep(sample.delayMs);
        }
        const previousOffsetMs = payload.samples[i - 1]?.offsetMs ?? sample.offsetMs;
        targetEl.dispatchEvent(
          makeEvent('pointermove', sample, 1, sample.pressure, true, previousOffsetMs),
        );
      }

      const last = payload.samples[payload.samples.length - 1] ?? first;
      targetEl.dispatchEvent(makeEvent(payload.terminal, last, 0, 0, false));
    },
    {
      samples: normalized,
      pointerId,
      terminal: options.terminal === 'cancel' ? 'pointercancel' : 'pointerup',
    },
  );
}
