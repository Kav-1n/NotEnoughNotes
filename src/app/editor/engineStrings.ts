import type { EngineStrings } from '@/engine';
import type { t } from '@/ui/strings';

export function engineStrings(translate: typeof t): EngineStrings {
  return {
    pageUnavailable: translate('editor.pageUnavailableAnnounce'),
    undo: translate('editor.undo'),
    redo: translate('editor.redo'),
    ballpoint: translate('editor.toolPen'),
    none: translate('editor.actionNone'),
    zoomIn: translate('editor.zoomIn'),
    zoomOut: translate('editor.zoomOut'),
    zoomFit: translate('editor.zoomFit'),
    zoom100: translate('editor.zoom100'),
    pageNext: translate('editor.pageNext'),
    pagePrev: translate('editor.pagePrev'),
    canvasLabel: translate('editor.canvasLabel'),
    pageInkLabel: translate('editor.pageInkLabel'),
    strokeLabel: translate('editor.strokeLabel'),
    pageLabel: (current, total) => translate('editor.pageLabel', { current, total }),
    undoAnnounce: (label) => translate('editor.undoAnnounce', { label }),
    redoAnnounce: (label) => translate('editor.redoAnnounce', { label }),
    historyTyping: translate('editor.historyTyping'),
    // region B3
    pen: translate('editor.toolPen'),
    fountain: translate('editor.toolFountain'),
    fineliner: translate('editor.toolFineliner'),
    highlighter: translate('editor.toolHighlighter'),
    eraser: translate('editor.toolEraser'),
    shapes: translate('editor.toolShapes'),
    previousTool: translate('editor.previousTool'),
    toggleEraser: translate('editor.toggleEraser'),
    widthDecrease: translate('editor.widthDecrease'),
    widthIncrease: translate('editor.widthIncrease'),
    nextPreset: translate('editor.nextPreset'),
    clearPage: translate('toolOptions.clearPage'),
    eraseLabel: translate('toolOptions.eraseLabel'),
    shapeLabel: translate('toolOptions.shapeLabel'),
    applyPreset: (n) => translate('editor.applyPreset', { n }),
    toggleToolLock: translate('editor.toggleToolLock'),
    text: translate('editor.toolText'),
    elements: translate('editor.elements'),
    toolLockedAnnounce: (tool) => translate('editor.toolLockedAnnounce', { tool }),
    toolUnlockedAnnounce: (tool) => translate('editor.toolUnlockedAnnounce', { tool }),
    // endregion B3
    // region B3s
    selection: {
      selectionCleared: translate('selection.cleared'),
      contextMenuLabel: translate('editor.contextMenu'),
      pasteSkipped: translate('selection.pasteSkipped'),
      pasteFailed: translate('selection.pasteFailed'),
      nothingToPaste: translate('selection.nothingToPaste'),
      moveHerePrompt: translate('selection.moveHerePrompt'),
      cutLabel: translate('selection.cut'),
      copyLabel: translate('selection.copy'),
      pasteLabel: translate('selection.paste'),
      duplicateLabel: translate('selection.duplicate'),
      deleteLabel: translate('selection.delete'),
      selectAllLabel: translate('selection.selectAll'),
      cancelLabel: translate('selection.cancel'),
      clearLabel: translate('selection.clear'),
      nudgeLabel: translate('selection.nudge'),
      lassoLabel: translate('editor.toolLasso'),
      recolorLabel: translate('selection.recolor'),
      reweightLabel: translate('toolOptions.width'),
      moveHereLabel: translate('selection.moveHere'),
      moveToPageLabel: translate('selection.moveToPage'),
      rotateLeftLabel: translate('selection.rotateLeft'),
      rotateRightLabel: translate('selection.rotateRight'),
      sizeLabel: translate('selection.size'),
      contextMenuAction: translate('editor.contextMenu'),
      editShapeLabel: translate('selection.editShape'),
      shapeEditFailed: translate('selection.shapeEditFailed'),
      selectLabel: translate('selection.select'),
      vertexPrompt: translate('selection.vertexPrompt'),
    },
    // endregion B3s
    // region B5
    // endregion B5
    // region B12
    undoRepeatHud: (count) => translate('editor.undoRepeatHud', { count }),
    redoRepeatHud: (count) => translate('editor.redoRepeatHud', { count }),
    panHold: translate('editor.panHold'),
    // endregion B12
    // region B3x
    pencil: translate('editor.toolPencil'),
    tape: translate('editor.toolTape'),
    tapeToggle: translate('editor.tapeToggle'),
    tapeRevealAll: translate('editor.tapeRevealAll'),
    tapeHideAll: translate('editor.tapeHideAll'),
    tapeRevealed: translate('editor.tapeRevealed'),
    tapeHidden: translate('editor.tapeHidden'),
    zoomBox: translate('editor.zoomBox'),
    zoomBoxNewLine: translate('editor.zoomBoxNewLine'),
    zoomBoxPreviousLine: translate('editor.zoomBoxPreviousLine'),
    zoomBoxBack: translate('editor.zoomBoxBack'),
    zoomBoxAdvance: translate('editor.zoomBoxAdvance'),
    // endregion B3x
    // region B7
    // endregion B7
    // region B10
    // endregion B10
  };
}
