// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { setPenActive } from '@/ui/a11y/palmGuard';
import { registerOverlay } from '@/ui/overlays';
import { bindImages, createImagesState } from '../state';
import type { CropSessionState } from '../types';
import { CropOverlay } from './CropOverlay';

const SESSION: CropSessionState = {
  pageId: 'p1',
  itemId: 'i1',
  blob: 'sha',
  fullFrame: { x: 100, y: 100, w: 400, h: 300, rot: 0 },
  draft: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  initial: null,
  minFraction: { w: 0.05, h: 0.05 },
  dragging: false,
  handle: null,
};

function makeMockEngine() {
  const listeners = new Map<string, Set<() => void>>();
  let selectionSnap = { empty: true };
  const pageSnap = { pageId: 'p1', index: 0, total: 1 };
  const engine = {
    subscribe(topic: string, cb: () => void) {
      let set = listeners.get(topic);
      if (!set) {
        set = new Set();
        listeners.set(topic, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    getSnapshot(topic: string) {
      if (topic === 'selection') return selectionSnap;
      if (topic === 'page') return pageSnap;
      return {};
    },
  } as unknown as Engine;
  return {
    engine,
    emitSelection: (empty: boolean): void => {
      selectionSnap = { empty };
      listeners.get('selection')?.forEach((cb) => {
        cb();
      });
    },
  };
}

function setup(session: CropSessionState | null = SESSION) {
  const state = createImagesState(() => undefined);
  const calls = {
    beginDrag: vi.fn(),
    dragTo: vi.fn(),
    endDrag: vi.fn(),
    rollbackDrag: vi.fn(),
    nudge: vi.fn(() => true),
    step: vi.fn(),
    reset: vi.fn(),
    cancel: vi.fn(),
    commit: vi.fn(),
  };
  const controller = {
    state,
    toClient: (_p: string, at: { x: number; y: number }) => ({ x: at.x, y: at.y }),
    zoom: () => 1,
    subscribeCamera: () => () => undefined,
    bitmap: () => null,
    announce: vi.fn(),
    listImages: () => null,
    ...calls,
  };
  const { engine, emitSelection } = makeMockEngine();
  bindImages(engine, state, controller);
  if (session !== null) state.set({ cropping: session });
  const view = render(<CropOverlay engine={engine} />);
  return { state, calls, view, engine, emitSelection };
}

function pointer(
  target: Element,
  type: string,
  init: { pointerType?: string; width?: number; height?: number; x?: number; y?: number } = {},
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
  });
  Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'mouse' });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'width', { value: init.width ?? 1 });
  Object.defineProperty(event, 'height', { value: init.height ?? 1 });
  fireEvent(target, event);
}

beforeEach(() => {
  Object.assign(Element.prototype, {
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  setPenActive(false);
  vi.restoreAllMocks();
});

describe('CropOverlay', () => {
  it('renders nothing outside crop mode', () => {
    const { view } = setup(null);
    expect(view.container.firstChild).toBeNull();
  });

  it('renders the handles, one toolbar and a bar that Done / Cancel / Reset / steppers drive', () => {
    const { calls } = setup();
    expect(screen.getAllByRole('toolbar')).toHaveLength(1);
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      expect(screen.getByTestId(`image-crop-handle-${h}`)).toBeTruthy();
    }
    fireEvent.click(screen.getByTestId('image-crop-shrink'));
    fireEvent.click(screen.getByTestId('image-crop-expand'));
    expect(calls.step.mock.calls).toEqual([[-1], [1]]);
    fireEvent.click(screen.getByTestId('image-crop-reset'));
    fireEvent.click(screen.getByTestId('image-crop-cancel'));
    fireEvent.click(screen.getByTestId('image-crop-done'));
    expect(calls.reset).toHaveBeenCalledOnce();
    expect(calls.cancel).toHaveBeenCalledOnce();
    expect(calls.commit).toHaveBeenCalledOnce();
  });

  it('KI :266: crop stepper buttons render Lucide minus and plus glyphs with Shrink/Expand crop labels', () => {
    setup();
    const shrinkBtn = screen.getByRole('button', { name: 'Shrink crop' });
    const expandBtn = screen.getByRole('button', { name: 'Expand crop' });
    const shrinkSvg = shrinkBtn.querySelector('svg');
    const expandSvg = expandBtn.querySelector('svg');
    expect(shrinkSvg?.classList.contains('lucide-minus')).toBe(true);
    expect(expandSvg?.classList.contains('lucide-plus')).toBe(true);
    expect(shrinkSvg?.querySelector('circle')).toBeNull();
    expect(expandSvg?.querySelector('circle')).toBeNull();
  });

  it('Escape cancels and Enter commits; both are ignored when an overlay is open or the key was handled', () => {
    const { calls } = setup();
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(calls.commit).toHaveBeenCalledOnce();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(calls.cancel).toHaveBeenCalledOnce();

    const stop = registerOverlay({ id: 'menu', onClose: () => undefined, returnFocusTo: null });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(calls.cancel).toHaveBeenCalledOnce();
    expect(calls.commit).toHaveBeenCalledOnce();
    stop();

    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(calls.cancel).toHaveBeenCalledOnce();
  });

  it('Enter on a focused button keeps the button action; Enter on a handle commits', () => {
    const { calls } = setup();
    const done = screen.getByTestId('image-crop-reset');
    fireEvent.keyDown(done, { key: 'Enter' });
    expect(calls.commit).not.toHaveBeenCalled();
    const handle = screen.getByTestId('image-crop-handle-se');
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(calls.commit).toHaveBeenCalled();
  });

  it('handle arrows nudge through the controller (Shift is the large step)', () => {
    const { calls } = setup();
    const handle = screen.getByTestId('image-crop-handle-e');
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    expect(calls.nudge).toHaveBeenCalledWith('e', 'ArrowLeft', true);
    calls.nudge.mockReturnValueOnce(false);
    const ev = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    handle.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('roving arrows move focus between bar buttons with Home / End and wrap', () => {
    setup();
    const buttons = Array.from(screen.getByRole('toolbar').querySelectorAll('button'));
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (first === undefined || last === undefined) throw new Error('no buttons');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(buttons[1]);
    fireEvent.keyDown(buttons[1] ?? first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'End' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Home' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'x' });
    expect(document.activeElement).toBe(first);
  });

  it('a mouse drag runs begin / drag / end; pointercancel rolls back to the start crop', () => {
    const { calls } = setup();
    const handle = screen.getByTestId('image-crop-handle-se');
    pointer(handle, 'pointerdown', { x: 10, y: 10 });
    expect(calls.beginDrag).toHaveBeenCalledWith('se');
    pointer(handle, 'pointermove', { x: 50, y: 40 });
    expect(calls.dragTo).toHaveBeenCalledWith('se', SESSION.draft, 40 / 400, 30 / 300);
    pointer(handle, 'pointerup');
    expect(calls.endDrag).toHaveBeenCalledOnce();

    pointer(handle, 'pointerdown', { x: 10, y: 10 });
    pointer(handle, 'pointercancel');
    expect(calls.rollbackDrag).toHaveBeenCalledWith(SESSION.draft);
  });

  it('a touch contact that grows to palm size mid-drag rolls the crop back', () => {
    const { calls } = setup();
    const handle = screen.getByTestId('image-crop-handle-nw');
    pointer(handle, 'pointerdown', { pointerType: 'touch', x: 5, y: 5 });
    expect(calls.beginDrag).toHaveBeenCalled();
    pointer(handle, 'pointermove', { pointerType: 'touch', width: 200, height: 200, x: 9, y: 9 });
    expect(calls.rollbackDrag).toHaveBeenCalledWith(SESSION.draft);
    expect(calls.dragTo).not.toHaveBeenCalled();
  });

  it('palm-size touches, secondary buttons and guarded touches never start a gesture', () => {
    const { calls } = setup();
    const handle = screen.getByTestId('image-crop-handle-n');
    pointer(handle, 'pointerdown', { pointerType: 'touch', width: 200, height: 200 });
    expect(calls.beginDrag).not.toHaveBeenCalled();
    const right = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 2 });
    Object.defineProperty(right, 'pointerType', { value: 'mouse' });
    fireEvent(handle, right);
    expect(calls.beginDrag).not.toHaveBeenCalled();
    setPenActive(true);
    pointer(handle, 'pointerdown', { pointerType: 'touch' });
    expect(calls.beginDrag).not.toHaveBeenCalled();
  });

  it('a Pencil arriving during a touch drag rolls it back', () => {
    const { calls } = setup();
    const handle = screen.getByTestId('image-crop-handle-w');
    pointer(handle, 'pointerdown', { pointerType: 'touch' });
    expect(calls.beginDrag).toHaveBeenCalled();
    act(() => {
      setPenActive(true);
    });
    return vi.waitFor(() => {
      expect(calls.rollbackDrag).toHaveBeenCalledWith(SESSION.draft);
    });
  });

  it('an outside tap commits on a clean pointerup, not on pointerdown, and a moved tap does not', () => {
    const { calls } = setup();
    const backdrop = screen.getByTestId('image-crop-backdrop');
    pointer(backdrop, 'pointerdown', { x: 5, y: 5 });
    expect(calls.commit).not.toHaveBeenCalled();
    pointer(backdrop, 'pointerup', { x: 5, y: 5 });
    expect(calls.commit).toHaveBeenCalledOnce();

    pointer(backdrop, 'pointerdown', { x: 5, y: 5 });
    pointer(backdrop, 'pointermove', { x: 60, y: 60 });
    pointer(backdrop, 'pointerup', { x: 60, y: 60 });
    expect(calls.commit).toHaveBeenCalledOnce();

    pointer(backdrop, 'pointerdown', { x: 5, y: 5 });
    pointer(backdrop, 'pointercancel');
    pointer(backdrop, 'pointerup', { x: 5, y: 5 });
    expect(calls.commit).toHaveBeenCalledOnce();

    pointer(backdrop, 'pointerdown', { pointerType: 'touch', width: 200, height: 200 });
    pointer(backdrop, 'pointerup', { pointerType: 'touch', width: 200, height: 200 });
    expect(calls.commit).toHaveBeenCalledOnce();

    pointer(backdrop, 'pointerdown', { pointerType: 'touch', x: 5, y: 5 });
    pointer(backdrop, 'pointermove', { pointerType: 'touch', width: 200, height: 200, x: 5, y: 5 });
    pointer(backdrop, 'pointerup', { pointerType: 'touch', x: 5, y: 5 });
    expect(calls.commit).toHaveBeenCalledOnce();
  });

  it('shows rule-of-thirds guides only while dragging and zeroes the canvas on unmount', () => {
    const { state, view } = setup();
    expect(view.container.querySelectorAll('span[class*="guide"]')).toHaveLength(0);
    act(() => {
      state.set({ cropping: { ...SESSION, dragging: true, handle: 'se' } });
    });
    expect(view.container.querySelectorAll('span[class*="guide"]')).toHaveLength(4);
    const canvas = view.container.querySelector('canvas');
    expect(canvas?.width).toBeGreaterThan(0);
    view.unmount();
    expect(canvas?.width).toBe(0);
    expect(canvas?.height).toBe(0);
  });

  it('keeps the bar inside the viewport for a rotated frame and flips it above a low image', () => {
    setup({ ...SESSION, fullFrame: { x: 100, y: 500, w: 400, h: 300, rot: 0.5 } });
    const bar = screen.getByTestId('image-crop-bar');
    expect(Number.parseFloat(bar.style.top)).toBeLessThanOrEqual(window.innerHeight);
  });

  it('stays hidden when the page point has no client position', () => {
    const state = createImagesState(() => undefined);
    const { engine } = makeMockEngine();
    bindImages(engine, state, {
      state,
      toClient: () => null,
      zoom: () => 1,
      subscribeCamera: () => () => undefined,
      bitmap: () => null,
    });
    state.set({ cropping: SESSION });
    const view = render(<CropOverlay engine={engine} />);
    expect(view.container.querySelector('[role="toolbar"]')).toBeNull();
  });

  it('exits crop mode when the selection becomes non-empty', () => {
    const { calls, emitSelection } = setup();
    act(() => {
      emitSelection(false);
    });
    expect(calls.cancel).toHaveBeenCalledOnce();
  });
});
