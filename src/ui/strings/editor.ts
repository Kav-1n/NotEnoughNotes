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
  'editor.pullToAddPage': 'Pull to add page',
  'editor.releaseToAddPage': 'Release to add page',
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
  'audio.linkingInk': 'Your writing is linked to this audio',
  'audio.paused': 'Paused',
  'audio.stop': 'Stop recording',
  'audio.skipBack': 'Back 15 seconds',
  'audio.skipForward': 'Forward 15 seconds',
  'audio.tapInkHint': 'Tap any handwritten stroke to jump to that moment',
  'audio.savedToast': 'Saved {title} · {duration}',
  'audio.backgroundSavedToast': 'Saved {duration} of audio before you left the app.',
  'audio.resumeBannerTitle': 'Recording paused when you left the app',
  'audio.resumeBannerBody': 'Everything up to that point is saved.',
  'audio.resumeBannerCta': 'Resume recording',
  'audio.micPermissionDenied':
    'Microphone is blocked for this site. In Safari, tap aA → Website Settings → Microphone → Allow.',
  // src: docs/design/ia.md §8
  'editor.moreWithStatus': 'More options, {status}',
  // src: docs/design/ia.md §8
  'editor.moreGroupHelp': 'Help',
  // src: docs/design/ia.md §8
  'editor.zoomOut': 'Zoom out',
  // src: docs/design/ia.md §8
  'editor.zoomIn': 'Zoom in',
  // src: docs/design/ia.md §8
  'editor.focusPuckMenu': 'Focus mode actions',
  // src: docs/design/ia.md §8
  'editor.utilityActions': 'Document actions',
  // src: docs/design/ia.md §8
  'editor.zoom100': 'Actual size',
  // src: docs/design/ia.md §8
  'editor.pageNext': 'Next page',
  // src: docs/design/ia.md §8
  'editor.pagePrev': 'Previous page',
  // src: docs/design/ia.md §8
  'editor.pageLabel': 'Page {current} of {total}',
  // src: docs/design/ia.md §8
  'editor.canvasLabel': 'Notebook canvas',
  // src: docs/design/ia.md §8
  'editor.controlsLabel': 'Document controls',
  // src: docs/design/ia.md §8
  'editor.undoAnnounce': 'Undid {label}',
  // src: docs/design/ia.md §8
  'editor.redoAnnounce': 'Redid {label}',
  // src: docs/design/ia.md §8
  'editor.historyTyping': 'typing',
  // src: docs/design/ia.md §8
  'editor.opening': 'Opening notebook…',
  // src: docs/design/ia.md §8
  'editor.closedTrashed': 'Notebook moved to Trash',
  // src: docs/design/ia.md §8
  'editor.closedPurged': 'Notebook permanently deleted',
  // src: docs/design/ia.md §8
  'editor.pageUnavailableAnnounce': "This page isn't ready. Your writing was not recorded.",
  // src: docs/design/ia.md §8
  'editor.pageUnavailableTitle': "This page can't be written on yet",
  // src: docs/design/ia.md §8
  'editor.pageUnavailableBody':
    'Nothing you write here is saved. Scroll away and back, or reopen the notebook.',
  // src: docs/design/ia.md §8
  'editor.pageInkLabel': 'Handwriting',
  // src: docs/design/ia.md §8
  'editor.strokeLabel': 'stroke',
  // src: docs/design/ia.md §8
  'editor.actionNone': 'None',
  // src: docs/design/ia.md §8
  'color.obsidian': 'Obsidian',
  // src: docs/design/ia.md §8
  'color.graphite': 'Graphite',
  // src: docs/design/ia.md §8
  'color.lavender': 'Lavender',
  // src: docs/design/ia.md §8
  'color.indigo': 'Royal Indigo',
  // src: docs/design/ia.md §8
  'color.cobalt': 'Cobalt Blue',
  // src: docs/design/ia.md §8
  'color.teal': 'Deep Teal',
  // src: docs/design/ia.md §8
  'color.forest': 'Forest Green',
  // src: docs/design/ia.md §8
  'color.ochre': 'Warm Ochre',
  // src: docs/design/ia.md §8
  'color.sienna': 'Burnt Sienna',
  // src: docs/design/ia.md §8
  'color.crimson': 'Crimson',
  // src: docs/design/ia.md §8
  'color.plum': 'Berry Plum',
  // src: docs/design/ia.md §8
  'color.espresso': 'Espresso',
  // src: docs/design/ia.md §8
  'color.black': 'OI Black',
  // src: docs/design/ia.md §8
  'color.orange': 'OI Orange',
  // src: docs/design/ia.md §8
  'color.skyBlue': 'OI Sky Blue',
  // src: docs/design/ia.md §8
  'color.bluishGreen': 'OI Bluish Green',
  // src: docs/design/ia.md §8
  'color.yellow': 'OI Ochre Yellow',
  // src: docs/design/ia.md §8
  'color.blue': 'OI Deep Blue',
  // src: docs/design/ia.md §8
  'color.vermilion': 'OI Vermilion',
  // src: docs/design/ia.md §8
  'color.reddishPurple': 'OI Reddish Purple',
  // src: docs/design/ia.md §8
  'color.highlighterYellow': 'Sunbeam Yellow',
  // src: docs/design/ia.md §8
  'color.highlighterLavender': 'Lavender Glow',
  // src: docs/design/ia.md §8
  'color.mint': 'Mint Leaf',
  // src: docs/design/ia.md §8
  'color.sky': 'Sky Mist',
  // src: docs/design/ia.md §8
  'color.peach': 'Peach Coral',
  // src: docs/design/ia.md §8
  'color.rose': 'Rose Quartz',
  // region B7
  // src: docs/design/ia.md §8
  'state.pdfPasswordField': 'Password',
  // src: docs/design/ia.md §8
  'state.pdfPasswordWrong': 'That password didn’t work. Try again.',
  // src: docs/design/ia.md §8
  'state.pdfUnlock': 'Unlock',
  // src: docs/design/ia.md §8
  'state.importProgress': 'Importing PDF · {done} of {total} pages',
  // src: docs/design/ia.md §8
  'state.pdfImportInterrupted': '“{name}” didn’t finish importing. Import it again.',
  // src: docs/design/ia.md §8
  'state.pdfImportsInterrupted': '{count} PDFs didn’t finish importing. Import them again.',
  // src: docs/design/ia.md §8
  'pages.insertPdf': 'Insert PDF…',
  // src: docs/design/ia.md §8
  'blob.notUploadedYetUnknown': 'Not uploaded yet from another device',
  // src: docs/design/ia.md §8
  'export.subtitle': '{title} ({count} pages)',
  // src: docs/design/ia.md §8
  'export.subtitleOne': '{title} (1 page)',
  // src: docs/design/ia.md §8
  'export.progress': 'Preparing page {done} of {total}…',
  // src: docs/design/ia.md §8
  'export.subtitleNotebooks': '{count} notebooks',
  // src: docs/design/ia.md §8
  'export.formatLabel': 'Format',
  // src: docs/design/ia.md §8
  'export.appearanceLabel': 'Appearance',
  // src: docs/design/ia.md §8
  'export.includeLinesDesc': 'Turn off to export strokes and text on blank white paper',
  // src: docs/design/ia.md §8
  'export.rangeLabel': 'Page range',
  // src: docs/design/ia.md §8
  'export.customRangeField': 'Pages',
  // src: docs/design/ia.md §8
  'export.customRangePlaceholder': 'For example 1–3, 5',
  // src: docs/design/ia.md §8
  'export.preparingNen': 'Preparing the notebook archive…',
  // src: docs/design/ia.md §8
  'export.readySummary': '{size} · {count} pages ready',
  // src: docs/design/ia.md §8
  'export.readySummaryOne': '{size} · 1 page ready',
  // src: docs/design/ia.md §8
  'export.readyFiles': '{count} PDF files',
  // src: docs/design/ia.md §8
  'export.skippedNote':
    '{count} items couldn’t be included because they are missing or unreadable.',
  // src: docs/design/ia.md §8
  'export.skippedNoteOne': '1 item couldn’t be included because it is missing or unreadable.',
  // src: docs/design/ia.md §8
  'export.rangeCount': '{count} pages selected',
  // src: docs/design/ia.md §8
  'export.rangeCountOne': '1 page selected',
  // src: docs/design/ia.md §8
  'export.rangeInvalid': 'Enter pages like 1–3, 5',
  // src: docs/design/ia.md §8
  'export.encryptedNote':
    'Encrypted source PDF pages export at 300 dpi if decryption isn’t permitted by the file.',
  // src: docs/design/ia.md §8
  'export.failed': 'Couldn’t prepare this export. Try again.',
  // src: docs/design/ia.md §8
  'export.backupProgress': 'Exporting PDF backups · {done} of {total} notebooks',
  // src: docs/design/ia.md §8
  'export.backupDone': 'PDF backups exported',
  // src: docs/design/ia.md §8
  'export.backupPartial': '{done} of {total} PDF backups exported',
  // endregion B7
  // region B14p
  // src: docs/design/ia.md §8
  'editor.laserPointer': 'Laser pointer',
  // src: docs/design/ia.md §8
  'editor.present': 'Present',
  // src: docs/design/ia.md §8
  'editor.exitPresentation': 'Exit presentation',
  // src: docs/design/ia.md §8
  'editor.presentationOn': 'Presentation mode on. Toolbar hidden.',
  // src: docs/design/ia.md §8
  'editor.presentationOff': 'Presentation mode off.',
  // endregion B14p
  // region B4
  // src: docs/design/ia.md §8
  'pageSize.custom': 'Custom…',
  // src: docs/design/ia.md §8
  'pageSize.pdfOriginal': 'PDF original ({w} × {h} pt)',
  // src: docs/design/ia.md §8
  'pageSize.widthLabel': 'Width',
  // src: docs/design/ia.md §8
  'pageSize.heightLabel': 'Height',
  // src: docs/design/ia.md §8
  'pageSize.unitLabel': 'Unit',
  // src: docs/design/ia.md §8
  'pageSize.unitMm': 'mm',
  // src: docs/design/ia.md §8
  'pageSize.unitIn': 'in',
  // src: docs/design/ia.md §8
  'pageSize.unitPt': 'pt',
  // src: docs/design/ia.md §8
  'pageSize.invalidDimension': 'Enter a width and height between 1 in (72 pt) and 40 in (2880 pt).',
  // src: docs/design/ia.md §8
  'pageSize.orientationLabel': 'Orientation',
  // src: docs/design/ia.md §8
  'pageSize.portrait': 'Portrait',
  // src: docs/design/ia.md §8
  'pageSize.landscape': 'Landscape',
  // src: docs/design/ia.md §8
  'pages.applyScopeLabel': 'Apply to',
  // src: docs/design/ia.md §8
  'pages.paperCaption':
    'Ink adapts automatically on dark paper without changing your saved strokes. Imported PDFs keep their printed colors.',
  // src: docs/design/ia.md §8
  'pages.tabProcedural': 'Built-in',
  // src: docs/design/ia.md §8
  'pages.spacingLabel': 'Line spacing',
  // src: docs/design/ia.md §8
  'pages.spacingNarrow': 'Narrow (28 pt)',
  // src: docs/design/ia.md §8
  'pages.spacingCollege': 'College (34 pt)',
  // src: docs/design/ia.md §8
  'pages.spacingWide': 'Wide (42 pt)',
  // src: docs/design/ia.md §8
  'pages.showMarginLine': 'Margin line',
  // src: docs/design/ia.md §8
  'pages.lineColorLabel': 'Line contrast',
  // src: docs/design/ia.md §8
  'pages.lineColorDefault': 'Default',
  // src: docs/design/ia.md §8
  'pages.lineColorSubtle': 'Subtle',
  // src: docs/design/ia.md §8
  'pages.lineColorStrong': 'Strong',
  // src: docs/design/ia.md §8
  'pages.marginRight50Hint':
    'Adds 50% blank annotation space to the right of this page or PDF slide.',
  // src: docs/design/ia.md §8
  'pages.marginShrinkTitle': 'Turn off expanded right margin?',
  // src: docs/design/ia.md §8
  'pages.marginShrinkConfirm': 'Turn off margin',
  // src: docs/design/ia.md §8
  'pages.importCustomTemplate': 'Import image or PDF page',
  // src: docs/design/ia.md §8
  'pages.customTemplateNameLabel': 'Template name',
  // src: docs/design/ia.md §8
  'pages.deleteCustomTemplate': 'Remove template',
  // src: docs/design/ia.md §8
  'pages.customTemplateTooLarge': 'Choose an image 20 MB or smaller.',
  // src: docs/design/ia.md §8
  'pages.customTemplateInvalidType': 'Choose a PNG, JPEG, WebP, GIF, or HEIC image.',
  // src: docs/design/ia.md §8
  'pages.emptyCustomTemplates': 'No custom templates saved on this iPad yet.',
  // src: docs/design/ia.md §8
  'pages.expandGrid': 'Expand to grid view',
  // src: docs/design/ia.md §8
  'pages.collapseGrid': 'Back to drawer',
  // src: docs/design/ia.md §8
  'pages.closeNavigator': 'Close page navigator',
  // src: docs/design/ia.md §8
  'pages.goToPage': 'Go to page…',
  // src: docs/design/ia.md §8
  'pages.goToPageInputLabel': 'Page number (1–{total})',
  // src: docs/design/ia.md §8
  'pages.goToPageCta': 'Go',
  // src: docs/design/ia.md §8
  'pages.actionsForPage': 'Actions for page {page}',
  // src: docs/design/ia.md §8
  'pages.activeBadge': 'Current',
  // src: docs/design/ia.md §8
  'pages.movedBefore': 'Moved page {from} before page {to}',
  // src: docs/design/ia.md §8
  'pages.movedAfter': 'Moved page {from} after page {to}',
  // src: docs/design/ia.md §8
  'pages.jumpedToPage': 'Jumped to page {page}',
  // src: docs/design/ia.md §8
  'pages.jumpedToOutline': 'Jumped to page {page}: {title}',
  // src: docs/design/ia.md §8
  'pages.reorderPage': 'Reorder page',
  // src: docs/design/ia.md §8
  'pages.duplicateFailed': "Couldn't duplicate page. Try again.",
  // src: docs/design/ia.md §8
  'pages.bookmarkLabelTitle': 'Bookmark label',
  // src: docs/design/ia.md §8
  'pages.bookmarkLabelPlaceholder': 'Add a short label…',
  // src: docs/design/ia.md §8
  'pages.bookmarkRowNamed': '{page} · {label}',
  // src: docs/design/ia.md §8
  'pages.emptyBookmarksTitle': 'No bookmarked pages',
  // src: docs/design/ia.md §8
  'pages.emptyBookmarksBody': 'Bookmark important pages from the page menu to jump back quickly.',
  // src: docs/design/ia.md §8
  'pages.emptyOutlinesTitle': 'No outline entries',
  // src: docs/design/ia.md §8
  'pages.emptyOutlinesBody': 'Outlines appear here when a PDF includes a table of contents.',
  // src: docs/design/ia.md §8
  'pages.selectHint': 'Select pages to duplicate, export, or delete',
  // src: docs/design/ia.md §8
  'pages.cardLabelBookmarked': '{page}, bookmarked',
  // src: docs/design/ia.md §8
  'pages.cardLabelBookmarkedNamed': '{page}, bookmarked: {label}',
  // src: docs/design/ia.md §8
  'pages.defaultUpdated': 'New pages in this notebook will use {template} on {paper}.',
  // src: docs/design/ia.md §8
  'pages.customTemplateRemoved': 'Removed custom template “{name}”.',
  // src: docs/design/ia.md §8
  'pages.pageSizeShrinkTitle': 'Shrink page size?',
  // src: docs/design/ia.md §8
  'pages.pageSizeShrinkBody':
    'Content outside the smaller page size will be hidden until you enlarge the page again.',
  // src: docs/design/ia.md §8
  'pages.pageSizeShrinkConfirm': 'Resize anyway',
  // endregion B4
  // region B6
  // src: docs/design/ia.md §8
  'selection.bringForward': 'Bring forward',
  // src: docs/design/ia.md §8
  'selection.sendBackward': 'Send backward',
  // src: docs/design/ia.md §8
  'selection.cropShrink': 'Shrink crop',
  // src: docs/design/ia.md §8
  'selection.cropExpand': 'Expand crop',
  // src: docs/design/ia.md §8
  'image.insertedAnnounce': 'Image inserted',
  // src: docs/design/ia.md §8
  'image.croppedAnnounce': 'Image cropped',
  // src: docs/design/ia.md §8
  'image.cropHandleNW': 'Crop handle, top left',
  // src: docs/design/ia.md §8
  'image.cropHandleN': 'Crop handle, top',
  // src: docs/design/ia.md §8
  'image.cropHandleNE': 'Crop handle, top right',
  // src: docs/design/ia.md §8
  'image.cropHandleE': 'Crop handle, right',
  // src: docs/design/ia.md §8
  'image.cropHandleSE': 'Crop handle, bottom right',
  // src: docs/design/ia.md §8
  'image.cropHandleS': 'Crop handle, bottom',
  // src: docs/design/ia.md §8
  'image.cropHandleSW': 'Crop handle, bottom left',
  // src: docs/design/ia.md §8
  'image.cropHandleW': 'Crop handle, left',
  // endregion B6
  // region B8
  // src: docs/design/ia.md §8
  'audio.recordings': 'Recordings',
  // src: docs/design/ia.md §8
  'audio.controlsLabel': 'Audio recording controls',
  // src: docs/design/ia.md §8
  'audio.playerLabel': 'Audio playback controls',
  // src: docs/design/ia.md §8
  'audio.defaultTitle': 'Recording {index}',
  // src: docs/design/ia.md §8
  'audio.pause': 'Pause',
  // src: docs/design/ia.md §8
  'audio.resume': 'Resume',
  // src: docs/design/ia.md §8
  'audio.play': 'Play',
  // src: docs/design/ia.md §8
  'audio.speedLabel': '{rate}×, playback speed',
  // src: docs/design/ia.md §8
  'audio.scrubberLabel': 'Playback position',
  // src: docs/design/ia.md §8
  'audio.renameRecording': 'Rename recording',
  // src: docs/design/ia.md §8
  'audio.deleteRecording': 'Delete recording',
  // src: docs/design/ia.md §8
  'audio.deleteConfirmTitle': 'Delete "{title}"?',
  // src: docs/design/ia.md §8
  'audio.deleteConfirmBody': 'Moves to Trash for 30 days. Ink stays on the page.',
  // src: docs/design/ia.md §8
  'audio.startedAnnounce': 'Recording started',
  // src: docs/design/ia.md §8
  'audio.pausedAnnounce': 'Recording paused',
  // src: docs/design/ia.md §8
  'audio.stoppedAnnounce': 'Recording stopped',
  // src: docs/design/ia.md §8
  'audio.resumedAnnounce': 'Recording resumed',
  // src: docs/design/ia.md §8
  'audio.playbackPausedAnnounce': 'Playback paused',
  // src: docs/design/ia.md §8
  'audio.notSavingCaption': 'Not saving',
  // src: docs/design/ia.md §8
  'audio.saveWarningQuota': 'Storage is full — audio not saving. Free up space on this iPad.',
  // src: docs/design/ia.md §8
  'audio.saveWarningError': 'Cannot save audio — retrying',
  // src: docs/design/ia.md §8
  'audio.pendingCapToast': 'Stopped after 30 minutes of unsaved audio. Earlier audio was kept.',
  // src: docs/design/ia.md §8
  'audio.partialSaveErrorToast': 'Saved {duration} of {title} — latest audio could not be saved.',
  // src: docs/design/ia.md §8
  'audio.saveErrorToast': 'Could not save this recording. Check the microphone and try again.',
  // src: docs/design/ia.md §8
  'audio.nothingRecordedToast': 'Nothing was recorded. Check the microphone and try again.',
  // src: docs/design/ia.md §8
  'audio.micBlockedTitle': 'Microphone access is blocked',
  // src: docs/design/ia.md §8
  'audio.howToFix': 'How to fix',
  // src: docs/design/ia.md §8
  'audio.micHelpTitle': 'Allow microphone access',
  // src: docs/design/ia.md §8
  'audio.micHelpSafariHeading': 'In Safari',
  // src: docs/design/ia.md §8
  'audio.micHelpSafariStep1': 'Tap aA (Page Settings) in the address bar.',
  // src: docs/design/ia.md §8
  'audio.micHelpSafariStep2': 'Tap Website Settings → Microphone → Allow, then reload.',
  // src: docs/design/ia.md §8
  'audio.micHelpSettingsHeading': 'In iPad Settings (Safari & Home Screen app)',
  // src: docs/design/ia.md §8
  'audio.micHelpSettingsStep1':
    'Open Settings → Apps → Safari → Settings for Websites → Microphone and choose Allow or Ask.',
  // src: docs/design/ia.md §8
  'audio.micHelpSettingsStep2':
    'If you opened NotEnoughNotes from the Home Screen, also open this site once in Safari and allow Microphone in Website Settings.',
  // src: docs/design/ia.md §8
  'audio.micInUseTitle': 'Microphone is in use',
  // src: docs/design/ia.md §8
  'audio.micInUse': 'The microphone is being used by another app. Close it and try again.',
  // src: docs/design/ia.md §8
  'audio.micMissingTitle': 'No microphone found',
  // src: docs/design/ia.md §8
  'audio.micMissing': 'No microphone found. Connect or enable one and try again.',
  // src: docs/design/ia.md §8
  'audio.recordingUnsupportedTitle': 'Recording isn’t supported here',
  // src: docs/design/ia.md §8
  'audio.recordingUnsupported':
    'This browser can’t record audio. Open NotEnoughNotes in Safari to record.',
  // src: docs/design/ia.md §8
  'audio.startFailed': 'Couldn’t start recording. Try again.',
  // src: docs/design/ia.md §8
  'audio.tryAgain': 'Try again',
  // src: docs/design/ia.md §8
  'audio.recorderErrorSavedToast': 'Recording stopped. Audio up to {duration} is saved.',
  // src: docs/design/ia.md §8
  'audio.reloadedBannerTitle': 'Recording stopped when NotEnoughNotes reloaded',
  // src: docs/design/ia.md §8
  'audio.reloadedBannerBody': 'Everything recorded before that is saved.',
  // src: docs/design/ia.md §8
  'audio.dismissTapHint': 'Dismiss tip',
  // src: docs/design/ia.md §8
  'audio.recordingInNotebook': 'Recording in {title}',
  // src: docs/design/ia.md §8
  'audio.backToNotebook': 'Back to {title}',
  // src: docs/design/ia.md §8
  'audio.focusBadgeRecordingLabel': 'Recording, {duration}, Audio recording controls',
  // src: docs/design/ia.md §8
  'audio.focusBadgePausedLabel': 'Recording paused, {duration}, Audio recording controls',
  // src: docs/design/ia.md §8
  'audio.closePlayer': 'Close player',
  // src: docs/design/ia.md §8
  'audio.scrubberHelp':
    'Left or Right Arrow moves 5 seconds; Shift plus Arrow, Page Up or Page Down moves 15 seconds; Home and End jump to start or end.',
  // src: docs/design/ia.md §8
  'audio.recordingsPillLabel': 'Recordings, {count}',
  // endregion B8
  // region B12
  // src: docs/design/ia.md §8
  'editor.undoRepeatHud': 'Undo ×{count}',
  // src: docs/design/ia.md §8
  'editor.redoRepeatHud': 'Redo ×{count}',
  // src: docs/design/ia.md §8
  'editor.panHold': 'Hold to pan page',
  // src: docs/design/ia.md §8
  'editor.scribbleEraseLabel': 'scribble erase',
  // src: docs/design/ia.md §8
  'hud.toggleTitle': 'Show or hide diagnostics HUD',
  // src: docs/design/ia.md §8
  'hud.title': 'Diagnostics',
  // src: docs/design/ia.md §8
  'hud.frameRate': 'Frame rate',
  // src: docs/design/ia.md §8
  'hud.moves': 'Pointer moves',
  // src: docs/design/ia.md §8
  'hud.coalesced': 'Coalesced per move',
  // src: docs/design/ia.md §8
  'hud.predicted': 'Predicted per move',
  // src: docs/design/ia.md §8
  'hud.moveTime': 'Move time p95 / max',
  // src: docs/design/ia.md §8
  'hud.wetTime': 'Wet ink p95',
  // src: docs/design/ia.md §8
  'hud.tiles': 'Tile memory',
  // src: docs/design/ia.md §8
  'hud.pen': 'Pen',
  // src: docs/design/ia.md §8
  'hud.noPen': 'No pen input yet',
  // src: docs/design/ia.md §8
  'hud.hzValue': '{value} Hz',
  // src: docs/design/ia.md §8
  'hud.msPair': '{p95} / {max} ms',
  // src: docs/design/ia.md §8
  'hud.mbValue': '{value} MB',
  // src: docs/design/ia.md §8
  'hud.penPose': 'pressure {pressure} · altitude {altitude}° · azimuth {azimuth}° · twist {twist}°',
  // src: docs/design/ia.md §8
  'hud.contactSize': '{w} × {h} pt',
  // src: docs/design/ia.md §8
  'hud.touchDetails': 'Touch details',
  // src: docs/design/ia.md §8
  'hud.touchRow': '{type} {id} · {claim} · {size} · {duration} ms',
  // src: docs/design/ia.md §8
  'hud.lastGesture': 'Last gesture: {gesture}',
  // src: docs/design/ia.md §8
  'hud.claimPalm': 'palm',
  // src: docs/design/ia.md §8
  'hud.claimPen': 'pen',
  // src: docs/design/ia.md §8
  'hud.claimDraw': 'draw',
  // src: docs/design/ia.md §8
  'hud.claimScroll': 'scroll',
  // src: docs/design/ia.md §8
  'hud.claimNothing': 'ignored',
  // src: docs/design/ia.md §8
  'hud.claimGesture': 'gesture',
  // src: docs/design/ia.md §8
  'shortcuts.tabsLabel': 'Help category',
  // src: docs/design/ia.md §8
  'shortcuts.filterLabel': 'Filter keyboard shortcuts',
  // src: docs/design/ia.md §8
  'shortcuts.typingNote': 'Single-letter keys pause automatically while typing.',
  // src: docs/design/ia.md §8
  'shortcuts.noMatches': 'No shortcuts match “{query}”',
  // src: docs/design/ia.md §8
  'shortcuts.descTools': 'Pen / Highlighter / Eraser',
  // src: docs/design/ia.md §8
  'shortcuts.descToolsMore': 'Lasso / Shapes / Text box',
  // src: docs/design/ia.md §8
  'shortcuts.descPreviousTool': 'Switch back to previous tool',
  // src: docs/design/ia.md §8
  'shortcuts.descRadial': 'Open radial palette',
  // src: docs/design/ia.md §8
  'shortcuts.descWidth': 'Decrease / Increase width',
  // src: docs/design/ia.md §8
  'shortcuts.descPresets': 'Favorite presets 1–9',
  // src: docs/design/ia.md §8
  'shortcuts.descTextFormat': 'Bold / Italic / Underline',
  // src: docs/design/ia.md §8
  'shortcuts.descUndoRedo': 'Undo / Redo',
  // src: docs/design/ia.md §8
  'shortcuts.descClipboard': 'Cut / Copy / Paste',
  // src: docs/design/ia.md §8
  'shortcuts.descDuplicateDelete': 'Duplicate / Delete',
  // src: docs/design/ia.md §8
  'shortcuts.descZoom': 'Zoom in / out / Fit width',
  // src: docs/design/ia.md §8
  'shortcuts.descPages': 'Previous / Next page',
  // src: docs/design/ia.md §8
  'shortcuts.descMatches': 'Next / Previous match',
  // src: docs/design/ia.md §8
  'shortcuts.descFocus': 'Focus mode',
  // src: docs/design/ia.md §8
  'shortcuts.descNudge': 'Nudge 1 pt',
  // src: docs/design/ia.md §8
  'shortcuts.descNudgeFar': 'Nudge 10 pt',
  // src: docs/design/ia.md §8
  'shortcuts.catTouch': 'Touch',
  // src: docs/design/ia.md §8
  'shortcuts.catPencil': 'Apple Pencil',
  // src: docs/design/ia.md §8
  'shortcuts.touchTap2': '2-finger tap',
  // src: docs/design/ia.md §8
  'shortcuts.touchTap3': '3-finger tap',
  // src: docs/design/ia.md §8
  'shortcuts.touchHold': '2- or 3-finger hold',
  // src: docs/design/ia.md §8
  'shortcuts.touchHoldAction': 'Repeat undo or redo',
  // src: docs/design/ia.md §8
  'shortcuts.touchPinch': '2-finger pinch',
  // src: docs/design/ia.md §8
  'shortcuts.touchPinchAction': 'Zoom (a fast pinch-in fits the width)',
  // src: docs/design/ia.md §8
  'shortcuts.touchDrag2': '2-finger drag',
  // src: docs/design/ia.md §8
  'shortcuts.touchDrag2Action': 'Scroll the page',
  // src: docs/design/ia.md §8
  'shortcuts.touchDrag1': '1-finger drag',
  // src: docs/design/ia.md §8
  'shortcuts.touchDoubleTap1': 'Double-tap empty paper',
  // src: docs/design/ia.md §8
  'shortcuts.touchDoubleTap1Action': 'Zoom in or fit width',
  // src: docs/design/ia.md §8
  'shortcuts.touchTap4': '4-finger tap',
  // src: docs/design/ia.md §8
  'shortcuts.pencilScribble': 'Scribble over ink',
  // src: docs/design/ia.md §8
  'shortcuts.pencilScribbleAction': 'Erase it',
  // src: docs/design/ia.md §8
  'shortcuts.pencilHold': 'Draw and hold',
  // src: docs/design/ia.md §8
  'shortcuts.pencilHoldAction': 'Snap to a shape or straight line',
  // src: docs/design/ia.md §8
  'shortcuts.pencilHover': 'Hover (supported iPads)',
  // src: docs/design/ia.md §8
  'shortcuts.pencilHoverAction': 'Preview the nib or eraser',
  // src: docs/design/ia.md §8
  'shortcuts.pencilDoubleTap': 'Double-tap (Apple Pencil 2, Pro)',
  // src: docs/design/ia.md §8
  'shortcuts.pencilSqueeze': 'Squeeze (Apple Pencil Pro)',
  // src: docs/design/ia.md §8
  'shortcuts.keySpace': 'Space',
  // src: docs/design/ia.md §8
  'shortcuts.keyPageUp': 'Page Up',
  // src: docs/design/ia.md §8
  'shortcuts.keyPageDown': 'Page Down',
  // src: docs/design/ia.md §8
  'shortcuts.touchDoubleTap2': '2-finger double-tap',
  // src: docs/design/ia.md §8
  'shortcuts.touchDoubleTap3': '3-finger double-tap',
  // endregion B12
  // region B10
  // src: docs/design/ia.md §8
  'search.noMatches': '0 matches',
  // src: docs/design/ia.md §8
  'search.prevMatch': 'Previous match',
  // src: docs/design/ia.md §8
  'search.nextMatch': 'Next match',
  // src: docs/design/ia.md §8
  'search.closeFind': 'Close find',
  // src: docs/design/ia.md §8
  'recognition.convertNeedsModel':
    'Convert to text uses the on-device English handwriting model. Download it once to continue.',
  // src: docs/design/ia.md §8
  'recognition.converting': 'Recognizing handwriting…',
  // src: docs/design/ia.md §8
  'recognition.previewLabel': 'Recognized text',
  // src: docs/design/ia.md §8
  'recognition.convertApply': 'Convert',
  // src: docs/design/ia.md §8
  'recognition.convertFailed': 'The ink could not be converted. It is unchanged.',
  // src: docs/design/ia.md §8
  'recognition.nothingToConvert': 'No handwriting was recognized in the selection.',
  // src: docs/design/ia.md §8
  'recognition.convertDone': 'Converted to text',
  // endregion B10
  // region U2
  // src: docs/design/ia.md §8
  'toolOptions.presetAdd': 'Save current pen as preset',
  // src: docs/design/ia.md §8
  'toolOptions.presetAddHighlighter': 'Save current highlighter as preset',
  // src: docs/design/ia.md §8
  'toolOptions.presetAriaLabel': '{name}: {pen}, {color}, {width}',
  // src: docs/design/ia.md §8
  'toolOptions.presetMoreDetail': '{pen} · {width}',
  // src: docs/design/ia.md §8
  'toolOptions.presetCustomColor': 'custom color',
  // src: docs/design/ia.md §8
  'toolOptions.presetSavedAnnounce': 'Saved as preset {n}',
  // src: docs/design/ia.md §8
  'toolOptions.presetDuplicateAnnounce': 'Already saved as preset {n}',
  // endregion U2
  // region B3x
  // src: docs/design/ia.md §8
  'editor.toolPencil': 'Pencil',
  // src: docs/design/ia.md §8
  'editor.toolTape': 'Study Tape',
  // src: docs/design/ia.md §8
  'editor.tapeToggle': 'Reveal or hide tape',
  // src: docs/design/ia.md §8
  'editor.tapeRevealAll': 'Reveal all tape',
  // src: docs/design/ia.md §8
  'editor.tapeHideAll': 'Hide all tape',
  // src: docs/design/ia.md §8
  'editor.tapeRevealed': 'Tape revealed',
  // src: docs/design/ia.md §8
  'editor.tapeHidden': 'Tape hidden',
  // src: docs/design/ia.md §8
  'editor.tapeOptionsHint': 'Tap a strip to reveal or hide it.',
  // src: docs/design/ia.md §8
  'editor.zoomBox': 'Zoom box',
  // src: docs/design/ia.md §8
  'editor.zoomBoxClose': 'Close zoom box',
  // src: docs/design/ia.md §8
  'editor.zoomBoxNewLine': 'New line',
  // src: docs/design/ia.md §8
  'editor.zoomBoxPreviousLine': 'Previous line',
  // src: docs/design/ia.md §8
  'editor.zoomBoxBack': 'Move frame left',
  // src: docs/design/ia.md §8
  'editor.zoomBoxAdvance': 'Move frame right',
  // src: docs/design/ia.md §8
  'editor.zoomBoxMagnification': 'Magnification',
  // src: docs/design/ia.md §8
  'editor.zoomBoxAutoAdvance': 'Auto-advance',
  // src: docs/design/ia.md §8
  'editor.zoomBoxFrame': 'Writing frame',
  // src: docs/design/ia.md §8
  'selection.filterStudyTape': 'Study Tape',
  // endregion B3x
  // region B3e
  // src: docs/design/ia.md §8
  'editor.elements': 'Elements',
  // src: docs/design/ia.md §8
  'selection.addToElements': 'Add to Elements',
  // endregion B3e
  // region Q1
  // src: docs/design/ia.md §8
  'hud.cadence': 'Display cadence',
  // src: docs/design/ia.md §8
  'hud.frameTime': 'Frame time p50 / p95 / max',
  // src: docs/design/ia.md §8
  'hud.msTriple': '{p50} / {p95} / {max} ms',
  // src: docs/design/ia.md §8
  'hud.overBudget': 'Frames over 20 ms',
  // src: docs/design/ia.md §8
  'hud.ofLimit': '{value} / {limit}',
  // src: docs/design/ia.md §8
  'hud.prediction': 'Prediction',
  // src: docs/design/ia.md §8
  'hud.predictOn': 'on ({samples}/{ms} ms)',
  // src: docs/design/ia.md §8
  'hud.predictOff': 'off',
  // src: docs/design/ia.md §8
  'hud.pageDocs': 'Open page docs',
  // src: docs/design/ia.md §8
  'hud.penTilt': 'tilt X {x}° · Y {y}°',
  // endregion Q1
  // region C2
  // src: docs/task-specs/C2.md §Seams
  'export.formatPng': 'PNG',
  // src: docs/task-specs/C2.md §Seams
  'export.formatSvg': 'SVG',
  // src: docs/task-specs/C2.md §Seams
  'export.selectionSubtitle': 'Selected items',
  // src: docs/task-specs/C2.md §Seams
  'export.selectionTooLarge':
    'This selection is too large to export at once. Select fewer items and try again.',
  // endregion C2
  // region C8
  // src: docs/task-specs/C8.md §Seams
  'editor.toggleToolLock': 'Keep tool selected',
  // src: docs/task-specs/C8.md §Seams
  'editor.toolLockedLabel': '{label}, locked',
  // src: docs/task-specs/C8.md §Seams
  'editor.toolLockedAnnounce': '{tool} locked',
  // src: docs/task-specs/C8.md §Seams
  'editor.toolUnlockedAnnounce': '{tool} unlocked',
  // endregion C8
  // src: docs/design/ia.md §8
  'selection.sizeAndStyle': 'Size and style',
  // region C3
  // src: docs/task-specs/C3.md §9
  'selection.arrowheads': 'Arrowheads',
  // src: docs/task-specs/C3.md §9
  'selection.arrowStart': 'Start arrowhead',
  // src: docs/task-specs/C3.md §9
  'selection.arrowEnd': 'End arrowhead',
  // endregion C3
  // region C6
  // src: docs/design/screens/03-tool-options.md §2.5
  'toolOptions.shapeAutoFill': 'Auto-fill closed shapes',
  // src: docs/task-specs/C6.md §9
  'toolOptions.lineStyle': 'Line style',
  // src: docs/task-specs/C6.md §9
  'toolOptions.lineSolid': 'Solid',
  // src: docs/task-specs/C6.md §9
  'toolOptions.lineDashed': 'Dashed',
  // src: docs/task-specs/C6.md §9
  'toolOptions.lineDotted': 'Dotted',
  // src: docs/task-specs/C6.md §10
  'toolOptions.presetAriaLabelStyled': '{name}: {pen}, {lineStyle}, {color}, {width}',
  // src: docs/task-specs/C6.md §10
  'toolOptions.presetMoreDetailStyled': '{pen} · {lineStyle} · {width}',
  // src: docs/task-specs/C6.md §11
  'selection.fill': 'Fill shape',
  // src: docs/task-specs/C6.md §11
  'selection.lineSolid': 'Solid line',
  // src: docs/task-specs/C6.md §11
  'selection.lineDashed': 'Dashed line',
  // src: docs/task-specs/C6.md §11
  'selection.lineDotted': 'Dotted line',
  // endregion C6
} as const;
