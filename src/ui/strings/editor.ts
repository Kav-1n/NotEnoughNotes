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
  // region B7
  // src: docs/design/ia.md §4.2 S17 (password Dialog field label)
  'state.pdfPasswordField': 'Password',
  // src: docs/design/ia.md §4.2 S17 (pdf.js INCORRECT_PASSWORD)
  'state.pdfPasswordWrong': 'That password didn’t work. Try again.',
  // src: docs/design/ia.md §4.2 S17 (password Dialog primary action)
  'state.pdfUnlock': 'Unlock',
  // src: docs/design/ia.md §4.2 S17 (ToastPill progress)
  'state.importProgress': 'Importing PDF · {done} of {total} pages',
  // src: docs/design/screens/05-pages-templates.md (page menu; More menu Page group)
  'pages.insertPdf': 'Insert PDF…',
  // src: docs/design/ia.md S2 (missing-blob placeholder; the uploading device is unknown)
  'blob.notUploadedYetUnknown': 'Not uploaded yet from another device',
  // src: docs/design/screens/09-export.md §2.1
  'export.subtitle': '{title} ({count} pages)',
  // src: docs/design/screens/09-export.md §2.1
  'export.subtitleOne': '{title} (1 page)',
  // src: docs/design/screens/09-export.md §1 (determinate progress)
  'export.progress': 'Preparing page {done} of {total}…',
  // src: docs/design/screens/09-export.md §2.1 (Library export of several notebooks, one file each)
  'export.subtitleNotebooks': '{count} notebooks',
  // src: docs/design/screens/09-export.md §2.2 (section label; mockups/export.html)
  'export.formatLabel': 'Format',
  // src: docs/design/screens/09-export.md §2.3 (section label; mockups/export.html)
  'export.appearanceLabel': 'Appearance',
  // src: docs/design/screens/09-export.md §2.3 (Include paper lines switch; mockups/export.html)
  'export.includeLinesDesc': 'Turn off to export strokes and text on blank white paper',
  // src: docs/design/screens/09-export.md §2.4 (section label; mockups/export.html)
  'export.rangeLabel': 'Page range',
  // src: docs/design/screens/09-export.md §2.4 (custom range TextField label)
  'export.customRangeField': 'Pages',
  // src: docs/design/screens/09-export.md §2.4 (custom range example)
  'export.customRangePlaceholder': 'For example 1–3, 5',
  // src: docs/design/screens/09-export.md §1 (.nen: B2w's notebook archive is written)
  'export.preparingNen': 'Preparing the notebook archive…',
  // src: docs/design/screens/09-export.md §2.5
  'export.readySummary': '{size} · {count} pages ready',
  // src: docs/design/screens/09-export.md §2.5
  'export.readySummaryOne': '{size} · 1 page ready',
  // src: docs/design/screens/09-export.md §2.5 (several notebooks, one file each)
  'export.readyFiles': '{count} PDF files',
  // src: docs/design/screens/09-export.md §2.5 (zero data loss: strokes or items left out)
  'export.skippedNote':
    '{count} items couldn’t be included because they are missing or unreadable.',
  // src: docs/design/screens/09-export.md §2.5 (zero data loss: strokes or items left out)
  'export.skippedNoteOne': '1 item couldn’t be included because it is missing or unreadable.',
  // src: docs/design/screens/09-export.md §2.4
  'export.rangeCount': '{count} pages selected',
  // src: docs/design/screens/09-export.md §2.4
  'export.rangeCountOne': '1 page selected',
  // src: docs/design/screens/09-export.md §2.4 (live validation)
  'export.rangeInvalid': 'Enter pages like 1–3, 5',
  // src: docs/design/screens/09-export.md §3
  'export.encryptedNote':
    'Encrypted source PDF pages export at 300 dpi if decryption isn’t permitted by the file.',
  // src: docs/design/screens/09-export.md §3 (worker failure)
  'export.failed': 'Couldn’t prepare this export. Try again.',
  // src: docs/PRD.md §5.11 SYNC-3 (Export PDF backups progress)
  'export.backupProgress': 'Exporting PDF backups · {done} of {total} notebooks',
  // src: docs/PRD.md §5.11 SYNC-3
  'export.backupDone': 'PDF backups exported',
  // src: docs/PRD.md §5.11 SYNC-3 (some notebooks failed)
  'export.backupPartial': '{done} of {total} PDF backups exported',
  // endregion B7
} as const;
