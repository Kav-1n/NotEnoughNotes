import { describe, expect, it, vi } from 'vitest';
import { createBeforeLeave } from './leave';

describe('createBeforeLeave', () => {
  it('rewrites the current editor.lastView so the latest camera is committed before leaving', async () => {
    const view = { 'nb-1': { pageId: 'pg-2', zoom: 1.5, topPt: 120 } };
    const device = {
      get: vi.fn(() => view),
      set: vi.fn(() => Promise.resolve()),
    };
    await createBeforeLeave(device as never)();
    expect(device.get).toHaveBeenCalledWith('editor.lastView');
    expect(device.set).toHaveBeenCalledWith('editor.lastView', view);
  });

  it('never throws: a failed write still lets sign-in leave for Google', async () => {
    const device = {
      get: vi.fn(() => ({})),
      set: vi.fn(() => Promise.reject(new Error('QuotaExceededError'))),
    };
    await expect(createBeforeLeave(device as never)()).resolves.toBeUndefined();
  });
});
