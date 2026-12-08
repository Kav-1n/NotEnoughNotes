import type { BrowserGlobals } from './dom.ts';
import type { Page } from './test.ts';

export type PointerKind = 'pen' | 'touch' | 'mouse';

export interface Pointer {
  /** Coordinates are relative to the top-left of `.viewport`. */
  down(x: number, y: number): Promise<void>;
  move(x: number, y: number): Promise<void>;
  up(): Promise<void>;
  cancel(): Promise<void>;
  /** down, moves, up. */
  path(points: readonly { x: number; y: number }[]): Promise<void>;
}

/** One live pointer on `.viewport` that a test can drive in steps (asserting between them). */
export function pointer(page: Page, kind: PointerKind, pointerId = 61): Pointer {
  let last = { x: 0, y: 0 };
  const send = (type: string, x: number, y: number): Promise<void> =>
    page.evaluate(
      ({ type: t, x: px, y: py, kind: k, id }) => {
        const g = globalThis as unknown as BrowserGlobals;
        const el = g.document.querySelector('.viewport');
        if (!el) throw new Error('no viewport');
        const box = el.getBoundingClientRect();
        const down = t === 'pointerdown' || t === 'pointermove';
        el.dispatchEvent(
          new g.PointerEvent(t, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: id,
            pointerType: k,
            isPrimary: true,
            clientX: box.x + px,
            clientY: box.y + py,
            pressure: down ? 0.5 : 0,
            width: k === 'touch' ? 22 : 1,
            height: k === 'touch' ? 22 : 1,
            button: 0,
            buttons: down ? 1 : 0,
          }),
        );
      },
      { type, x, y, kind, id: pointerId },
    );
  const self: Pointer = {
    async down(x, y) {
      last = { x, y };
      await send('pointerdown', x, y);
    },
    async move(x, y) {
      last = { x, y };
      await send('pointermove', x, y);
    },
    async up() {
      await send('pointerup', last.x, last.y);
    },
    async cancel() {
      await send('pointercancel', last.x, last.y);
    },
    async path(points) {
      const [first, ...rest] = points;
      if (!first) throw new Error('empty path');
      await self.down(first.x, first.y);
      for (const p of rest) await self.move(p.x, p.y);
      await self.up();
    },
  };
  return self;
}

/** The centre of an element relative to `.viewport`. */
export async function centreInViewport(
  page: Page,
  selector: string,
  pick: 'first' | 'last' = 'first',
): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ sel, which }) => {
      const g = globalThis as unknown as BrowserGlobals;
      const vp = g.document.querySelector('.viewport')?.getBoundingClientRect();
      const list = Array.from(g.document.querySelectorAll(sel));
      const el = which === 'first' ? list[0] : list[list.length - 1];
      if (!vp || !el) throw new Error(`missing ${sel}`);
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2 - vp.x, y: r.y + r.height / 2 - vp.y };
    },
    { sel: selector, which: pick },
  );
}
