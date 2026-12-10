/**
 * Parity test between `src/engine/selection/guides.ts`'s engine-local `getPageMarginGeometry` and
 * `src/features/templates`'s canonical `getPageMarginGeometry` (C4 brief).
 */
import { describe, expect, it } from 'vitest';
import { getPageMarginGeometry as engineGetPageMarginGeometry } from '@/engine/selection/guides';
import {
  getPageMarginGeometry as templatesGetPageMarginGeometry,
  PAGE_SIZE_PRESETS,
  resolvePageSize,
} from '@/features/templates';

describe('getPageMarginGeometry parity (engine vs templates)', () => {
  it('matches across every preset and orientation with margin off, on, and around the 0.5 pt tolerance', () => {
    const presets = Object.keys(PAGE_SIZE_PRESETS) as (keyof typeof PAGE_SIZE_PRESETS)[];
    const orientations = ['portrait', 'landscape'] as const;

    for (const preset of presets) {
      for (const orientation of orientations) {
        const base = resolvePageSize(preset, orientation);
        const expandedW = Math.round(base.w * 1.5 * 100) / 100;
        const cases = [
          // Margin off
          { size: base, template: { kind: 'blank' } },
          { size: base, template: { kind: 'lined', marginRight50: false, baseWidthPt: base.w } },
          // Margin on (exact)
          {
            size: { w: expandedW, h: base.h },
            template: { kind: 'lined', marginRight50: true, baseWidthPt: base.w },
          },
          // Width just inside +0.5 / -0.5 pt tolerance
          {
            size: { w: base.w * 1.5 + 0.49, h: base.h },
            template: { kind: 'grid', marginRight50: true, baseWidthPt: base.w },
          },
          {
            size: { w: base.w * 1.5 - 0.49, h: base.h },
            template: { kind: 'grid', marginRight50: true, baseWidthPt: base.w },
          },
          // Width just past +0.5 / -0.5 pt tolerance (falls back to inactive)
          {
            size: { w: base.w * 1.5 + 0.51, h: base.h },
            template: { kind: 'grid', marginRight50: true, baseWidthPt: base.w },
          },
          {
            size: { w: base.w * 1.5 - 0.51, h: base.h },
            template: { kind: 'grid', marginRight50: true, baseWidthPt: base.w },
          },
          // Invalid / missing template metadata
          { size: base, template: null },
          { size: { w: expandedW, h: base.h }, template: { marginRight50: true, baseWidthPt: 0 } },
          {
            size: { w: expandedW, h: base.h },
            template: { marginRight50: true, baseWidthPt: Number.NaN },
          },
        ];

        for (const input of cases) {
          const expected = templatesGetPageMarginGeometry(input);
          expect(engineGetPageMarginGeometry(input)).toEqual({
            active: expected.active,
            baseWidthPt: expected.baseWidthPt,
          });
        }
      }
    }
  });
});
