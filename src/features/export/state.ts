/**
 * The export sheet's state (B7 item 10, `09-export.md`): step 1 chooses (format, appearance, lines, range), Prepare
 * moves to a determinate progress, then to the ready card or a failure. Cancel (or Close) while preparing returns to
 * step 1 with every choice kept. Pure: the sheet dispatches events and renders the state. A selection (C2) offers
 * PNG, SVG and PDF instead of PDF and `.nen`.
 */
import type { ExportStyle } from './protocol';
import { parseRange } from './ranges';

export type ExportFormat = 'pdf' | 'nen' | 'png' | 'svg';
export type RangeMode = 'all' | 'current' | 'custom';

export interface ExportChoices {
  readonly format: ExportFormat;
  readonly style: ExportStyle;
  readonly includeLines: boolean;
  readonly range: RangeMode;
  /** The custom range field's text. */
  readonly customText: string;
}

export const DEFAULT_CHOICES: ExportChoices = Object.freeze({
  format: 'pdf',
  style: 'asShown',
  includeLines: true,
  range: 'all',
  customText: '',
});

/** A selection's first choices (C2 rulings 3 and 5): PNG preselected, paper lines off; the notebook keeps its own. */
export const SELECTION_CHOICES: Partial<ExportChoices> = Object.freeze({
  format: 'png',
  includeLines: false,
});

export interface ReadyFile {
  readonly name: string;
  readonly blob: Blob;
}

export type ExportPhase =
  | { readonly kind: 'choose' }
  | { readonly kind: 'preparing'; readonly done: number; readonly total: number }
  | {
      readonly kind: 'ready';
      readonly files: readonly ReadyFile[];
      /** Strokes and items left out (unreadable or missing), for the ready card. */
      readonly skipped: number;
    }
  | {
      readonly kind: 'failed';
      /** A selection over a size cap (`ExportCapError`): `export.selectionTooLarge` instead of `export.failed`. */
      readonly tooLarge?: true;
    };

export interface ExportSheetState {
  readonly choices: ExportChoices;
  readonly phase: ExportPhase;
}

export type ExportSheetEvent =
  | { readonly type: 'choose'; readonly patch: Partial<ExportChoices> }
  | { readonly type: 'start'; readonly total: number }
  | { readonly type: 'progress'; readonly done: number; readonly total: number }
  | { readonly type: 'ready'; readonly files: readonly ReadyFile[]; readonly skipped: number }
  | { readonly type: 'failed'; readonly tooLarge?: boolean | undefined }
  | { readonly type: 'cancel' };

export function initialSheetState(choices: Partial<ExportChoices> = {}): ExportSheetState {
  return { choices: { ...DEFAULT_CHOICES, ...choices }, phase: { kind: 'choose' } };
}

/** The next state; events that do not apply to the current phase leave it unchanged. */
export function reduceSheet(state: ExportSheetState, event: ExportSheetEvent): ExportSheetState {
  const { phase } = state;
  switch (event.type) {
    case 'choose':
      if (phase.kind === 'preparing') return state;
      return { choices: { ...state.choices, ...event.patch }, phase: { kind: 'choose' } };
    case 'start':
      if (phase.kind === 'preparing') return state;
      return { ...state, phase: { kind: 'preparing', done: 0, total: Math.max(0, event.total) } };
    case 'progress': {
      if (phase.kind !== 'preparing') return state;
      const total = Math.max(phase.total, event.total);
      // Monotonic: a second worker round never moves the bar back.
      const done = Math.min(total, Math.max(phase.done, event.done));
      if (done === phase.done && total === phase.total) return state;
      return { ...state, phase: { kind: 'preparing', done, total } };
    }
    case 'ready':
      if (phase.kind !== 'preparing') return state;
      return { ...state, phase: { kind: 'ready', files: event.files, skipped: event.skipped } };
    case 'failed':
      if (phase.kind !== 'preparing') return state;
      return {
        ...state,
        phase: event.tooLarge === true ? { kind: 'failed', tooLarge: true } : { kind: 'failed' },
      };
    case 'cancel':
      return { ...state, phase: { kind: 'choose' } };
  }
}

/**
 * The page ids the choices select, in notebook order; null when the custom range is invalid. `currentPageId` falls
 * back to the first page when it is not in the notebook.
 */
export function selectedPageIds(
  choices: Pick<ExportChoices, 'range' | 'customText'>,
  pageIds: readonly string[],
  currentPageId: string | null,
): readonly string[] | null {
  if (pageIds.length === 0) return null;
  switch (choices.range) {
    case 'all':
      return pageIds;
    case 'current': {
      const current =
        currentPageId !== null && pageIds.includes(currentPageId) ? currentPageId : pageIds[0];
      return current === undefined ? null : [current];
    }
    case 'custom': {
      const pages = parseRange(choices.customText, pageIds.length);
      if (pages === null) return null;
      return pages.map((n) => pageIds[n - 1]).filter((id): id is string => id !== undefined);
    }
  }
}
