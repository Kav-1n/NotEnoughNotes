// PEN-STOP: a Pencil (or mouse) contact that starts a tool action stops every camera animation before its first sample
// is mapped, so the page stands still under the stroke. Each case starts its animation inside the page and puts the pen
// down while the page is moving: nothing is waited for by time.
import { openNotebook, strokeCount } from './support/editor.ts';
import { expect, test, type Page } from './support/test.ts';

type Motion = 'glide' | 'jump' | 'spring' | 'drag' | 'zoom';

interface Options {
  readonly motion: Motion;
  readonly pointer?: 'pen' | 'mouse';
}

interface Result {
  /** The `.world` transform before the motion, at the contact's down, and in every frame while it stayed down. */
  readonly before: string;
  readonly atDown: string;
  readonly whileDown: readonly string[];
  /** One flag per point of the stroke: ink shows under it while the contact is still down, and after the commit. */
  readonly wet: readonly boolean[];
  readonly committed: readonly boolean[];
  /** The transform once the page has rested after the lift. */
  readonly rest: string;
}

interface El {
  readonly style: { transform: string };
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  dispatchEvent(event: object): boolean;
}

interface Win {
  document: { querySelector(selector: string): El };
  PointerEvent: new (type: string, init: Record<string, unknown>) => object;
  WheelEvent: new (type: string, init: Record<string, unknown>) => object;
  performance: { now(): number };
  requestAnimationFrame(cb: () => void): void;
  __nen: {
    editor: { probe(x: number, y: number): { top: { layer: string } | null } };
    services: { services: { actions: { invoke(id: string, context: object): unknown } } };
  };
}

function inPage(page: Page, options: Options): Promise<Result> {
  return page.evaluate(async ({ motion, pointer = 'pen' }) => {
    const g = globalThis as unknown as Win;
    const view = g.document.querySelector('.viewport');
    const world = g.document.querySelector('.world');
    const box = view.getBoundingClientRect();
    const frame = () =>
      new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
    const frames = async (n: number) => {
      for (let i = 0; i < n; i++) await frame();
    };
    /** Waits until the page has not moved for 20 frames. */
    const rest = async () => {
      let last = world.style.transform;
      for (let still = 0; still < 20;) {
        await frame();
        still = world.style.transform === last ? still + 1 : 0;
        last = world.style.transform;
      }
    };
    const emit = (
      type: string,
      id: number,
      pointerType: string,
      x: number,
      y: number,
      at = g.performance.now(),
    ) => {
      const down = type !== 'pointerup';
      const event = new g.PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: id,
        pointerType,
        isPrimary: id !== 102,
        clientX: box.left + x,
        clientY: box.top + y,
        width: pointerType === 'touch' ? 22 : 1,
        height: pointerType === 'touch' ? 22 : 1,
        pressure: down ? 0.5 : 0,
        button: type === 'pointermove' ? -1 : 0,
        buttons: down ? 1 : 0,
      });
      Object.defineProperty(event, 'timeStamp', { value: at });
      view.dispatchEvent(event);
    };
    /** The page's vertical translation (CSS px) in a `.world` transform. */
    const top = (transform: string) =>
      Number(/translate\([-.\d]+px(?:, ([-.\d]+)px)?\)/.exec(transform)?.[1] ?? 0);
    const mid = box.width / 2;
    /** Two fingers move by `dy` px in six steps of 8 ms; `lift` ends them (a fling). */
    const fingers = (dy: number, lift: boolean) => {
      const base = g.performance.now() - 60;
      const xs = [mid - 60, mid + 60];
      const from = dy < 0 ? 600 : 200;
      xs.forEach((x, i) => {
        emit('pointerdown', 101 + i, 'touch', x, from, base);
      });
      for (let step = 1; step <= 6; step++)
        xs.forEach((x, i) => {
          emit('pointermove', 101 + i, 'touch', x, from + (dy * step) / 6, base + step * 8 + i);
        });
      if (lift)
        xs.forEach((x, i) => {
          emit('pointerup', 101 + i, 'touch', x, from + dy, base + 50 + i);
        });
    };

    if (motion === 'spring' || motion === 'drag') {
      for (let i = 0; i < 8; i++)
        view.dispatchEvent(
          new g.WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 1200,
            clientX: box.left + mid,
            clientY: box.top + 300,
          }),
        );
    }
    await rest();
    const before = world.style.transform;

    if (motion === 'glide') fingers(-240, true);
    if (motion === 'jump')
      g.__nen.services.services.actions.invoke('page.next', { screen: 'editor', source: 'menu' });
    if (motion === 'spring') fingers(-300, true);
    if (motion === 'drag') fingers(-300, false);
    if (motion === 'zoom') {
      // A pinch in progress, then the Pencil hovers: the palm rule eases the camera back to where the pinch began.
      const at = g.performance.now();
      emit('pointerdown', 101, 'touch', mid - 80, 400, at);
      emit('pointerdown', 102, 'touch', mid + 80, 400, at);
      await frames(8);
      for (let step = 1; step <= 4; step++) {
        emit('pointermove', 101, 'touch', mid - 80 - step * 30, 400);
        emit('pointermove', 102, 'touch', mid + 80 + step * 30, 400);
      }
      await frames(1);
      emit('pointermove', 7, 'pen', mid, 100);
    }
    // Until the motion shows: the palm rule holds a touch for a moment before the page follows it.
    for (let i = 0; i < 60 && world.style.transform === before; i++) await frame();
    // Past `penArrivalMs`: a younger finger pan would be undone by the palm rule when the Pencil lands.
    if (motion === 'drag') {
      const from = g.performance.now();
      while (g.performance.now() - from < 900) await frame();
    }

    const points = [0, 1, 2, 3, 4].map((i) => ({ x: mid - 120 + i * 60, y: 220 }));
    const at = (i: number) => points[i] ?? { x: mid, y: 220 };
    emit('pointerdown', 7, pointer, at(0).x, at(0).y);
    const atDown = world.style.transform;
    const whileDown: string[] = [];
    for (let i = 1; i < points.length; i++) {
      await frames(2);
      whileDown.push(world.style.transform);
      emit('pointermove', 7, pointer, at(i).x, at(i).y);
    }
    // The fingers lift under the pen; the page waits for the pen.
    if (motion === 'drag' || motion === 'zoom') {
      emit('pointerup', 101, 'touch', mid - 60, 300);
      emit('pointerup', 102, 'touch', mid + 60, 300);
    }
    // Longer than a spring back (300 ms).
    for (let i = 0; i < 30; i++) {
      await frame();
      whileDown.push(world.style.transform);
    }
    /** A pen line is a few pixels thick: look up to 3 px either side of the pen's path. */
    const shows = () => {
      // Where the stroke is now: a spring back after the lift carries it with the page.
      const moved = top(world.style.transform) - top(whileDown[0] ?? atDown);
      return points.map((p) =>
        [-3, -2, -1, 0, 1, 2, 3].some((dy) => {
          const y = box.top + p.y + moved + dy;
          const layer = g.__nen.editor.probe(box.left + p.x, y).top?.layer;
          return layer === 'ink' || layer === 'wet';
        }),
      );
    };
    const wet = shows();
    const last = at(points.length - 1);
    emit('pointerup', 7, pointer, last.x, last.y);
    await rest();
    return {
      before,
      atDown,
      whileDown,
      wet,
      committed: shows(),
      rest: world.style.transform,
    };
  }, options);
}

const ALL = [true, true, true, true, true];

function still(result: Result): void {
  expect(new Set(result.whileDown)).toEqual(new Set([result.atDown]));
  expect(result.wet).toEqual(ALL);
}

test('[PEN-STOP] a pen down during a glide stops it', async ({ page }) => {
  await openNotebook(page, 6);
  const result = await inPage(page, { motion: 'glide' });
  expect(result.atDown).not.toBe(result.before);
  still(result);
  expect(result.committed).toEqual(ALL);
  expect(result.rest).toBe(result.atDown);
  expect(await strokeCount(page)).toBeGreaterThan(0);
});

test('[PEN-STOP] a pen down during an animated page jump stops it', async ({ page }) => {
  await openNotebook(page, 6);
  const result = await inPage(page, { motion: 'jump' });
  expect(result.atDown).not.toBe(result.before);
  still(result);
  expect(result.committed).toEqual(ALL);
  expect(result.rest).toBe(result.atDown);
});

test('[PEN-STOP] a mouse down during a glide stops it', async ({ page }) => {
  await openNotebook(page, 6);
  const result = await inPage(page, { motion: 'glide', pointer: 'mouse' });
  still(result);
  expect(result.rest).toBe(result.atDown);
});

for (const [motion, name] of [
  ['spring', 'during the spring back at the end of the note'],
  ['drag', 'while two fingers drag past the end of the note'],
] as const) {
  test(`[PEN-STOP] a pen down ${name} holds the page until the pen is up`, async ({ page }) => {
    await openNotebook(page, 1);
    const result = await inPage(page, { motion });
    // Still past the end while the pen is down, then back to the end of the note.
    expect(result.atDown).not.toBe(result.before);
    still(result);
    expect(result.committed).toEqual(ALL);
    expect(result.rest).toBe(result.before);
  });
}

// The one animated zoom is the palm rule's ease back to the view before a touch pinch. The shield already finishes it
// at the pen-down (the next frame draws it), before the first sample is mapped; this guards that.
test('[PEN-STOP] a pen down during the zoom easing back after a hover starts on the finished view', async ({
  page,
}) => {
  await openNotebook(page, 3);
  const result = await inPage(page, { motion: 'zoom' });
  expect(new Set(result.whileDown)).toEqual(new Set([result.before]));
  expect(result.wet).toEqual(ALL);
  expect(result.committed).toEqual(ALL);
  expect(result.rest).toBe(result.before);
});

// Each input gets its own fling: one glide lasts under 3 s, too short for all three on a slow machine.
for (const input of ['a pen hover', 'a palm', 'a finger tap'] as const) {
  test(`[PEN-STOP] ${input} leaves a glide going`, async ({ page }) => {
    await openNotebook(page, 6);
    const moved = await page.evaluate(async (kind) => {
      const g = globalThis as unknown as Win;
      const view = g.document.querySelector('.viewport');
      const world = g.document.querySelector('.world');
      const box = view.getBoundingClientRect();
      /** After every callback of the next frame has run. */
      const drawn = () =>
        new Promise<void>((done) => {
          g.requestAnimationFrame(() => {
            setTimeout(done, 0);
          });
        });
      const top = () => Number(/, ([-.\d]+)px\)/.exec(world.style.transform)?.[1] ?? 0);
      const emit = (
        type: string,
        id: number,
        pointerType: string,
        x: number,
        y: number,
        size: number,
        at = g.performance.now(),
      ) => {
        const event = new g.PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: id,
          pointerType,
          clientX: box.left + x,
          clientY: box.top + y,
          width: size,
          height: size,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' || id === 7 ? 0 : 1,
        });
        Object.defineProperty(event, 'timeStamp', { value: at });
        view.dispatchEvent(event);
      };
      const mid = box.width / 2;
      const base = g.performance.now() - 60;
      for (const [i, x] of [mid - 60, mid + 60].entries())
        emit('pointerdown', 101 + i, 'touch', x, 600, 22, base);
      for (let step = 1; step <= 6; step++)
        for (const [i, x] of [mid - 60, mid + 60].entries())
          emit('pointermove', 101 + i, 'touch', x, 600 - step * 40, 22, base + step * 8 + i);
      for (const [i, x] of [mid - 60, mid + 60].entries())
        emit('pointerup', 101 + i, 'touch', x, 360, 22, base + 50 + i);
      // Draws the drag and the glide's start, so that any later movement is the glide going on.
      await drawn();
      if (kind === 'a finger tap') {
        emit('pointerdown', 201, 'touch', mid, 700, 22);
        emit('pointerup', 201, 'touch', mid, 700, 22);
      } else if (kind === 'a palm') {
        emit('pointerdown', 202, 'touch', mid + 200, 700, 150);
      } else {
        emit('pointermove', 7, 'pen', mid, 300, 1);
      }
      const from = top();
      await drawn();
      // Onward, the way the fingers went: a page put back would move the other way.
      return top() < from;
    }, input);
    expect(moved).toBe(true);
  });
}
