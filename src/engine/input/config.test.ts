import { describe, expect, it } from 'vitest';
import { INPUT_CONFIG, PALM_CONFIG_NAMES, clampConfig } from './config';
import type { InputConfigName } from './config';

const names = Object.keys(INPUT_CONFIG) as InputConfigName[];

describe('INPUT_CONFIG', () => {
  it('is frozen, entries included', () => {
    expect(Object.isFrozen(INPUT_CONFIG)).toBe(true);
    for (const name of names) {
      expect(Object.isFrozen(INPUT_CONFIG[name])).toBe(true);
    }
  });

  it('has the palm defaults and ranges of ADR-0006 §2', () => {
    const palm = Object.fromEntries(PALM_CONFIG_NAMES.map((n) => [n, INPUT_CONFIG[n]]));
    expect(palm).toEqual({
      contactSizePt: { value: 40, min: 32, max: 56 },
      penLockoutMs: { value: 300, min: 100, max: 600 },
      grazingMs: { value: 50, min: 0, max: 120 },
      penArrivalMs: { value: 750, min: 300, max: 1500 },
      cancelShortMs: { value: 80, min: 40, max: 200 },
      cornerPt: { value: 48, min: 24, max: 96 },
      edgeGuardPt: { value: 24, min: 16, max: 32 },
      handoverMs: { value: 250, min: 150, max: 400 },
    });
  });

  it('holds every value inside its range', () => {
    for (const name of names) {
      const e = INPUT_CONFIG[name];
      expect(e.min).toBeLessThanOrEqual(e.value);
      expect(e.value).toBeLessThanOrEqual(e.max);
    }
  });

  it('has the prediction caps of ADR-0002 §6 and no synced gesture entries', () => {
    expect(INPUT_CONFIG.predictionMaxSamples.value).toBe(2);
    expect(INPUT_CONFIG.predictionMaxMs.value).toBe(16);
    expect(names).not.toContain('holdDelayMs');
    expect(names).not.toContain('snapDelayMs');
    expect(names).not.toContain('highlighterLockDeg');
  });
});

describe('clampConfig boundaries on both sides', () => {
  it.each(names)('%s', (name) => {
    const e = INPUT_CONFIG[name];
    expect(clampConfig(name)).toBe(e.value);
    expect(clampConfig(name, e.min)).toBe(e.min);
    expect(clampConfig(name, e.max)).toBe(e.max);
    expect(clampConfig(name, e.min - 1)).toBe(e.min);
    expect(clampConfig(name, e.max + 1)).toBe(e.max);
    expect(clampConfig(name, Number.NaN)).toBe(e.value);
    expect(clampConfig(name, Number.POSITIVE_INFINITY)).toBe(e.value);
  });
});
