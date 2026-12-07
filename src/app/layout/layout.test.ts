import { describe, expect, it } from 'vitest';
import {
  sidebarModeFor,
  startVisualViewportSync,
  widthClassFor,
  type ViewportWindowLike,
} from './index';

describe('src/app/layout — widthClassFor', () => {
  it('maps every ADR-0006 §6 boundary accurately (including < 320 as compact)', () => {
    expect(widthClassFor(280)).toBe('compact');
    expect(widthClassFor(319)).toBe('compact');
    expect(widthClassFor(320)).toBe('compact');
    expect(widthClassFor(506)).toBe('compact');
    expect(widthClassFor(507)).toBe('medium');
    expect(widthClassFor(743)).toBe('medium');
    expect(widthClassFor(744)).toBe('regular');
    expect(widthClassFor(1023)).toBe('regular');
    expect(widthClassFor(1024)).toBe('expanded');
    expect(widthClassFor(1365)).toBe('expanded');
    expect(widthClassFor(1366)).toBe('wide');
    expect(widthClassFor(1920)).toBe('wide');
  });

  it('collapses sidebar to overlay below expanded and whenever largeText (>= 150%) is true', () => {
    expect(sidebarModeFor('compact', false)).toBe('overlay');
    expect(sidebarModeFor('medium', false)).toBe('overlay');
    expect(sidebarModeFor('regular', false)).toBe('overlay');
    expect(sidebarModeFor('expanded', false)).toBe('pinned');
    expect(sidebarModeFor('wide', false)).toBe('pinned');
    expect(sidebarModeFor('expanded', true)).toBe('overlay');
    expect(sidebarModeFor('wide', true)).toBe('overlay');
  });
});

describe('src/app/layout — startVisualViewportSync', () => {
  it('throttles visualViewport resize/scroll to one write per rAF and cleans up on dispose', () => {
    const props = new Map<string, string>();
    const vvListeners = new Map<string, Set<() => void>>();
    const winListeners = new Map<string, Set<() => void>>();
    let rafQueue: (() => void)[] = [];
    let vvHeight = 820;
    let vvOffsetTop = 0;

    const win: ViewportWindowLike = {
      innerHeight: 820,
      visualViewport: {
        get height() {
          return vvHeight;
        },
        get offsetTop() {
          return vvOffsetTop;
        },
        addEventListener(type, fn) {
          let set = vvListeners.get(type);
          if (!set) {
            set = new Set();
            vvListeners.set(type, set);
          }
          set.add(fn);
        },
        removeEventListener(type, fn) {
          vvListeners.get(type)?.delete(fn);
        },
      },
      document: {
        documentElement: {
          style: {
            setProperty(name, value) {
              props.set(name, value);
            },
            removeProperty(name) {
              props.delete(name);
            },
          },
        },
      },
      addEventListener(type, fn) {
        let set = winListeners.get(type);
        if (!set) {
          set = new Set();
          winListeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener(type, fn) {
        winListeners.get(type)?.delete(fn);
      },
      requestAnimationFrame(cb) {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelAnimationFrame() {
        rafQueue = [];
      },
    };

    const dispose = startVisualViewportSync(win);
    expect(props.get('--vv-height')).toBe('820px');
    expect(props.get('--vv-offset-top')).toBe('0px');

    // Burst resize + scroll schedules only 1 rAF
    vvHeight = 460;
    vvOffsetTop = 12;
    for (const fn of vvListeners.get('resize') ?? []) fn();
    for (const fn of vvListeners.get('scroll') ?? []) fn();
    expect(rafQueue.length).toBe(1);

    rafQueue[0]?.();
    expect(props.get('--vv-height')).toBe('460px');
    expect(props.get('--vv-offset-top')).toBe('12px');

    dispose();
    expect(vvListeners.get('resize')?.size ?? 0).toBe(0);
    expect(winListeners.get('resize')?.size ?? 0).toBe(0);
  });

  it('falls back to innerHeight and 0 when visualViewport is unavailable', () => {
    const props = new Map<string, string>();
    const win: ViewportWindowLike = {
      innerHeight: 900,
      visualViewport: null,
      document: {
        documentElement: {
          style: {
            setProperty(name, value) {
              props.set(name, value);
            },
            removeProperty(name) {
              props.delete(name);
            },
          },
        },
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => undefined,
    };

    const dispose = startVisualViewportSync(win);
    expect(props.get('--vv-height')).toBe('900px');
    expect(props.get('--vv-offset-top')).toBe('0px');
    dispose();
  });
});
