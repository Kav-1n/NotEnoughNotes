/**
 * The lazy dash chunk (C6 split; ruling 7's editor cap): `loadDashKit` shares one import, never rejects, resolves
 * `null` when the import fails and starts a new import on the next call; `dashKit()` stays `null` until a load
 * resolves with the kit, which is the dash module itself.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as DashKitModule from './dashKit';

/** A fresh copy of the loader (no import started, no kit), as a newly opened app has. */
async function freshLoader(): Promise<typeof DashKitModule> {
  vi.resetModules();
  return import('./dashKit');
}

afterEach(() => {
  vi.doUnmock('./dash');
});

describe('loadDashKit and dashKit: the lazy dash chunk (C6 split)', () => {
  it('calls share one import and resolve to the dash module, which dashKit() then returns', async () => {
    const { dashKit, loadDashKit } = await freshLoader();
    expect(dashKit()).toBeNull();
    const first = loadDashKit();
    expect(loadDashKit()).toBe(first);
    expect(dashKit()).toBeNull();
    const kit = await first;
    const dash = await import('./dash');
    expect(kit).not.toBeNull();
    expect(kit?.styledOutline).toBe(dash.styledOutline);
    expect(kit?.dashOutline).toBe(dash.dashOutline);
    expect(kit?.createDashStream).toBe(dash.createDashStream);
    expect(dashKit()).toBe(kit);
    expect(await loadDashKit()).toBe(kit);
  });

  it('a failed import resolves null without throwing, keeps dashKit() null, and the next call loads the kit', async () => {
    const { dashKit, loadDashKit } = await freshLoader();
    vi.doMock('./dash', () => {
      throw new Error('offline');
    });
    const failed = loadDashKit();
    expect(loadDashKit()).toBe(failed);
    await expect(failed).resolves.toBeNull();
    expect(dashKit()).toBeNull();
    // Still offline: each call after a failure is a new attempt, never the old settled one.
    const again = loadDashKit();
    expect(again).not.toBe(failed);
    await expect(again).resolves.toBeNull();
    expect(dashKit()).toBeNull();

    vi.doUnmock('./dash');
    const kit = await loadDashKit();
    expect(kit).not.toBeNull();
    expect(kit?.styledOutline).toBe((await import('./dash')).styledOutline);
    expect(dashKit()).toBe(kit);
  });
});
