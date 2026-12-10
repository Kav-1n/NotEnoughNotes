// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CANVAS_CONTROL_ATTRIBUTE,
  CONTROL_CLICK_WINDOW_MS,
  CONTROL_HOLD_MAX_MS,
  canvasControlAt,
  canvasControlOf,
  createCanvasControls,
  type CanvasControls,
} from './canvasControls';

let viewport: HTMLElement;
let add: HTMLButtonElement;
let other: HTMLButtonElement;
let plain: HTMLButtonElement;
let now = 0;
let controls: CanvasControls;
let clicks: { add: number; other: number; plain: number };

function control(label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute(CANVAS_CONTROL_ATTRIBUTE, '');
  const span = document.createElement('span');
  span.textContent = label;
  button.append(span);
  return button;
}

/** A platform-style click (what a browser dispatches after a tap), not `HTMLElement.click()`. */
function platformClick(target: Element): MouseEvent {
  const e = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
  target.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  now = 1000;
  viewport = document.createElement('div');
  viewport.className = 'viewport';
  const world = document.createElement('div');
  add = control('Add new page');
  other = control('Choose template…');
  plain = document.createElement('button');
  world.append(add, other, plain);
  viewport.append(world);
  document.body.append(viewport);
  clicks = { add: 0, other: 0, plain: 0 };
  add.addEventListener('click', () => {
    clicks.add += 1;
  });
  other.addEventListener('click', () => {
    clicks.other += 1;
  });
  plain.addEventListener('click', () => {
    clicks.plain += 1;
  });
  controls = createCanvasControls(viewport, () => now);
  viewport.addEventListener(
    'click',
    (e) => {
      controls.filterClick(e);
    },
    { capture: true },
  );
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('canvas controls: lookup (HF7)', () => {
  it('finds the marked ancestor inside the viewport and nothing else', () => {
    expect(CANVAS_CONTROL_ATTRIBUTE).toBe('data-nen-canvas-control');
    const span = add.querySelector('span');
    expect(canvasControlOf(viewport, span)).toBe(add);
    expect(canvasControlOf(viewport, add)).toBe(add);
    expect(canvasControlOf(viewport, plain)).toBeNull();
    expect(canvasControlOf(viewport, viewport)).toBeNull();
    expect(canvasControlOf(viewport, null)).toBeNull();
    expect(canvasControlOf(viewport, window)).toBeNull();
    const outside = control('Outside');
    document.body.append(outside);
    expect(canvasControlOf(viewport, outside)).toBeNull();
    // A marked viewport is never its own control.
    viewport.setAttribute(CANVAS_CONTROL_ATTRIBUTE, '');
    expect(canvasControlOf(viewport, plain)).toBeNull();
  });

  it('looks up the control under a client point, and nothing without elementFromPoint', () => {
    const doc: { elementFromPoint?: unknown } = document;
    const own = Object.getOwnPropertyDescriptor(doc, 'elementFromPoint');
    try {
      Object.defineProperty(doc, 'elementFromPoint', {
        configurable: true,
        value: undefined,
      });
      expect(canvasControlAt(viewport, 10, 10)).toBeNull();
      const at = vi.fn((x: number) => (x < 50 ? add.querySelector('span') : plain));
      Object.defineProperty(doc, 'elementFromPoint', { configurable: true, value: at });
      expect(canvasControlAt(viewport, 10, 10)).toBe(add);
      expect(canvasControlAt(viewport, 90, 10)).toBeNull();
      expect(at).toHaveBeenCalledWith(10, 10);
    } finally {
      if (own !== undefined) Object.defineProperty(doc, 'elementFromPoint', own);
      else delete doc.elementFromPoint;
    }
  });
});

describe('canvas controls: one click per press (HF7)', () => {
  it('passes a click with no contact before it (keyboard, VoiceOver, script)', () => {
    expect(platformClick(add).defaultPrevented).toBe(false);
    add.click();
    expect(clicks.add).toBe(2);
  });

  it('drops the platform click during a touch contact and for the window after it ends', () => {
    controls.contactDown(7, add);
    now += 2000; // a long hold still owns its click
    expect(platformClick(add).defaultPrevented).toBe(true);
    controls.contactEnd(7);
    now += CONTROL_CLICK_WINDOW_MS - 1;
    platformClick(add.querySelector('span') ?? add);
    expect(clicks.add).toBe(0);
    now += 1;
    platformClick(add);
    expect(clicks.add).toBe(1);
  });

  it('a contact whose lift never arrives stops owning clicks after the hold limit', () => {
    controls.contactDown(4, add);
    now += CONTROL_HOLD_MAX_MS - 1;
    platformClick(add);
    expect(clicks.add).toBe(0);
    now += 1;
    platformClick(add);
    expect(clicks.add).toBe(1);
  });

  it("lets the engine's press through once and drops the platform click that follows it", () => {
    controls.contactDown(3, add);
    controls.contactEnd(3);
    controls.press(add);
    expect(clicks.add).toBe(1);
    now += 300;
    platformClick(add);
    expect(clicks.add).toBe(1);
    now += CONTROL_CLICK_WINDOW_MS;
    platformClick(add);
    expect(clicks.add).toBe(2);
  });

  it('a press with no contact (pen tap seen only by the engine) still drops a late platform click', () => {
    controls.press(add);
    platformClick(add);
    expect(clicks.add).toBe(1);
  });

  it('never presses a detached control', () => {
    add.remove();
    controls.press(add);
    expect(clicks.add).toBe(0);
  });

  it('a contact on one control leaves the other control, plain buttons and mouse clicks alone', () => {
    controls.contactDown(1, add);
    controls.contactEnd(1);
    platformClick(other);
    platformClick(plain);
    expect(clicks).toEqual({ add: 0, other: 1, plain: 1 });
  });

  it('a reused pointer id settles its earlier control; endAll settles every live contact', () => {
    controls.contactDown(1, add);
    controls.contactDown(1, other);
    now += CONTROL_CLICK_WINDOW_MS - 1;
    platformClick(add);
    platformClick(other);
    expect(clicks).toEqual({ add: 0, other: 0, plain: 0 });
    controls.contactEnd(99); // not on a control: no-op
    controls.endAll();
    now += CONTROL_CLICK_WINDOW_MS - 1;
    platformClick(other);
    expect(clicks.other).toBe(0);
    now += 1;
    platformClick(other);
    platformClick(add);
    expect(clicks).toEqual({ add: 1, other: 1, plain: 0 });
  });
});
