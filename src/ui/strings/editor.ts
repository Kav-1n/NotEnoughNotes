/**
 * Editor-route string catalogue. Plain data, registered into `t` by `src/ui/strings/registerEditor.ts` (the editor route
 * reaches it through src/app/editor/installs.ts), so these keys cost nothing in the library entry. Rules (enforced by scripts/catalogue-guards.test.ts):
 * - a key lives in exactly one catalogue (here or in en.ts);
 * - library code (the initial closure) must not use a key from this file.
 * Every key needs a `// src:` comment unless it is verbatim in docs/design/ia.md §8.
 */
export const editorStrings = {
  'editor.toolsLabel': 'Writing tools',
  'editor.toolPen': 'Pen',
  'editor.toolBallpoint': 'Ballpoint',
  'editor.toolFountain': 'Fountain',
  'editor.toolFineliner': 'Fineliner',
  'editor.toolHighlighter': 'Highlighter',
  'editor.toolEraser': 'Eraser',
  'editor.toolLasso': 'Lasso',
  'editor.toolShapes': 'Shapes',
  'editor.toolText': 'Text box',
  'editor.toolImage': 'Insert image',
  'editor.previousTool': 'Switch back to previous tool',
  'editor.undo': 'Undo',
  'editor.redo': 'Redo',
  'editor.addPage': 'Add page',
  'editor.recordAudio': 'Record audio',
  'editor.shareExport': 'Share & export',
  'editor.focusMode': 'Focus mode',
  'editor.exitFocus': 'Show toolbar',
  'editor.more': 'More options',
  'editor.moreGroupTools': 'Tools',
  'editor.moreGroupPage': 'Page',
  'editor.moreGroupShare': 'Share',
  'editor.dockToolbar': 'Toolbar dock',
  'editor.dockTop': 'Top',
  'editor.dockBottom': 'Bottom',
  'editor.dockLeft': 'Left',
  'editor.dockRight': 'Right',
  'editor.radialPalette': 'Open radial palette',
  'editor.pencilOnly': 'Apple Pencil only',
  'editor.paperTemplate': 'Paper & template',
  'editor.findInNotebook': 'Find in notebook',
  'editor.zoomLabel': 'Zoom',
  'editor.zoomFit': 'Fit width',
  'editor.expandRightMargin': 'Expand right margin (+50%)',
  'editor.marginShrinkWarn':
    'Turning off the expanded margin hides notes drawn in the margin area until you turn it back on.',
  'editor.pageIndicatorA11y': '{current} of {total}, page navigator',
  'editor.backToPage': 'Back to page {page}',
  'editor.addPageEndCard': 'Add new page',
  'editor.chooseTemplate': 'Choose template…',
  'toolOptions.penTitle': 'Pen options',
  'toolOptions.curatedColors': 'Curated',
  'toolOptions.colorBlindSafe': 'Color-blind safe',
  'toolOptions.customColor': 'Custom',
  'toolOptions.width': 'Stroke width',
  'toolOptions.penSmoothing': 'Pen smoothing',
  'toolOptions.nibAngle': 'Nib angle',
  'toolOptions.adaptivePreview': 'Paper preview',
  'toolOptions.previewLight': 'Light',
  'toolOptions.previewDark': 'Dark',
  'toolOptions.favoritePresets': 'Favorite presets',
  'toolOptions.savePreset': 'Save current',
  'toolOptions.managePresets': 'Manage presets',
  'toolOptions.eraserStroke': 'Whole stroke',
  'toolOptions.eraserPrecise': 'Precise',
  'toolOptions.eraserHighlighterOnly': 'Highlighter only',
  'toolOptions.eraserAutoDeselect': 'Return to previous tool after lifting',
  'toolOptions.highlighterStraight': 'Hold to snap straight line',
  'toolOptions.lassoFilterTitle': 'Include in selection',
  'selection.cut': 'Cut',
  'selection.copy': 'Copy',
  'selection.duplicate': 'Duplicate',
  'selection.recolor': 'Recolor',
  'selection.convertToText': 'Convert to text',
  'selection.shareImage': 'Share as image',
  'selection.moveToPage': 'Move to page…',
  'selection.delete': 'Delete',
  'selection.crop': 'Crop image',
  'selection.resetCrop': 'Reset crop',
  'pages.title': 'Page navigator',
  'pages.openNavigator': 'Open navigator',
  'pages.change': 'Change…',
  'pages.tabPages': 'Pages',
  'pages.tabOutlines': 'Outlines',
  'pages.tabBookmarks': 'Bookmarks',
  'pages.insertBefore': 'Insert page before',
  'pages.insertAfter': 'Insert page after',
  'pages.duplicatePage': 'Duplicate page',
  'pages.moveUp': 'Move up',
  'pages.moveDown': 'Move down',
  'pages.rotate': 'Rotate 90°',
  'pages.bookmark': 'Bookmark page',
  'pages.removeBookmark': 'Remove bookmark',
  'pages.deletePage': 'Delete page',
  'pages.applyCurrent': 'This page',
  'pages.applyAll': 'All pages',
  'pages.applyDefault': 'New page default',
  'audio.recording': 'Recording',
  'audio.linkingInk': 'Lining up with your audio',
  'audio.paused': 'Paused',
  'audio.stop': 'Stop recording',
  'audio.skipBack': 'Back 15 seconds',
  'audio.skipForward': 'Forward 15 seconds',
  'audio.tapInkHint': 'Tap any handwritten stroke to jump to that moment',
  'audio.savedToast': 'Saved {title} · {duration}',
  'audio.backgroundSavedToast': 'Recording saved at {duration} before leaving the app',
  'audio.resumeBannerTitle': 'Recording paused when you left the app',
  'audio.resumeBannerBody': 'Everything up to that point is saved.',
  'audio.resumeBannerCta': 'Resume recording',
  'audio.micPermissionDenied':
    'Microphone access is turned off. Turn it on in iPad Settings → Privacy & Security → Microphone.',
  // src: docs/design/ia.md §4.1
  'editor.moreWithStatus': 'More options, {status}',
  // src: docs/design/screens/12-help-splash.md §1
  'editor.moreGroupHelp': 'Help',
  // src: docs/design/screens/02-editor.md §6
  'editor.zoomOut': 'Zoom out',
  // src: docs/design/screens/02-editor.md §6
  'editor.zoomIn': 'Zoom in',
  // src: docs/design/screens/02-editor.md §3.3
  'editor.focusPuckMenu': 'Focus mode actions',
  // src: docs/design/screens/02-editor.md §2
  'editor.utilityActions': 'Document actions',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §9
  'editor.zoom100': 'Actual size',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §5
  'editor.pageNext': 'Next page',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §5
  'editor.pagePrev': 'Previous page',
  // src: docs/PRD.md §7.3
  'editor.pageLabel': 'Page {current} of {total}',
  // src: docs/design/screens/02-editor.md §6
  'editor.canvasLabel': 'Notebook canvas',
  // src: docs/design/screens/02-editor.md §6
  'editor.controlsLabel': 'Document controls',
  // src: docs/design/ia.md §5
  'editor.undoAnnounce': 'Undid {label}',
  // src: docs/design/ia.md §5
  'editor.redoAnnounce': 'Redid {label}',
  // src: docs/design/ia.md §5 (label of an unlabeled typing entry: "Undid typing")
  'editor.historyTyping': 'typing',
  // src: docs/design/ia.md §4.2
  'editor.opening': 'Opening notebook…',
  // src: docs/ARCHITECTURE.md §7.6
  'editor.closedTrashed': 'Notebook moved to Trash',
  // src: docs/ARCHITECTURE.md §7.6
  'editor.closedPurged': 'Notebook permanently deleted',
  // src: docs/PRD.md §7.1 (never lose ink silently)
  'editor.pageUnavailableAnnounce': "This page isn't ready. Your writing was not recorded.",
  // src: docs/PRD.md §7.1 (never lose ink silently)
  'editor.pageUnavailableTitle': "This page can't be written on yet",
  // src: docs/PRD.md §7.1 (never lose ink silently)
  'editor.pageUnavailableBody':
    'Nothing you write here is saved. Scroll away and back, or reopen the notebook.',
  // src: docs/PRD.md §7.3
  'editor.pageInkLabel': 'Handwriting',
  // src: docs/design/components.md §2
  'editor.strokeLabel': 'stroke',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §5
  'editor.actionNone': 'None',
  // src: docs/design/tokens.md §2.2
  'color.obsidian': 'Obsidian',
  // src: docs/design/tokens.md §2.2
  'color.graphite': 'Graphite',
  // src: docs/design/tokens.md §2.2
  'color.lavender': 'Lavender',
  // src: docs/design/tokens.md §2.2
  'color.indigo': 'Royal Indigo',
  // src: docs/design/tokens.md §2.2
  'color.cobalt': 'Cobalt Blue',
  // src: docs/design/tokens.md §2.2
  'color.teal': 'Deep Teal',
  // src: docs/design/tokens.md §2.2
  'color.forest': 'Forest Green',
  // src: docs/design/tokens.md §2.2
  'color.ochre': 'Warm Ochre',
  // src: docs/design/tokens.md §2.2
  'color.sienna': 'Burnt Sienna',
  // src: docs/design/tokens.md §2.2
  'color.crimson': 'Crimson',
  // src: docs/design/tokens.md §2.2
  'color.plum': 'Berry Plum',
  // src: docs/design/tokens.md §2.2
  'color.espresso': 'Espresso',
  // src: docs/design/tokens.md §2.3
  'color.black': 'OI Black',
  // src: docs/design/tokens.md §2.3
  'color.orange': 'OI Orange',
  // src: docs/design/tokens.md §2.3
  'color.skyBlue': 'OI Sky Blue',
  // src: docs/design/tokens.md §2.3
  'color.bluishGreen': 'OI Bluish Green',
  // src: docs/design/tokens.md §2.3
  'color.yellow': 'OI Ochre Yellow',
  // src: docs/design/tokens.md §2.3
  'color.blue': 'OI Deep Blue',
  // src: docs/design/tokens.md §2.3
  'color.vermilion': 'OI Vermilion',
  // src: docs/design/tokens.md §2.3
  'color.reddishPurple': 'OI Reddish Purple',
  // src: docs/design/tokens.md §2.4
  'color.highlighterYellow': 'Sunbeam Yellow',
  // src: docs/design/tokens.md §2.4
  'color.highlighterLavender': 'Lavender Glow',
  // src: docs/design/tokens.md §2.4
  'color.mint': 'Mint Leaf',
  // src: docs/design/tokens.md §2.4
  'color.sky': 'Sky Mist',
  // src: docs/design/tokens.md §2.4
  'color.peach': 'Peach Coral',
  // src: docs/design/tokens.md §2.4
  'color.rose': 'Rose Quartz',
  'text.formatDone': 'Done',
  'export.title': 'Export & share',
  'export.formatPdf': 'PDF',
  'export.formatNen': 'NotEnoughNotes notebook (.nen)',
  'export.styleAsShown': 'As shown',
  'export.styleAsShownDesc': 'Keeps exact page paper color, adapted ink, and expanded margins.',
  'export.stylePrint': 'Print-friendly',
  'export.stylePrintDesc': 'White paper, light-paper ink colors, and soft template lines.',
  'export.includeLines': 'Include paper lines & grid',
  'export.rangeAll': 'All ({count})',
  'export.rangeCurrent': 'Current ({page})',
  'export.rangeCustom': 'Custom',
  'export.prepareCta': 'Prepare export',
  'export.shareCta': 'Share…',
  'export.saveCta': 'Save to Files',
  'export.saveToDriveExports': 'Save copy to Google Drive',
  'export.noWatermarkNote': 'Crisp ink · Selectable text · No watermark',
  // src: docs/design/screens/03-tool-options.md §2.3
  'toolOptions.clearPage': 'Clear page',
  // src: docs/design/screens/03-tool-options.md §2.2
  'toolOptions.highlighterTitle': 'Highlighter options',
  // src: docs/design/screens/03-tool-options.md §2.3
  'toolOptions.eraserTitle': 'Eraser options',
  // src: docs/design/screens/03-tool-options.md §2.5
  'toolOptions.shapesTitle': 'Shapes options',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.penType': 'Pen type',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.nibAuto': 'Auto (tilt/barrel roll)',
  // src: docs/design/screens/03-tool-options.md §2.3
  'toolOptions.eraserSize': 'Eraser size',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.usbcPressure': 'Velocity width active for USB-C Pencil',
  // src: docs/design/screens/03-tool-options.md §2.2
  'toolOptions.drawsBehindInk': 'Draws behind ink',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.hexLabel': 'Hex color',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.pipette': 'Pick color from page',
  // src: docs/design/screens/03-tool-options.md §2.5
  'toolOptions.shapeHoldSnap': 'Hold to snap with any pen',
  // src: docs/design/screens/03-tool-options.md §2.5
  'toolOptions.shapeAngleLock': 'Snap angle lock',
  // src: docs/design/screens/03-tool-options.md §2.3
  'toolOptions.clearPageConfirmTitle': 'Clear this page?',
  // src: docs/design/screens/03-tool-options.md §2.3
  'toolOptions.clearPageConfirmBody':
    'Removes all strokes and items from this page. You can undo this.',
  // src: docs/design/screens/03-tool-options.md §4
  'toolOptions.widthValue': '{value} points',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.presetLabel': 'Preset {n}',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.presetAdd': 'Pin current pen to preset {n}',
  // src: docs/task-specs/B3.md §11
  'toolOptions.presetUpdate': 'Update from current',
  // src: docs/task-specs/B3.md §11
  'toolOptions.presetRename': 'Rename',
  // src: docs/task-specs/B3.md §11
  'toolOptions.presetRemove': 'Remove',
  // src: docs/task-specs/B3.md §18
  'toolOptions.eraseLabel': 'Erase',
  // src: docs/task-specs/B3.md §18
  'toolOptions.shapeLabel': 'Shape',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.moveUp': 'Move up',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.moveDown': 'Move down',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.addCustomColor': 'Save custom color',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.colorSquare': 'Lightness and chroma',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.colorHue': 'Hue',
  // src: docs/design/screens/03-tool-options.md §2.1
  'toolOptions.strokePreview': 'Stroke preview',
  // src: docs/design/screens/03-tool-options.md §3.2
  'selection.paste': 'Paste',
  // src: docs/task-specs/B3s.md §16 (no design copy; V1 to confirm)
  'selection.selectAll': 'Select all',
  // src: docs/task-specs/B3s.md §16 (no design copy; V1 to confirm)
  'selection.cancel': 'Cancel selection gesture',
  // src: docs/task-specs/B3s.md §16 (no design copy; V1 to confirm)
  'selection.clear': 'Clear selection',
  // src: docs/task-specs/B3s.md §16 (no design copy; V1 to confirm)
  'selection.select': 'Select',
  // src: docs/task-specs/B3s.md §16 (no design copy; V1 to confirm)
  'selection.nudge': 'Nudge',
  // src: docs/task-specs/B3s.md §13 (no design copy; V1 to confirm)
  'selection.moveHere': 'Move here',
  // src: docs/task-specs/B3s.md §13 (no design copy; V1 to confirm)
  'selection.rotateLeft': 'Rotate left 90°',
  // src: docs/task-specs/B3s.md §13 (no design copy; V1 to confirm)
  'selection.rotateRight': 'Rotate right 90°',
  // src: docs/task-specs/B3s.md §13 (no design copy; V1 to confirm)
  'selection.size': 'Size',
  // src: docs/task-specs/B3s.md §13 (the Size Stepper readout; no design copy; V1 to confirm)
  'selection.sizeValue': '{value}%',
  // src: docs/design/screens/03-tool-options.md §2.1 (the 1 pt, 2 pt and 4 pt quick widths)
  'selection.widthValue': '{value} pt',
  // src: docs/task-specs/B3s.md §9 (no design copy; V1 to confirm)
  'selection.editShape': 'Edit shape',
  // src: docs/task-specs/B3s.md §9 (no design copy; V1 to confirm)
  'selection.shapeEditFailed': "Couldn't edit that shape",
  // src: docs/task-specs/B3s.md §9 (no design copy; V1 to confirm)
  'selection.nodeLabel': 'Shape point {index}',
  // src: docs/task-specs/B3s.md §7 (no design copy; V1 to confirm)
  'selection.more': 'More selection actions',
  // src: docs/task-specs/B3s.md §7 (landmark name for the floating bar; no design copy; V1 to confirm)
  'selection.region': 'Selection',
  // src: docs/design/components.md §D2.1
  'selection.barLabel': 'Selection actions',
  // src: docs/design/screens/04-selection-objects.md §1.1 (item 5, `sparkles` + "Text")
  'selection.convertToTextLabel': 'Text',
  // src: docs/design/screens/04-selection-objects.md §1.1 (item 6, Move to page…)
  'selection.moveToPageTitle': 'Move to page',
  // src: docs/task-specs/B3s.md §8 (no design copy; V1 to confirm)
  'selection.page': 'Page',
  // src: docs/task-specs/B3s.md §8 (no design copy; V1 to confirm)
  'selection.moveToPageConfirm': 'Move',
  // src: docs/design/screens/04-selection-objects.md §1.1 (the degree badge)
  'selection.degrees': '{value}°',
  // src: docs/design/screens/04-selection-objects.md §5
  'selection.cleared': 'Selection cleared',
  // src: docs/task-specs/B3s.md §13 (no design copy; V1 to confirm)
  'selection.moveHerePrompt': 'Tap where the selection should go',
  // src: docs/task-specs/B3s.md §8 (no design copy; V1 to confirm)
  'selection.pasteSkipped': 'Some items could not be pasted into this notebook',
  // src: docs/notes/rulings-B3-B3s.md S5 (no design copy; V1 to confirm)
  'selection.pasteFailed': "Couldn't paste",
  // src: docs/notes/server-handoff/ruling-C1-clipboard.md rule 4 step 5 (no design copy; V1 to confirm)
  'selection.nothingToPaste': 'Nothing to paste',
  // src: docs/design/screens/03-tool-options.md §2.4
  'toolOptions.lassoTitle': 'Lasso',
  // src: docs/design/screens/03-tool-options.md §2.4
  'toolOptions.lassoDescription': 'Draw around ink, text, or images to transform or convert',
  // src: docs/design/screens/03-tool-options.md §2.4
  'toolOptions.lassoHandwriting': 'Handwriting',
  // src: docs/design/screens/03-tool-options.md §2.4
  'toolOptions.lassoTypedText': 'Typed text',
  // src: docs/design/screens/03-tool-options.md §2.4
  'toolOptions.lassoImages': 'Images',
  // src: docs/task-specs/reviews/B3s-fix.md ruling 7 (WCAG 2.5.7 vertex prompt; no design copy yet; V1 to confirm)
  'selection.vertexPrompt': 'Tap where the point should go',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.formatBar': 'Text formatting',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.bold': 'Bold',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.italic': 'Italic',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.underline': 'Underline',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.strike': 'Strikethrough',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.blockStyle': 'Text style',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.heading1': 'Heading 1',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.heading2': 'Heading 2',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.heading3': 'Heading 3',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.body': 'Body',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.listBullet': 'Bulleted list',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.listNumbered': 'Numbered list',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.listCheck': 'Checklist',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.face': 'Font',
  // src: no design copy; V1
  'text.faceInter': 'Inter',
  // src: no design copy; V1
  'text.faceNewsreader': 'Newsreader',
  // src: no design copy; V1
  'text.faceMono': 'JetBrains Mono',
  // src: no design copy; V1
  'text.faceHand': 'Patrick Hand',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.size': 'Text size',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.sizeDecrease': 'Smaller text',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.sizeIncrease': 'Larger text',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.color': 'Text colour',
  // src: no design copy; V1
  'text.insertBox': 'Insert text box',
  // src: docs/design/screens/04-selection-objects.md §2.2
  'text.linkOpen': 'Open link',
  // src: no design copy; V1
  'text.linkPrompt': 'Open this link?',
  // src: docs/design/screens/04-selection-objects.md §2.1
  'text.moveHandle': 'Move text box',
  // src: docs/design/screens/04-selection-objects.md §2.1
  'text.resizeStart': 'Resize text box from the left',
  // src: docs/design/screens/04-selection-objects.md §2.1
  'text.resizeEnd': 'Resize text box from the right',
  // src: no design copy; V1
  'text.handleArmed': 'Handle selected. Tap where to place it.',
  // src: no design copy; V1
  'text.deletedElsewhere': 'This text box was deleted on another device.',
  // src: no design copy; V1
  'text.cannotEdit': "This text box was made by a newer version and can't be edited here.",
  // src: docs/design/screens/03-tool-options.md §2.6
  'toolOptions.textFont': 'Font Family',
  // src: docs/design/screens/03-tool-options.md §2.6
  'toolOptions.textSize': 'Default Size',
  // src: docs/design/screens/03-tool-options.md §2.6
  'toolOptions.textColor': 'Default Color',
  // src: docs/design/screens/03-tool-options.md §2.6
  'toolOptions.textWidthMode': 'Width',
  // src: docs/design/screens/03-tool-options.md §2.6
  'toolOptions.textAutoWidth': 'Auto-width',
  // src: docs/design/screens/03-tool-options.md §2.6
  'toolOptions.textFixedWidth': 'Fixed-width',
} as const;
