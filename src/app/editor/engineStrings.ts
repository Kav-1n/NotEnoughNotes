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
    // endregion B3
    // region B3s
    // endregion B3s
    // region B5
    // endregion B5
    // region B12
    // endregion B12
    // region B3x
    // endregion B3x
    // region B7
    // endregion B7
    // region B10
    // endregion B10
  };
}
