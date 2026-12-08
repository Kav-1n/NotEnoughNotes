import type { SmartViewPatch, SmartViewRecord } from '@/model';
import type { SmartViewSheetSaveValue } from './SmartViewSheet';

/**
 * Computes a minimal per-field `SmartViewPatch` from the record opened in the Edit sheet (`before`)
 * to the submitted sheet value (`after`), using tag deltas (`tagsAdded` / `tagsRemoved`).
 */
export function smartViewEditPatch(
  before: SmartViewRecord,
  after: SmartViewSheetSaveValue,
): SmartViewPatch {
  const patch: {
    name?: string;
    tagsAdded?: readonly string[];
    tagsRemoved?: readonly string[];
    tagMode?: SmartViewRecord['tagMode'];
    starred?: boolean | null;
    dateField?: SmartViewRecord['dateField'];
    datePreset?: SmartViewRecord['datePreset'];
    dateFrom?: string | null;
    dateTo?: string | null;
  } = {};

  const trimmedAfterName = after.name.trim();
  if (trimmedAfterName !== before.name.trim()) {
    patch.name = trimmedAfterName;
  }

  const beforeTags = new Set(before.tags);
  const afterTags = new Set(after.tags);
  const tagsAdded = [...afterTags].filter((id) => !beforeTags.has(id)).sort();
  const tagsRemoved = [...beforeTags].filter((id) => !afterTags.has(id)).sort();
  if (tagsAdded.length > 0) {
    patch.tagsAdded = tagsAdded;
  }
  if (tagsRemoved.length > 0) {
    patch.tagsRemoved = tagsRemoved;
  }

  if (after.tagMode !== before.tagMode) {
    patch.tagMode = after.tagMode;
  }
  if (after.starred !== before.starred) {
    patch.starred = after.starred;
  }
  if (after.dateField !== before.dateField) {
    patch.dateField = after.dateField;
  }
  if (after.datePreset !== before.datePreset) {
    patch.datePreset = after.datePreset;
  }
  if (after.dateFrom !== before.dateFrom) {
    patch.dateFrom = after.dateFrom;
  }
  if (after.dateTo !== before.dateTo) {
    patch.dateTo = after.dateTo;
  }

  return patch;
}
