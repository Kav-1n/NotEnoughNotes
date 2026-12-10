import { describe, expect, it } from 'vitest';
import {
  INPUT_CONFIG,
  PALM_CONFIG_NAMES,
  clampConfig,
  resolveInputConfig,
  resolveRouterConfig,
} from './config';
import type { InputConfigName } from './config';

const names = Object.keys(INPUT_CONFIG) as InputConfigName[];

/** Entries that count things; they move in whole steps. */
const COUNTS: readonly InputConfigName[] = ['scribbleMinReversals', 'predictionMaxSamples'];

/** The smallest step of each unit (B12 Tests: ±1 ms, ±0.01 pt, ±0.1°; ratios 0.01, speeds 0.001 pt/ms, counts 1). */
function unitStep(name: InputConfigName): number {
  if (COUNTS.includes(name)) return 1;
  if (name.endsWith('PtPerMs')) return 0.001;
  if (name.endsWith('Ms')) return 1;
  if (name.endsWith('Pt')) return 0.01;
  if (name.endsWith('Deg')) return 0.1;
  if (name.endsWith('Ratio')) return 0.01;
  throw new Error(`no unit step for ${name}`);
}

describe('[GEST-1][INK-6] INPUT_CONFIG', () => {
  it('is frozen, entries included', () => {
    expect(Object.isFrozen(INPUT_CONFIG)).toBe(true);
    for (const name of names) {
      expect(Object.isFrozen(INPUT_CONFIG[name])).toBe(true);
    }
  });

  it('has the palm defaults and ranges of ADR-0006 §2', () => {
    const palm = Object.fromEntries(PALM_CONFIG_NAMES.map((n) => [n, INPUT_CONFIG[n]]));
    expect(palm).toEqual({
      contactSizePt: { value: 88, min: 64, max: 112 },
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
    expect(INPUT_CONFIG.predictionMaxMs).toEqual({ value: 16, min: 16, max: 16 });
    expect(names).not.toContain('holdDelayMs');
    expect(names).not.toContain('snapDelayMs');
    expect(names).not.toContain('highlighterLockDeg');
  });
});

describe('[GEST-1] clampConfig boundaries on both sides', () => {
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

describe('[GEST-1] clampConfig one unit step either side of every boundary', () => {
  it('knows the unit of every entry', () => {
    for (const name of names) expect(unitStep(name)).toBeGreaterThan(0);
  });

  it.each(names)('%s', (name) => {
    const e = INPUT_CONFIG[name];
    const step = unitStep(name);
    expect(clampConfig(name, e.min - step)).toBe(e.min);
    expect(clampConfig(name, e.max + step)).toBe(e.max);
    if (e.min < e.max) {
      // A ranged (device-tunable) entry passes values one step inside its range unchanged.
      expect(clampConfig(name, e.min + step)).toBe(e.min + step);
      expect(clampConfig(name, e.max - step)).toBe(e.max - step);
    } else {
      // An unranged entry (min = max = value) cannot be moved by an override at all.
      expect(clampConfig(name, e.value + step)).toBe(e.value);
      expect(clampConfig(name, e.value - step)).toBe(e.value);
    }
  });
});

describe('[GEST-1] resolveInputConfig', () => {
  it('resolves every entry to its value without overrides, frozen', () => {
    const resolved = resolveInputConfig();
    expect(Object.isFrozen(resolved)).toBe(true);
    expect(Object.keys(resolved)).toEqual(names);
    for (const name of names) expect(resolved[name]).toBe(INPUT_CONFIG[name].value);
  });

  it('clamps device overrides of the palm thresholds and ignores overrides of unranged entries', () => {
    const resolved = resolveInputConfig({
      contactSizePt: 63.99,
      penLockoutMs: 601,
      grazingMs: 0,
      edgeGuardPt: 16.01,
      handoverMs: Number.NaN,
      panSlopPt: 20,
    });
    expect(resolved.contactSizePt).toBe(64);
    expect(resolved.penLockoutMs).toBe(600);
    expect(resolved.grazingMs).toBe(0);
    expect(resolved.edgeGuardPt).toBe(16.01);
    expect(resolved.handoverMs).toBe(250);
    expect(resolved.panSlopPt).toBe(8);
    expect(resolved.penArrivalMs).toBe(750);
  });

  it('lets only the eight palm thresholds of ADR-0006 §2, penWindowMs, the Q1 prediction horizon and selectionSnapPt vary', () => {
    const ranged = names.filter((name) => INPUT_CONFIG[name].min < INPUT_CONFIG[name].max);
    expect(ranged).toEqual([
      ...PALM_CONFIG_NAMES,
      'penWindowMs',
      'predictionMaxSamples',
      'selectionSnapPt',
    ]);
  });

  it('[SEL-2] clamps selectionSnapPt to 1–12 pt with default 5 pt (C4 ruling 2)', () => {
    expect(INPUT_CONFIG.selectionSnapPt).toEqual({ value: 5, min: 1, max: 12 });
    expect(resolveInputConfig().selectionSnapPt).toBe(5);
    expect(resolveInputConfig({ selectionSnapPt: 0 }).selectionSnapPt).toBe(1);
    expect(resolveInputConfig({ selectionSnapPt: 20 }).selectionSnapPt).toBe(12);
    expect(resolveInputConfig({ selectionSnapPt: 3.5 }).selectionSnapPt).toBe(3.5);
  });

  it('[GEST-1] clamps penWindowMs to 500–5000 ms with default 1500 ms (HF4d)', () => {
    expect(INPUT_CONFIG.penWindowMs).toEqual({ value: 1500, min: 500, max: 5000 });
    expect(resolveInputConfig().penWindowMs).toBe(1500);
    expect(resolveInputConfig({ penWindowMs: 499 }).penWindowMs).toBe(500);
    expect(resolveInputConfig({ penWindowMs: 5001 }).penWindowMs).toBe(5000);
    expect(resolveInputConfig({ penWindowMs: 2200 }).penWindowMs).toBe(2200);
  });

  it('[GEST-1] pins HF4b/HF4c fixed palm and clock constants and keeps them out of PALM_CONFIG_NAMES (HF4e)', () => {
    expect(INPUT_CONFIG.palmGrowthMarginPt).toEqual({ value: 12, min: 12, max: 12 });
    expect(INPUT_CONFIG.palmGrowthWindowMs).toEqual({ value: 150, min: 150, max: 150 });
    expect(INPUT_CONFIG.palmLateMarginPt).toEqual({ value: 21, min: 21, max: 21 });
    expect(INPUT_CONFIG.eventClockReanchorMs).toEqual({ value: 10_000, min: 10_000, max: 10_000 });
    const palmNames: readonly string[] = PALM_CONFIG_NAMES;
    expect(palmNames).not.toContain('palmGrowthMarginPt');
    expect(palmNames).not.toContain('palmGrowthWindowMs');
    expect(palmNames).not.toContain('palmLateMarginPt');
    expect(palmNames).not.toContain('eventClockReanchorMs');
  });

  it('[INK-9] lets the diagnostics HUD override the prediction horizon to 0, 1 or 2 samples (Q1, R4a)', () => {
    expect(INPUT_CONFIG.predictionMaxSamples).toEqual({ value: 2, min: 0, max: 2 });
    expect(resolveInputConfig({ predictionMaxSamples: 0 }).predictionMaxSamples).toBe(0);
    expect(resolveInputConfig({ predictionMaxSamples: 1 }).predictionMaxSamples).toBe(1);
    expect(resolveInputConfig({ predictionMaxSamples: 2 }).predictionMaxSamples).toBe(2);
    expect(resolveInputConfig({ predictionMaxSamples: 3 }).predictionMaxSamples).toBe(2);
    expect(resolveInputConfig({ predictionMaxSamples: -1 }).predictionMaxSamples).toBe(0);
    // The time cap stays unranged: an override cannot stretch the horizon past ADR-0002 §6's 16 ms.
    expect(resolveInputConfig({ predictionMaxMs: 40 }).predictionMaxMs).toBe(16);
  });
});

describe('[INK-9] resolveRouterConfig (Q1, R7)', () => {
  const palm = { contactSizePt: 88, penLockoutMs: 601, edgeGuardPt: 16.01 };

  it('equals resolveInputConfig(palm) exactly without an override (the HUD hidden)', () => {
    expect(resolveRouterConfig(palm, null)).toEqual(resolveInputConfig(palm));
    expect(resolveRouterConfig({}, null)).toEqual(resolveInputConfig({}));
    expect(resolveRouterConfig(palm, null).predictionMaxSamples).toBe(2);
    expect(Object.isFrozen(resolveRouterConfig(palm, null))).toBe(true);
  });

  it('applies the HUD override to predictionMaxSamples only, clamped to 0..2', () => {
    const off = resolveRouterConfig(palm, 0);
    expect(off.predictionMaxSamples).toBe(0);
    expect({ ...off, predictionMaxSamples: 2 }).toEqual(resolveInputConfig(palm));
    expect(resolveRouterConfig(palm, 1).predictionMaxSamples).toBe(1);
    expect(resolveRouterConfig(palm, 2).predictionMaxSamples).toBe(2);
    expect(resolveRouterConfig(palm, 7).predictionMaxSamples).toBe(2);
    expect(resolveRouterConfig(palm, 0).predictionMaxMs).toBe(16);
    expect(Object.isFrozen(off)).toBe(true);
  });
});
