// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/platform/testing';
import { compose } from './compose';
import { getRegisteredScreen } from './router';

/**
 * Compose region C6 (the C6 split; ruling 7's editor cap): the editor route starts the dash chunk's import when it
 * loads, beside the editor chunk, and never waits for it, so the editor opens while the dash kit is still loading or
 * after its import failed (dashed and dotted strokes then draw solid until a later load). The kit and the editor
 * chunk are stubbed: the test sees only how the route's loader composes them.
 */

const kit = vi.hoisted(() => ({
  calls: 0,
  settle: [] as ((value: null) => void)[],
}));

vi.mock(import('@/ink/dashKit'), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    loadDashKit: () => {
      kit.calls += 1;
      return new Promise<null>((resolve) => {
        kit.settle.push(resolve);
      });
    },
  };
});

const editorStub = vi.hoisted(() => ({ default: () => null }));

vi.mock(import('@/app/editor'), () => editorStub);

afterEach(() => {
  window.history.replaceState(null, '', '/#/');
});

describe('src/app/compose — region C6 starts the dash chunk with the editor route', () => {
  it('starts loadDashKit as the editor route loads and resolves the editor without waiting for the kit', async () => {
    const comp = await compose({ bridge: createFakeBridge() });
    try {
      const editor = getRegisteredScreen('editor');
      expect(editor).toBeDefined();
      const before = kit.calls;
      const loading = editor?.load();
      // Started at once, in the same call as the editor import.
      expect(kit.calls).toBe(before + 1);
      // The kit has not settled, and the editor chunk resolves anyway.
      await expect(loading).resolves.toMatchObject({ default: editorStub.default });
      // A failed import resolves null (it never rejects): the open editor is unaffected, and the next open retries.
      for (const settle of kit.settle) settle(null);
      await expect(editor?.load()).resolves.toMatchObject({ default: editorStub.default });
      expect(kit.calls).toBe(before + 2);
    } finally {
      comp.dispose();
    }
  });
});
