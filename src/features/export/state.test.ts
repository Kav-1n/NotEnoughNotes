/**
 * The export sheet's pure state (B7 item 10, `09-export.md`): choose → preparing (monotonic determinate progress) →
 * ready or failed; Cancel returns to step 1 with every choice kept; events outside their phase change nothing.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHOICES,
  SELECTION_CHOICES,
  initialSheetState,
  reduceSheet,
  selectedPageIds,
  type ExportChoices,
  type ExportSheetEvent,
  type ExportSheetState,
} from './state';

const PAGES = ['a', 'b', 'c', 'd', 'e'];

function run(events: readonly ExportSheetEvent[], from = initialSheetState()): ExportSheetState {
  return events.reduce(reduceSheet, from);
}

describe('initialSheetState', () => {
  it('starts on step 1 with the default choices, PDF as shown with lines on all pages', () => {
    expect(initialSheetState()).toEqual({
      choices: {
        format: 'pdf',
        style: 'asShown',
        includeLines: true,
        range: 'all',
        customText: '',
      },
      phase: { kind: 'choose' },
    });
    expect(Object.isFrozen(DEFAULT_CHOICES)).toBe(true);
  });

  it('takes preset choices (the editor’s Export pages preselects a custom range)', () => {
    expect(initialSheetState({ range: 'custom', customText: '2–3' }).choices).toEqual({
      ...DEFAULT_CHOICES,
      range: 'custom',
      customText: '2–3',
    });
  });
});

describe('reduceSheet', () => {
  it('walks choose → preparing → ready and keeps the files and the skip count', () => {
    const blob = new Blob(['%PDF']);
    const ready = run([
      { type: 'choose', patch: { style: 'print' } },
      { type: 'start', total: 4 },
      { type: 'progress', done: 1, total: 4 },
      { type: 'progress', done: 3, total: 4 },
      { type: 'ready', files: [{ name: 'Notes – 2026-12-08.pdf', blob }], skipped: 2 },
    ]);
    expect(ready.choices.style).toBe('print');
    expect(ready.phase).toEqual({
      kind: 'ready',
      files: [{ name: 'Notes – 2026-12-08.pdf', blob }],
      skipped: 2,
    });
  });

  it('never moves the progress back and never past the total', () => {
    const state = run([
      { type: 'start', total: 10 },
      { type: 'progress', done: 6, total: 10 },
      { type: 'progress', done: 4, total: 10 },
    ]);
    expect(state.phase).toEqual({ kind: 'preparing', done: 6, total: 10 });
    expect(run([{ type: 'progress', done: 99, total: 10 }], state).phase).toEqual({
      kind: 'preparing',
      done: 10,
      total: 10,
    });
    // A later round may grow the total (a page-by-page retry); the bar never shrinks it.
    expect(run([{ type: 'progress', done: 7, total: 20 }], state).phase).toEqual({
      kind: 'preparing',
      done: 7,
      total: 20,
    });
    expect(run([{ type: 'progress', done: 7, total: 5 }], state).phase).toEqual({
      kind: 'preparing',
      done: 7,
      total: 10,
    });
  });

  it('returns the same state object for a progress event that changes nothing', () => {
    const state = run([
      { type: 'start', total: 3 },
      { type: 'progress', done: 2, total: 3 },
    ]);
    expect(reduceSheet(state, { type: 'progress', done: 1, total: 3 })).toBe(state);
    expect(reduceSheet(state, { type: 'progress', done: 2, total: 3 })).toBe(state);
  });

  it('clamps a negative total to zero', () => {
    expect(run([{ type: 'start', total: -3 }]).phase).toEqual({
      kind: 'preparing',
      done: 0,
      total: 0,
    });
  });

  it('Cancel while preparing returns to step 1 with every choice kept', () => {
    const choices: ExportChoices = {
      format: 'pdf',
      style: 'print',
      includeLines: false,
      range: 'custom',
      customText: '1–2',
    };
    const preparing = run([
      { type: 'choose', patch: choices },
      { type: 'start', total: 2 },
      { type: 'progress', done: 1, total: 2 },
    ] as const);
    const cancelled = reduceSheet(preparing, { type: 'cancel' });
    expect(cancelled).toEqual({ choices, phase: { kind: 'choose' } });
  });

  it('ignores choices and a second start while preparing', () => {
    const preparing = run([{ type: 'start', total: 2 }]);
    expect(reduceSheet(preparing, { type: 'choose', patch: { format: 'nen' } })).toBe(preparing);
    expect(reduceSheet(preparing, { type: 'start', total: 9 })).toBe(preparing);
  });

  it('ignores progress, ready and failed outside the preparing phase', () => {
    const choose = initialSheetState();
    const files = [{ name: 'x.pdf', blob: new Blob([]) }];
    expect(reduceSheet(choose, { type: 'progress', done: 1, total: 2 })).toBe(choose);
    expect(reduceSheet(choose, { type: 'ready', files, skipped: 0 })).toBe(choose);
    expect(reduceSheet(choose, { type: 'failed' })).toBe(choose);

    const ready = run([
      { type: 'start', total: 1 },
      { type: 'ready', files, skipped: 0 },
    ]);
    expect(reduceSheet(ready, { type: 'failed' })).toBe(ready);
    expect(reduceSheet(ready, { type: 'progress', done: 1, total: 1 })).toBe(ready);
  });

  it('a failure goes back to step 1 on the next choice or Cancel, and Prepare can run again', () => {
    const failed = run([{ type: 'start', total: 3 }, { type: 'failed' }]);
    expect(failed.phase).toEqual({ kind: 'failed' });
    expect(reduceSheet(failed, { type: 'cancel' }).phase).toEqual({ kind: 'choose' });
    expect(reduceSheet(failed, { type: 'choose', patch: { includeLines: false } })).toEqual({
      choices: { ...DEFAULT_CHOICES, includeLines: false },
      phase: { kind: 'choose' },
    });
    expect(reduceSheet(failed, { type: 'start', total: 3 }).phase).toEqual({
      kind: 'preparing',
      done: 0,
      total: 3,
    });
  });

  it('a change on the ready card returns to step 1 (the file no longer matches the choices)', () => {
    const ready = run([
      { type: 'start', total: 1 },
      { type: 'ready', files: [], skipped: 0 },
    ]);
    expect(reduceSheet(ready, { type: 'choose', patch: { style: 'print' } }).phase).toEqual({
      kind: 'choose',
    });
  });

  it('keeps progress monotonic and within the total for any event order (fast-check)', () => {
    const event = fc.oneof(
      fc
        .tuple(fc.integer({ min: -5, max: 60 }), fc.integer({ min: -5, max: 60 }))
        .map(([done, total]): ExportSheetEvent => ({ type: 'progress', done, total })),
      fc.integer({ min: -5, max: 60 }).map((total): ExportSheetEvent => ({ type: 'start', total })),
      fc.constant<ExportSheetEvent>({ type: 'cancel' }),
      fc.constant<ExportSheetEvent>({ type: 'failed' }),
    );
    fc.assert(
      fc.property(fc.array(event, { maxLength: 40 }), (events) => {
        let state = initialSheetState();
        for (const e of events) {
          const next = reduceSheet(state, e);
          if (state.phase.kind === 'preparing' && next.phase.kind === 'preparing') {
            expect(next.phase.done).toBeGreaterThanOrEqual(state.phase.done);
            expect(next.phase.total).toBeGreaterThanOrEqual(state.phase.total);
          }
          if (next.phase.kind === 'preparing') {
            expect(next.phase.done).toBeLessThanOrEqual(next.phase.total);
            expect(next.phase.done).toBeGreaterThanOrEqual(0);
          }
          expect(next.choices).toEqual(state.choices);
          state = next;
        }
      }),
    );
  });
});

describe('selection export state (C2)', () => {
  it('starts a selection on PNG with paper lines off, keeping the other defaults', () => {
    expect(initialSheetState(SELECTION_CHOICES).choices).toEqual({
      ...DEFAULT_CHOICES,
      format: 'png',
      includeLines: false,
    });
    // The notebook sheet keeps its own defaults (PDF, lines on).
    expect(initialSheetState().choices).toMatchObject({ format: 'pdf', includeLines: true });
    expect(Object.isFrozen(SELECTION_CHOICES)).toBe(true);
  });

  it('marks a failure over a size cap as too large, and only while preparing', () => {
    const preparing = run([{ type: 'start', total: 1 }], initialSheetState(SELECTION_CHOICES));
    expect(reduceSheet(preparing, { type: 'failed', tooLarge: true }).phase).toEqual({
      kind: 'failed',
      tooLarge: true,
    });
    expect(reduceSheet(preparing, { type: 'failed', tooLarge: false }).phase).toEqual({
      kind: 'failed',
    });
    const choose = initialSheetState(SELECTION_CHOICES);
    expect(reduceSheet(choose, { type: 'failed', tooLarge: true })).toBe(choose);
    // The next choice clears it, like any failure.
    const tooLarge = reduceSheet(preparing, { type: 'failed', tooLarge: true });
    expect(reduceSheet(tooLarge, { type: 'choose', patch: { format: 'svg' } })).toEqual({
      choices: { ...DEFAULT_CHOICES, format: 'svg', includeLines: false },
      phase: { kind: 'choose' },
    });
  });
});

describe('selectedPageIds', () => {
  it('selects every page, in notebook order', () => {
    expect(selectedPageIds({ range: 'all', customText: '' }, PAGES, 'c')).toEqual(PAGES);
  });

  it('selects the current page, or the first page when the current one is not in the notebook', () => {
    expect(selectedPageIds({ range: 'current', customText: '' }, PAGES, 'c')).toEqual(['c']);
    expect(selectedPageIds({ range: 'current', customText: '' }, PAGES, 'zz')).toEqual(['a']);
    expect(selectedPageIds({ range: 'current', customText: '' }, PAGES, null)).toEqual(['a']);
  });

  it('maps a custom range to page ids, sorted and unique', () => {
    expect(selectedPageIds({ range: 'custom', customText: '4, 1–2, 2' }, PAGES, null)).toEqual([
      'a',
      'b',
      'd',
    ]);
  });

  it('is null for an invalid custom range or an empty notebook', () => {
    expect(selectedPageIds({ range: 'custom', customText: '9' }, PAGES, null)).toBeNull();
    expect(selectedPageIds({ range: 'custom', customText: 'abc' }, PAGES, null)).toBeNull();
    expect(selectedPageIds({ range: 'custom', customText: '' }, PAGES, null)).toBeNull();
    expect(selectedPageIds({ range: 'all', customText: '' }, [], null)).toBeNull();
    expect(selectedPageIds({ range: 'current', customText: '' }, [], 'a')).toBeNull();
  });
});
