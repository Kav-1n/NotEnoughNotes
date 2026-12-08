/** Engine-side selection strings (B3s item 17). The app supplies them from the catalog; the defaults keep fixtures working. */
import type { EngineStrings, SelectionStrings } from '../types';

export type { SelectionStrings };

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
  selectLabel: 'Select',
  vertexPrompt: 'Tap where the point should go',
};

export function selectionStrings(strings: EngineStrings): SelectionStrings {
  return strings.selection ?? DEFAULT_SELECTION_STRINGS;
}
