import { describe, expect, it } from 'vitest';
import {
  matchTemplateChip,
  resolveTemplateChip,
  templateForCreate,
  templateIdentity,
  type TemplateChip,
} from './templateMatch';
import { getTemplateOptions } from './templates';

/** The base list the sheet shows before the templates boot registers (`templates.ts`). */
const BASE: readonly TemplateChip[] = getTemplateOptions(null).templates;

const PROCEDURAL = ['blank', 'lined', 'grid', 'dot', 'cornell', 'music', 'isometric', 'planner'];

const CUSTOM_SPEC = {
  kind: 'custom',
  customId: 'graph-paper',
  name: 'Graph paper',
  blob: 'a'.repeat(64),
  mime: 'image/png',
  bytes: 2048,
  sourceKind: 'image',
  naturalSize: { w: 612, h: 792 },
};

/** The catalogue in the shape `bootTemplates` registers (`src/features/templates/boot.ts`). */
const CATALOGUE: readonly TemplateChip[] = [
  ...PROCEDURAL.map((kind) => ({
    id: kind,
    value: { kind, spacing: 'college', showMargin: kind === 'lined', lineTint: 'default' },
  })),
  { id: 'custom:graph-paper', value: CUSTOM_SPEC },
];

describe('templateIdentity', () => {
  it.each([
    ['a kind string', 'grid', { kind: 'grid' }],
    ['the short form', { kind: 'lined' }, { kind: 'lined' }],
    [
      'a full procedural spec',
      { kind: 'dot', spacing: 'wide', showMargin: false, lineTint: 'blue' },
      { kind: 'dot' },
    ],
    ['a custom spec', CUSTOM_SPEC, { kind: 'custom', customId: 'graph-paper' }],
    [
      'a bare custom reference',
      { kind: 'custom', customId: 'x' },
      { kind: 'custom', customId: 'x' },
    ],
  ])('reads %s', (_name, value, identity) => {
    expect(templateIdentity(value)).toStrictEqual(identity);
  });

  it.each([
    ['an empty string', ''],
    ['the custom string with no id', 'custom'],
    ['a custom object with no id', { kind: 'custom' }],
    ['a custom object with an empty id', { kind: 'custom', customId: '' }],
    ['a custom object with a numeric id', { kind: 'custom', customId: 7 }],
    ['an empty kind', { kind: '' }],
    ['a numeric kind', { kind: 3 }],
    ['an object with no kind', { spacing: 'wide' }],
    ['an array', ['lined']],
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
  ])('names nothing for %s', (_name, value) => {
    expect(templateIdentity(value)).toBeNull();
  });
});

describe('matchTemplateChip', () => {
  it('matches the short default against both the base list and the catalogue', () => {
    expect(matchTemplateChip(BASE, { kind: 'lined' })).toBe('lined');
    expect(matchTemplateChip(CATALOGUE, { kind: 'lined' })).toBe('lined');
  });

  it('matches a full catalogue value against both lists', () => {
    const grid = CATALOGUE.find((item) => item.id === 'grid')?.value;
    expect(matchTemplateChip(CATALOGUE, grid)).toBe('grid');
    expect(matchTemplateChip(BASE, grid)).toBe('grid');
  });

  it('matches a string shorthand', () => {
    expect(matchTemplateChip(CATALOGUE, 'dot')).toBe('dot');
    expect(matchTemplateChip(BASE, 'blank')).toBe('blank');
  });

  it('matches a procedural variant to the chip of its kind', () => {
    const wide = { kind: 'lined', spacing: 'wide', showMargin: false, lineTint: 'default' };
    expect(matchTemplateChip(CATALOGUE, wide)).toBe('lined');
    expect(matchTemplateChip(CATALOGUE, { kind: 'music', spacing: 'narrow' })).toBe('music');
  });

  it('matches a custom template by its id, whole or as a bare reference', () => {
    expect(matchTemplateChip(CATALOGUE, CUSTOM_SPEC)).toBe('custom:graph-paper');
    expect(matchTemplateChip(CATALOGUE, { ...CUSTOM_SPEC, name: 'Renamed', bytes: 9 })).toBe(
      'custom:graph-paper',
    );
    expect(matchTemplateChip(CATALOGUE, { kind: 'custom', customId: 'graph-paper' })).toBe(
      'custom:graph-paper',
    );
  });

  it('matches nothing when no chip fits', () => {
    expect(matchTemplateChip(CATALOGUE, { kind: 'hexagon' })).toBeNull();
    expect(matchTemplateChip(CATALOGUE, { kind: 'custom', customId: 'deleted' })).toBeNull();
    expect(matchTemplateChip(CATALOGUE, 'custom')).toBeNull();
    expect(matchTemplateChip(CATALOGUE, null)).toBeNull();
    expect(matchTemplateChip(CATALOGUE, 3)).toBeNull();
    // Kinds only the catalogue offers match nothing until it registers.
    expect(matchTemplateChip(BASE, { kind: 'cornell' })).toBeNull();
    expect(matchTemplateChip(BASE, CUSTOM_SPEC)).toBeNull();
  });

  it('skips chips whose value names no template', () => {
    const chips: readonly TemplateChip[] = [
      { id: 'broken', value: null },
      { id: 'odd', value: { kind: 'custom' } },
      { id: 'grid', value: { kind: 'grid' } },
    ];
    expect(matchTemplateChip(chips, { kind: 'grid' })).toBe('grid');
    expect(matchTemplateChip(chips, { kind: 'custom' })).toBeNull();
  });
});

describe('resolveTemplateChip', () => {
  it('selects the default chip until the user picks one', () => {
    expect(resolveTemplateChip(CATALOGUE, null, 'lined')).toBe('lined');
    expect(resolveTemplateChip(CATALOGUE, null, null)).toBeNull();
  });

  it('keeps a pick while the catalogue offers it', () => {
    expect(resolveTemplateChip(CATALOGUE, 'grid', 'lined')).toBe('grid');
    expect(resolveTemplateChip(BASE, 'grid', 'lined')).toBe('grid');
    expect(resolveTemplateChip(CATALOGUE, 'lined', 'lined')).toBe('lined');
  });

  it('falls back to the default chip while the picked chip is not offered', () => {
    expect(resolveTemplateChip(BASE, 'custom:graph-paper', 'lined')).toBe('lined');
    expect(resolveTemplateChip(BASE, 'cornell', null)).toBeNull();
  });
});

describe('templateForCreate', () => {
  const wide = { kind: 'lined', spacing: 'wide', showMargin: false, lineTint: 'default' };
  const lined = CATALOGUE.find((item) => item.id === 'lined');
  const grid = CATALOGUE.find((item) => item.id === 'grid');

  it('stores exactly the default while its chip is selected', () => {
    expect(templateForCreate(lined, 'lined', wide)).toBe(wide);
    expect(templateForCreate(lined, 'lined', { kind: 'lined' })).toStrictEqual({ kind: 'lined' });
  });

  it('stores exactly the default while no chip is selected', () => {
    const unknown = { kind: 'hexagon' };
    expect(templateForCreate(undefined, null, unknown)).toBe(unknown);
  });

  it('stores the value of any other chip', () => {
    expect(templateForCreate(grid, 'lined', wide)).toBe(grid?.value);
    expect(templateForCreate(grid, null, { kind: 'hexagon' })).toBe(grid?.value);
  });
});
