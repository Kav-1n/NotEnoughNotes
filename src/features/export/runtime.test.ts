/**
 * The export runtime (B7 items 9 to 11): compose's late dependencies, bound by `installExportBoot` and read by the lazy
 * export chunks. The open request and the host registration live in `host.ts` (`host.test.ts`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  exportDeps,
  resetExportRuntimeForTests,
  setExportDeps,
  type ExportRuntimeDeps,
} from './runtime';

function fakeDeps(): ExportRuntimeDeps {
  return {
    createWorker: () => {
      throw new Error('no worker in this test');
    },
    services: () => {
      throw new ReferenceError('services before compose step 7');
    },
    loadEditorInstalls: () => Promise.resolve(() => undefined),
  };
}

afterEach(() => {
  resetExportRuntimeForTests();
});

describe('export runtime deps', () => {
  it('binds the late deps and releases only its own binding', () => {
    expect(exportDeps()).toBeNull();
    const first = fakeDeps();
    const releaseFirst = setExportDeps(first);
    expect(exportDeps()).toBe(first);

    const second = fakeDeps();
    const releaseSecond = setExportDeps(second);
    releaseFirst();
    expect(exportDeps()).toBe(second);
    releaseSecond();
    releaseSecond();
    expect(exportDeps()).toBeNull();
  });

  it('forgets the deps on reset', () => {
    setExportDeps(fakeDeps());
    resetExportRuntimeForTests();
    expect(exportDeps()).toBeNull();
  });
});
