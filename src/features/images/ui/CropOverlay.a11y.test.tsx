// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { bindImages } from '../state';
import type { ImagesController } from '../extension';
import { CropOverlay } from './CropOverlay';

afterEach(cleanup);

function makeTestHarness() {
  const listeners = new Map<string, Set<() => void>>();
  let selectionSnap = { empty: true };
  let pageSnap = { pageId: 'p1', index: 0, total: 2 };
  const emptySnap = {};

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
      return emptySnap;
    },
  } as unknown as Engine;

  const cancel = vi.fn();
  const stateSnap = {
    cropping: {
      pageId: 'p1',
      itemId: 'img1',
      blob: 'sha',
      fullFrame: { x: 0, y: 0, w: 200, h: 200, rot: 0 },
      draft: { x: 0, y: 0, w: 1, h: 1 },
      initial: null,
      minFraction: { w: 0.1, h: 0.1 },
      dragging: false,
      handle: null,
    },
    revision: 0,
  };

  const state = {
    subscribe: () => () => undefined,
    getSnapshot: () => stateSnap,
  };

  const controller = {
    state,
    subscribeCamera: () => () => undefined,
    zoom: () => 1,
    toClient: (_pageId: string, pt: { x: number; y: number }) => pt,
    viewportRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    bitmap: () => null,
    beginDrag: vi.fn(),
    dragTo: vi.fn(),
    endDrag: vi.fn(),
    rollbackDrag: vi.fn(),
    nudge: vi.fn(),
    step: vi.fn(),
    reset: vi.fn(),
    commit: vi.fn(),
    cancel,
    announce: vi.fn(),
    listImages: () => null,
  } as unknown as ImagesController;

  const unbind = bindImages(engine, state, controller);

  return {
    engine,
    cancel,
    emitSelection(empty: boolean) {
      selectionSnap = { empty };
      listeners.get('selection')?.forEach((cb) => {
        cb();
      });
    },
    emitPage(pageId: string) {
      pageSnap = { ...pageSnap, pageId };
      listeners.get('page')?.forEach((cb) => {
        cb();
      });
    },
    cleanup() {
      unbind();
    },
  };
}

describe('[IMG-2] Q2 CropOverlay exit on selection or page change (KNOWN_ISSUES:261)', () => {
  it('exits crop mode when selection becomes non-empty (e.g. ⌘A)', () => {
    const h = makeTestHarness();
    try {
      render(<CropOverlay engine={h.engine} />);
      expect(h.cancel).not.toHaveBeenCalled();
      h.emitSelection(false);
      expect(h.cancel).toHaveBeenCalledTimes(1);
    } finally {
      h.cleanup();
    }
  });

  it('exits crop mode when the active page changes away from the cropped page', () => {
    const h = makeTestHarness();
    try {
      render(<CropOverlay engine={h.engine} />);
      expect(h.cancel).not.toHaveBeenCalled();
      h.emitPage('p2');
      expect(h.cancel).toHaveBeenCalledTimes(1);
    } finally {
      h.cleanup();
    }
  });
});
