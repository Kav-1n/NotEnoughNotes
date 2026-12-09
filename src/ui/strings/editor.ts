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
  // src: docs/notes/B7-review.md #1 (fix round 1: launch notice after an interrupted import was removed)
  'state.pdfImportInterrupted': '“{name}” didn’t finish importing. Import it again.',
  // src: docs/notes/B7-review.md #1 (fix round 1: the same notice for several files)
  'state.pdfImportsInterrupted': '{count} PDFs didn’t finish importing. Import them again.',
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
  // region B14p
  // src: docs/task-specs/B14p.md §7
  'editor.laserPointer': 'Laser pointer',
  // src: docs/task-specs/B14p.md §7
  'editor.present': 'Present',
  // src: docs/task-specs/B14p.md §7
  'editor.exitPresentation': 'Exit presentation',
  // src: docs/task-specs/B14p.md §7
  'editor.presentationOn': 'Presentation mode on. Toolbar hidden.',
  // src: docs/task-specs/B14p.md §7
  'editor.presentationOff': 'Presentation mode off.',
  // endregion B14p
  // region B4
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.custom': 'Custom…',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.pdfOriginal': 'PDF original ({w} × {h} pt)',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.widthLabel': 'Width',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.heightLabel': 'Height',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.unitLabel': 'Unit',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.unitMm': 'mm',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.unitIn': 'in',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.unitPt': 'pt',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.invalidDimension': 'Enter a width and height between 1 in (72 pt) and 40 in (2880 pt).',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.orientationLabel': 'Orientation',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.portrait': 'Portrait',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pageSize.landscape': 'Landscape',
  // src: docs/design/screens/05-pages-templates.md §3.1
  'pages.applyScopeLabel': 'Apply to',
  // src: docs/design/screens/05-pages-templates.md §3.2
  'pages.paperCaption':
    'Ink adapts automatically on dark paper without changing your saved strokes. Imported PDFs keep their printed colors.',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.tabProcedural': 'Built-in',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.spacingLabel': 'Line spacing',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.spacingNarrow': 'Narrow (28 pt)',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.spacingCollege': 'College (34 pt)',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.spacingWide': 'Wide (42 pt)',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.showMarginLine': 'Margin line',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.lineColorLabel': 'Line contrast',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.lineColorDefault': 'Default',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.lineColorSubtle': 'Subtle',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.lineColorStrong': 'Strong',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pages.marginRight50Hint':
    'Adds 50% blank annotation space to the right of this page or PDF slide.',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pages.marginShrinkTitle': 'Turn off expanded right margin?',
  // src: docs/design/screens/05-pages-templates.md §3.4
  'pages.marginShrinkConfirm': 'Turn off margin',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.importCustomTemplate': 'Import image or PDF page',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.customTemplateNameLabel': 'Template name',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.deleteCustomTemplate': 'Remove template',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.customTemplateTooLarge': 'Choose an image 20 MB or smaller.',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.customTemplateInvalidType': 'Choose a PNG, JPEG, WebP, GIF, or HEIC image.',
  // src: docs/design/screens/05-pages-templates.md §3.3
  'pages.emptyCustomTemplates': 'No custom templates saved on this iPad yet.',
  // src: docs/design/screens/05-pages-templates.md §2.1
  'pages.expandGrid': 'Expand to grid view',
  // src: docs/design/screens/05-pages-templates.md §2.1
  'pages.collapseGrid': 'Back to drawer',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.closeNavigator': 'Close page navigator',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.goToPage': 'Go to page…',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.goToPageInputLabel': 'Page number (1–{total})',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.goToPageCta': 'Go',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.actionsForPage': 'Actions for page {page}',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.activeBadge': 'Current',
  // src: docs/design/screens/05-pages-templates.md §4
  'pages.movedBefore': 'Moved page {from} before page {to}',
  // src: docs/design/screens/05-pages-templates.md §4
  'pages.movedAfter': 'Moved page {from} after page {to}',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.jumpedToPage': 'Jumped to page {page}',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.jumpedToOutline': 'Jumped to page {page}: {title}',
  // src: docs/design/screens/05-pages-templates.md §4
  'pages.reorderPage': 'Reorder page',
  // src: docs/task-specs/B4.md N8
  'pages.duplicateFailed': "Couldn't duplicate page. Try again.",
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.bookmarkLabelTitle': 'Bookmark label',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.bookmarkLabelPlaceholder': 'Add a short label…',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.bookmarkRowNamed': '{page} · {label}',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.emptyBookmarksTitle': 'No bookmarked pages',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.emptyBookmarksBody': 'Bookmark important pages from the page menu to jump back quickly.',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.emptyOutlinesTitle': 'No outline entries',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.emptyOutlinesBody': 'Outlines appear here when a PDF includes a table of contents.',
  // src: docs/design/screens/05-pages-templates.md §2.2
  'pages.selectHint': 'Select pages to duplicate, export, or delete',
  // src: docs/task-specs/reviews/B4-fix.md ruling 9 (minor 14)
  'pages.cardLabelBookmarked': '{page}, bookmarked',
  // src: docs/task-specs/reviews/B4-fix.md ruling 9 (minor 14)
  'pages.cardLabelBookmarkedNamed': '{page}, bookmarked: {label}',
  // src: docs/task-specs/reviews/B4-fix.md ruling 4
  'pages.defaultUpdated': 'New pages in this notebook will use {template} on {paper}.',
  // src: docs/task-specs/reviews/B4-fix.md ruling 10 (nit 34)
  'pages.customTemplateRemoved': 'Removed custom template “{name}”.',
  // src: docs/task-specs/reviews/B4-fix.md ruling 10 (nit 35)
  'pages.pageSizeShrinkTitle': 'Shrink page size?',
  // src: docs/task-specs/reviews/B4-fix.md ruling 10 (nit 35)
  'pages.pageSizeShrinkBody':
    'Content outside the smaller page size will be hidden until you enlarge the page again.',
  // src: docs/task-specs/reviews/B4-fix.md ruling 10 (nit 35)
  'pages.pageSizeShrinkConfirm': 'Resize anyway',
  // endregion B4
  // region B6
  // src: docs/task-specs/B6.md Deliverable 7
  'selection.bringForward': 'Bring forward',
  // src: docs/task-specs/B6.md Deliverable 7
  'selection.sendBackward': 'Send backward',
  // src: docs/task-specs/B6.md Deliverable 7
  'selection.cropShrink': 'Shrink crop',
  // src: docs/task-specs/B6.md Deliverable 7
  'selection.cropExpand': 'Expand crop',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.insertedAnnounce': 'Image inserted',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.croppedAnnounce': 'Image cropped',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleNW': 'Crop handle, top left',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleN': 'Crop handle, top',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleNE': 'Crop handle, top right',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleE': 'Crop handle, right',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleSE': 'Crop handle, bottom right',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleS': 'Crop handle, bottom',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleSW': 'Crop handle, bottom left',
  // src: docs/task-specs/B6.md Deliverable 7
  'image.cropHandleW': 'Crop handle, left',
  // endregion B6
  // region B8
  // src: docs/design/screens/06-audio.md §2
  'audio.recordings': 'Recordings',
  // src: docs/design/screens/06-audio.md §4
  'audio.controlsLabel': 'Audio recording controls',
  // src: docs/design/screens/06-audio.md §4
  'audio.playerLabel': 'Audio playback controls',
  // src: docs/design/screens/06-audio.md §2
  'audio.defaultTitle': 'Recording {index}',
  // src: docs/design/screens/06-audio.md §2
  'audio.pause': 'Pause',
  // src: docs/design/screens/06-audio.md §2
  'audio.resume': 'Resume',
  // src: docs/design/screens/06-audio.md §2
  'audio.play': 'Play',
  // src: docs/design/screens/06-audio.md §3
  'audio.speedLabel': '{rate}×, playback speed',
  // src: docs/design/screens/06-audio.md §3
  'audio.scrubberLabel': 'Playback position',
  // src: docs/design/screens/06-audio.md §3
  'audio.renameRecording': 'Rename recording',
  // src: docs/design/screens/06-audio.md §3
  'audio.deleteRecording': 'Delete recording',
  // src: docs/design/screens/06-audio.md §3
  'audio.deleteConfirmTitle': 'Delete "{title}"?',
  // src: docs/design/screens/06-audio.md §3
  'audio.deleteConfirmBody': 'Moves to Trash for 30 days. Ink stays on the page.',
  // src: docs/design/screens/06-audio.md §4
  'audio.startedAnnounce': 'Recording started',
  // src: docs/design/screens/06-audio.md §4
  'audio.pausedAnnounce': 'Recording paused',
  // src: docs/design/screens/06-audio.md §4
  'audio.stoppedAnnounce': 'Recording stopped',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 8
  'audio.resumedAnnounce': 'Recording resumed',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 4
  'audio.playbackPausedAnnounce': 'Playback paused',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 1
  'audio.notSavingCaption': 'Not saving',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 1
  'audio.saveWarningQuota': 'Storage is full — audio not saving. Free up space on this iPad.',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 1
  'audio.saveWarningError': 'Cannot save audio — retrying',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 1
  'audio.pendingCapToast': 'Stopped after 30 minutes of unsaved audio. Earlier audio was kept.',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 1
  'audio.partialSaveErrorToast': 'Saved {duration} of {title} — latest audio could not be saved.',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 1
  'audio.saveErrorToast': 'Could not save this recording. Check the microphone and try again.',
  // src: docs/task-specs/reviews/B8-fix.md Ruling 6
  'audio.nothingRecordedToast': 'Nothing was recorded. Check the microphone and try again.',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micBlockedTitle': 'Microphone access is blocked',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.howToFix': 'How to fix',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpTitle': 'Allow microphone access',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpSafariHeading': 'In Safari',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpSafariStep1': 'Tap aA (Page Settings) in the address bar.',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpSafariStep2': 'Tap Website Settings → Microphone → Allow, then reload.',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpSettingsHeading': 'In iPad Settings (Safari & Home Screen app)',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpSettingsStep1':
    'Open Settings → Apps → Safari → Settings for Websites → Microphone and choose Allow or Ask.',
  // src: docs/notes/B8-ui-check.md M1, R2
  'audio.micHelpSettingsStep2':
    'If you opened NotEnoughNotes from the Home Screen, also open this site once in Safari and allow Microphone in Website Settings.',
  // src: docs/notes/B8-ui-check.md M2, R2
  'audio.micInUseTitle': 'Microphone is in use',
  // src: docs/notes/B8-ui-check.md M2, R2
  'audio.micInUse': 'The microphone is being used by another app. Close it and try again.',
  // src: docs/notes/B8-ui-check.md M2, R2
  'audio.micMissingTitle': 'No microphone found',
  // src: docs/notes/B8-ui-check.md M2, R2
  'audio.micMissing': 'No microphone found. Connect or enable one and try again.',
  // src: docs/notes/B8-ui-check.md M2, R2
  'audio.recordingUnsupportedTitle': 'Recording isn’t supported here',
  // src: docs/notes/B8-ui-check.md M2, R2
  'audio.recordingUnsupported':
    'This browser can’t record audio. Open NotEnoughNotes in Safari to record.',
  // src: docs/notes/B8-ui-check.md M2, M5, R2, R4
  'audio.startFailed': 'Couldn’t start recording. Try again.',
  // src: docs/notes/B8-ui-check.md M2, R3
  'audio.tryAgain': 'Try again',
  // src: docs/notes/B8-ui-check.md M5, R4
  'audio.recorderErrorSavedToast': 'Recording stopped. Audio up to {duration} is saved.',
  // src: docs/notes/B8-ui-check.md M6, R1
  'audio.reloadedBannerTitle': 'Recording stopped when NotEnoughNotes reloaded',
  // src: docs/notes/B8-ui-check.md M6, R1
  'audio.reloadedBannerBody': 'Everything recorded before that is saved.',
  // src: docs/notes/B8-ui-check.md m1
  'audio.dismissTapHint': 'Dismiss tip',
  // src: docs/notes/B8-ui-check.md m2
  'audio.recordingInNotebook': 'Recording in {title}',
  // src: docs/notes/B8-ui-check.md m8
  'audio.backToNotebook': 'Back to {title}',
  // src: docs/notes/B8-ui-check.md m3
  'audio.focusBadgeRecordingLabel': 'Recording, {duration}, Audio recording controls',
  // src: docs/notes/B8-ui-check.md m3
  'audio.focusBadgePausedLabel': 'Recording paused, {duration}, Audio recording controls',
  // src: docs/notes/B8-ui-check.md n5
  'audio.closePlayer': 'Close player',
  // src: docs/notes/B8-ui-check.md n9
  'audio.scrubberHelp':
    'Left or Right Arrow moves 5 seconds; Shift plus Arrow, Page Up or Page Down moves 15 seconds; Home and End jump to start or end.',
  // src: docs/notes/B8-ui-check.md R5
  'audio.recordingsPillLabel': 'Recordings, {count}',
  // endregion B8
  // region B12
  // src: docs/adr/0006-input-gestures-platform-bridge.md §3 (2/3-finger hold HUD "Undo ×3")
  'editor.undoRepeatHud': 'Undo ×{count}',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §3 (2/3-finger hold HUD)
  'editor.redoRepeatHud': 'Redo ×{count}',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §5 (Space held); docs/design/mockups/shortcuts.html
  'editor.panHold': 'Hold to pan page',
  // src: no design copy; V1 (history label of a scribble erase, read as "Undid scribble erase")
  'editor.scribbleEraseLabel': 'scribble erase',
  // src: no design copy; V1 (title of `view.toggleDiagnosticsHud`)
  'hud.toggleTitle': 'Show or hide diagnostics HUD',
  // src: no design copy; V1 (HUD heading)
  'hud.title': 'Diagnostics',
  // src: no design copy; V1 (B1b diagnostics `rafHz`)
  'hud.frameRate': 'Frame rate',
  // src: no design copy; V1 (B1b diagnostics `moves`)
  'hud.moves': 'Pointer moves',
  // src: no design copy; V1 (B1b diagnostics `coalescedPerMove`)
  'hud.coalesced': 'Coalesced per move',
  // src: no design copy; V1 (B1b diagnostics `predictedPerMove`)
  'hud.predicted': 'Predicted per move',
  // src: no design copy; V1 (B1b diagnostics `moveMsP95`, `moveMsMax`)
  'hud.moveTime': 'Move time p95 / max',
  // src: no design copy; V1 (B1b diagnostics `wetMsP95`)
  'hud.wetTime': 'Wet ink p95',
  // src: no design copy; V1 (B1b diagnostics `tileMB`)
  'hud.tiles': 'Tile memory',
  // src: no design copy; V1 (B1b diagnostics `pen`)
  'hud.pen': 'Pen',
  // src: no design copy; V1 (B1b diagnostics `pen` is null)
  'hud.noPen': 'No pen input yet',
  // src: no design copy; V1
  'hud.hzValue': '{value} Hz',
  // src: no design copy; V1
  'hud.msPair': '{p95} / {max} ms',
  // src: no design copy; V1
  'hud.mbValue': '{value} MB',
  // src: no design copy; V1 (pressure, altitude, azimuth and twist of the last pen sample)
  'hud.penPose': 'pressure {pressure} · altitude {altitude}° · azimuth {azimuth}° · twist {twist}°',
  // src: no design copy; V1 (contact size in points)
  'hud.contactSize': '{w} × {h} pt',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §10 ("Show touch details": claim, size, timing, gesture)
  'hud.touchDetails': 'Touch details',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §10; V1 wording
  'hud.touchRow': '{type} {id} · {claim} · {size} · {duration} ms',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §10; V1 wording
  'hud.lastGesture': 'Last gesture: {gesture}',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (classifications); V1 wording
  'hud.claimPalm': 'palm',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2; V1 wording
  'hud.claimPen': 'pen',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2; V1 wording
  'hud.claimDraw': 'draw',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2; V1 wording
  'hud.claimScroll': 'scroll',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2; V1 wording
  'hud.claimNothing': 'ignored',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2; V1 wording
  'hud.claimGesture': 'gesture',
  // src: docs/design/mockups/shortcuts.html (tablist label)
  'shortcuts.tabsLabel': 'Help category',
  // src: docs/design/mockups/shortcuts.html (search field label)
  'shortcuts.filterLabel': 'Filter keyboard shortcuts',
  // src: docs/design/mockups/shortcuts.html (footer)
  'shortcuts.typingNote': 'Single-letter keys pause automatically while typing.',
  // src: no design copy; V1 (empty filter result)
  'shortcuts.noMatches': 'No shortcuts match “{query}”',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descTools': 'Pen / Highlighter / Eraser',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descToolsMore': 'Lasso / Shapes / Text box',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descPreviousTool': 'Switch back to previous tool',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descRadial': 'Open radial palette',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descWidth': 'Decrease / Increase width',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descPresets': 'Favorite presets 1–9',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descTextFormat': 'Bold / Italic / Underline',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descUndoRedo': 'Undo / Redo',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descClipboard': 'Cut / Copy / Paste',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descDuplicateDelete': 'Duplicate / Delete',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descZoom': 'Zoom in / out / Fit width',
  // src: docs/design/mockups/shortcuts.html; docs/PRD.md §6.3
  'shortcuts.descPages': 'Previous / Next page',
  // src: docs/design/screens/12-help-splash.md §1.1; docs/PRD.md §6.3
  'shortcuts.descMatches': 'Next / Previous match',
  // src: docs/design/screens/12-help-splash.md §1.1; docs/PRD.md §6.3
  'shortcuts.descFocus': 'Focus mode',
  // src: docs/design/screens/04-selection-objects.md (Arrow keys nudge selected objects 1 pt)
  'shortcuts.descNudge': 'Nudge 1 pt',
  // src: docs/design/screens/04-selection-objects.md (Shift + Arrow nudges 10 pt)
  'shortcuts.descNudgeFar': 'Nudge 10 pt',
  // src: docs/PRD.md §6.1
  'shortcuts.catTouch': 'Touch',
  // src: docs/PRD.md §6.2
  'shortcuts.catPencil': 'Apple Pencil',
  // src: docs/PRD.md §6.1
  'shortcuts.touchTap2': '2-finger tap',
  // src: docs/PRD.md §6.1
  'shortcuts.touchTap3': '3-finger tap',
  // src: docs/PRD.md §6.1
  'shortcuts.touchHold': '2- or 3-finger hold',
  // src: docs/PRD.md §6.1
  'shortcuts.touchHoldAction': 'Repeat undo or redo',
  // src: docs/PRD.md §6.1
  'shortcuts.touchPinch': '2-finger pinch',
  // src: docs/PRD.md §6.1
  'shortcuts.touchPinchAction': 'Zoom (a fast pinch-in fits the width)',
  // src: docs/PRD.md §6.1
  'shortcuts.touchDrag2': '2-finger drag',
  // src: docs/PRD.md §6.1
  'shortcuts.touchDrag2Action': 'Scroll the page',
  // src: docs/PRD.md §6.1
  'shortcuts.touchDrag1': '1-finger drag',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §3 (empty-canvas double-tap)
  'shortcuts.touchDoubleTap1': 'Double-tap empty paper',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §3 (fit width, or back to the previous zoom)
  'shortcuts.touchDoubleTap1Action': 'Zoom in or fit width',
  // src: docs/PRD.md §6.1 (P1, default Off)
  'shortcuts.touchTap4': '4-finger tap',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilScribble': 'Scribble over ink',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilScribbleAction': 'Erase it',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilHold': 'Draw and hold',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilHoldAction': 'Snap to a shape or straight line',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilHover': 'Hover (supported iPads)',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilHoverAction': 'Preview the nib or eraser',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilDoubleTap': 'Double-tap (Apple Pencil 2, Pro)',
  // src: docs/PRD.md §6.2
  'shortcuts.pencilSqueeze': 'Squeeze (Apple Pencil Pro)',
  // src: docs/design/mockups/shortcuts.html (Space keycap)
  'shortcuts.keySpace': 'Space',
  // src: no design copy; V1 (PageUp keycap; docs/PRD.md §6.3 names the key)
  'shortcuts.keyPageUp': 'Page Up',
  // src: no design copy; V1 (PageDown keycap; docs/PRD.md §6.3 names the key)
  'shortcuts.keyPageDown': 'Page Down',
  // src: docs/design/screens/11-settings.md §2.3 (Double option of the 2-finger tap)
  'shortcuts.touchDoubleTap2': '2-finger double-tap',
  // src: docs/design/screens/11-settings.md §2.3 (Double option of the 3-finger tap)
  'shortcuts.touchDoubleTap3': '3-finger double-tap',
  // endregion B12
  // region B10
  // src: docs/design/screens/07-search.md §2.1 · PRD SRCH-1
  'search.noMatches': '0 matches',
  // src: docs/design/screens/07-search.md §2.1 · PRD SRCH-1
  'search.prevMatch': 'Previous match',
  // src: docs/design/screens/07-search.md §2.1 · PRD SRCH-1
  'search.nextMatch': 'Next match',
  // src: docs/design/screens/07-search.md §2.1 · PRD SRCH-1
  'search.closeFind': 'Close find',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.convertNeedsModel':
    'Convert to text uses the on-device English handwriting model. Download it once to continue.',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.converting': 'Recognizing handwriting…',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.previewLabel': 'Recognized text',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.convertApply': 'Convert',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.convertFailed': 'The ink could not be converted. It is unchanged.',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.nothingToConvert': 'No handwriting was recognized in the selection.',
  // src: docs/design/screens/04-selection-objects.md (Convert to Text) · PRD SEL-3
  'recognition.convertDone': 'Converted to text',
  // endregion B10
  // region U2
  // src: docs/design/components.md §1.3
  'toolOptions.presetAdd': 'Save current pen as preset',
  // src: docs/design/components.md §1.3 (Kavin, 2026-12-08)
  'toolOptions.presetAddHighlighter': 'Save current highlighter as preset',
  // src: docs/design/components.md §1.3
  'toolOptions.presetAriaLabel': '{name}: {pen}, {color}, {width}',
  // src: docs/task-specs/reviews/U2-fix.md ruling 2
  'toolOptions.presetMoreDetail': '{pen} · {width}',
  // src: docs/design/components.md §1.3
  'toolOptions.presetCustomColor': 'custom color',
  // src: docs/task-specs/U2.md §2
  'toolOptions.presetSavedAnnounce': 'Saved as preset {n}',
  // src: docs/task-specs/U2.md §2
  'toolOptions.presetDuplicateAnnounce': 'Already saved as preset {n}',
  // endregion U2
  // region B3x
  // src: docs/task-specs/B3x.md §16
  'editor.toolPencil': 'Pencil',
  // src: docs/task-specs/B3x.md §16
  'editor.toolTape': 'Study Tape',
  // src: docs/task-specs/B3x.md §16
  'editor.tapeToggle': 'Reveal or hide tape',
  // src: docs/task-specs/B3x.md §16
  'editor.tapeRevealAll': 'Reveal all tape',
  // src: docs/task-specs/B3x.md §16
  'editor.tapeHideAll': 'Hide all tape',
  // src: docs/task-specs/B3x.md §16
  'editor.tapeRevealed': 'Tape revealed',
  // src: docs/task-specs/B3x.md §16
  'editor.tapeHidden': 'Tape hidden',
  // src: docs/task-specs/B3x.md §16
  'editor.tapeOptionsHint': 'Tap a strip to reveal or hide it.',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBox': 'Zoom box',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxClose': 'Close zoom box',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxNewLine': 'New line',
  // src: docs/task-specs/reviews/B3x-fix.md ruling 17
  'editor.zoomBoxPreviousLine': 'Previous line',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxBack': 'Move frame left',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxAdvance': 'Move frame right',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxMagnification': 'Magnification',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxAutoAdvance': 'Auto-advance',
  // src: docs/task-specs/B3x.md §16
  'editor.zoomBoxFrame': 'Writing frame',
  // src: docs/task-specs/B3x.md §16
  'selection.filterStudyTape': 'Study Tape',
  // endregion B3x
  // region B3e
  // src: docs/task-specs/B3e.md §10
  'editor.elements': 'Elements',
  // src: docs/task-specs/B3e.md §10
  'selection.addToElements': 'Add to Elements',
  // endregion B3e
  // region Q1
  // src: docs/task-specs/Q1.md §4
  'hud.cadence': 'Display cadence',
  // src: docs/task-specs/Q1.md §4
  'hud.frameTime': 'Frame time p50 / p95 / max',
  // src: docs/task-specs/Q1.md §4
  'hud.msTriple': '{p50} / {p95} / {max} ms',
  // src: docs/task-specs/Q1.md §4
  'hud.overBudget': 'Frames over 20 ms',
  // src: docs/task-specs/Q1.md §4
  'hud.ofLimit': '{value} / {limit}',
  // src: docs/task-specs/Q1.md §4
  'hud.prediction': 'Prediction',
  // src: docs/task-specs/Q1.md §4
  'hud.predictOn': 'on ({samples}/{ms} ms)',
  // src: docs/task-specs/Q1.md §4
  'hud.predictOff': 'off',
  // src: docs/task-specs/Q1.md §4
  'hud.pageDocs': 'Open page docs',
  // src: docs/task-specs/Q1.md §4
  'hud.penTilt': 'tilt X {x}° · Y {y}°',
  // endregion Q1
} as const;
