import { PAPER_TOKENS, type PaperId } from '@/design/tokens';
import {
  DEFAULT_PAGE_SIZE,
  LOCAL_ORIGIN,
  type NotebookDefaults,
  type PrefsAccessor,
} from '@/model';
import {
  parseTemplateSpec,
  type ProceduralTemplateId,
  type ProceduralTemplateSpec,
  type TemplateSpec,
} from '@/features/templates';

export interface ParsedNewNotebookDefaults {
  readonly size: { readonly w: number; readonly h: number };
  readonly template: TemplateSpec;
  readonly paper: PaperId;
}

/**
 * Parses `prefs.defaults` mirroring B9's `notebookDefaults()` reader and fallbacks (R3):
 * - invalid size → `DEFAULT_PAGE_SIZE` (A4 portrait 595 × 842 pt)
 * - missing/invalid template → `{ kind: 'lined' }`
 * - unknown paper → `'white'`
 */
export function parseNewNotebookDefaults(raw: unknown): ParsedNewNotebookDefaults {
  const prefs = typeof raw === 'object' && raw !== null ? raw : {};
  const size = 'size' in prefs ? prefs.size : undefined;
  const validSize =
    typeof size === 'object' &&
    size !== null &&
    'w' in size &&
    'h' in size &&
    typeof size.w === 'number' &&
    Number.isFinite(size.w) &&
    size.w > 0 &&
    typeof size.h === 'number' &&
    Number.isFinite(size.h) &&
    size.h > 0;

  const rawTemplate = 'template' in prefs ? prefs.template : undefined;
  const template: TemplateSpec =
    rawTemplate !== undefined && rawTemplate !== null
      ? parseTemplateSpec(rawTemplate)
      : { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' };

  const rawPaper = 'paper' in prefs ? prefs.paper : undefined;
  const paper: PaperId =
    typeof rawPaper === 'string' && Object.hasOwn(PAPER_TOKENS, rawPaper)
      ? (rawPaper as PaperId)
      : 'white';

  return {
    size: validSize
      ? { w: size.w as number, h: size.h as number }
      : { w: DEFAULT_PAGE_SIZE.w, h: DEFAULT_PAGE_SIZE.h },
    template,
    paper,
  };
}

export function buildProceduralTemplateDefault(kind: ProceduralTemplateId): ProceduralTemplateSpec {
  return {
    kind,
    spacing: 'college',
    showMargin: kind === 'lined',
    lineTint: 'default',
  };
}

export function writeNewNotebookDefaults(
  prefs: PrefsAccessor,
  next: ParsedNewNotebookDefaults,
): void {
  const payload: NotebookDefaults = {
    size: { w: next.size.w, h: next.size.h },
    template: next.template,
    paper: next.paper,
  };
  prefs.set('defaults', payload, LOCAL_ORIGIN);
}
