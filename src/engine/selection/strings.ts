/** Engine-side selection strings (B3s item 17). The app supplies them from the catalog; the defaults keep fixtures working. */
import type { EngineStrings } from '../types';

export interface SelectionStrings {
  readonly selectionCleared: string;
  readonly contextMenuLabel: string;
  readonly pasteSkipped: string;
  readonly pasteFailed: string;
  readonly nothingToPaste: string;
  readonly moveHerePrompt: string;
  readonly cutLabel: string;
  readonly copyLabel: string;
  readonly pasteLabel: string;
  readonly duplicateLabel: string;
  readonly deleteLabel: string;
  readonly selectAllLabel: string;
  readonly cancelLabel: string;
  readonly clearLabel: string;
  readonly nudgeLabel: string;
  readonly lassoLabel: string;
  readonly recolorLabel: string;
  readonly reweightLabel: string;
  readonly moveHereLabel: string;
  readonly moveToPageLabel: string;
  readonly rotateLeftLabel: string;
  readonly rotateRightLabel: string;
  readonly sizeLabel: string;
  readonly contextMenuAction: string;
  readonly editShapeLabel: string;
  readonly shapeEditFailed: string;
}

export const DEFAULT_SELECTION_STRINGS: SelectionStrings = {
  selectionCleared: 'Selection cleared',
  contextMenuLabel: 'Canvas menu',
  pasteSkipped: 'Some items could not be pasted into this notebook',
  pasteFailed: "Couldn't paste",
  nothingToPaste: 'Nothing to paste',
  moveHerePrompt: 'Tap where the selection should go',
  cutLabel: 'Cut',
  copyLabel: 'Copy',
  pasteLabel: 'Paste',
  duplicateLabel: 'Duplicate',
  deleteLabel: 'Delete',
  selectAllLabel: 'Select all',
  cancelLabel: 'Cancel selection gesture',
  clearLabel: 'Clear selection',
  nudgeLabel: 'Nudge',
  lassoLabel: 'Lasso',
  recolorLabel: 'Recolor',
  reweightLabel: 'Width',
  moveHereLabel: 'Move here',
  moveToPageLabel: 'Move to page…',
  rotateLeftLabel: 'Rotate left 90°',
  rotateRightLabel: 'Rotate right 90°',
  sizeLabel: 'Size',
  contextMenuAction: 'Canvas menu',
  editShapeLabel: 'Edit shape',
  shapeEditFailed: "Couldn't edit that shape",
};

export function selectionStrings(strings: EngineStrings): SelectionStrings {
  return strings.selection ?? DEFAULT_SELECTION_STRINGS;
}
