import { describe, expect, it } from 'vitest';
import { INPUT_CONFIG, PALM_CONFIG_NAMES } from '@/engine/input/config';
import { createTestServices } from '@/test/services';
import { DEVICE_KEY_SPECS } from '../services';
import { createEngineDeviceSettings } from './deviceSettingsAdapter';

describe('editor device settings', () => {
  it('shares the palm defaults and clamps with the input router', async () => {
    const { services, dispose } = await createTestServices();
    try {
      const adapter = createEngineDeviceSettings(services.device);
      for (const name of PALM_CONFIG_NAMES) {
        const key = `palm.${name}` as const;
        const config = INPUT_CONFIG[name];
        expect(DEVICE_KEY_SPECS[key]).toMatchObject({
          min: config.min,
          max: config.max,
          defaultValue: config.value,
        });
        expect(adapter.palm[name]).toBe(config.value);
        await services.device.set(key, config.max + 500);
        expect(adapter.palm[name]).toBe(config.max);
      }
    } finally {
      await dispose();
    }
  });

  it('notifies the engine when the lasso filters change (B3s-fix ruling 11)', async () => {
    const { services, dispose } = await createTestServices();
    try {
      const adapter = createEngineDeviceSettings(services.device);
      let calls = 0;
      const off = adapter.subscribe(() => {
        calls += 1;
      });
      const next = { handwriting: true, typedText: false, images: true };
      await services.device.set('selection.lassoFilters', next);
      expect(calls).toBeGreaterThan(0);
      expect(adapter.lassoFilters).toEqual(next);
      off();
      const after = calls;
      await services.device.set('selection.lassoFilters', { ...next, images: false });
      expect(calls).toBe(after);
    } finally {
      await dispose();
    }
  });

  it('retains the 200 most recently opened valid camera states', () => {
    const views = Object.fromEntries(
      Array.from({ length: 205 }, (_, i) => [
        `note-${String(i)}`,
        { pageId: 'page-1', openedAt: i, zoom: 1, topPt: 0 },
      ]),
    );
    const parsed = DEVICE_KEY_SPECS['editor.lastView'].parse({
      ...views,
      malformed: { pageId: '', zoom: Infinity },
    });
    expect(Object.keys(parsed)).toHaveLength(200);
    expect(parsed['note-4']).toBeUndefined();
    expect(parsed['note-5']).toMatchObject({ pageId: 'page-1', fitWidth: false });
    expect(parsed['note-204']).toMatchObject({ openedAt: 204 });
    expect(parsed.malformed).toBeUndefined();
  });

  it('exposes smartGuides (default true) and notifies subscribers on change (C4)', async () => {
    const { services, dispose } = await createTestServices();
    try {
      const adapter = createEngineDeviceSettings(services.device);
      expect(adapter.smartGuides).toBe(true);
      let calls = 0;
      const off = adapter.subscribe(() => {
        calls += 1;
      });
      await services.device.set('selection.smartGuides', false);
      expect(adapter.smartGuides).toBe(false);
      expect(calls).toBeGreaterThan(0);
      off();
    } finally {
      await dispose();
    }
  });
});
