/**
 * English UI string catalog (`en-US`).
 * Every key from `docs/design/ia.md` §8 appears verbatim below.
 * Any key added beyond `ia.md` §8 MUST include a `// src: <doc> §<section>` comment on the line above
 * and live in its owning task's block below so parallel branches merge cleanly.
 */
export const en = {
  // --- docs/design/ia.md §8 catalog (verbatim) ---
  'brand.name': 'NotEnoughNotes',
  'brand.subtitle': 'Made by Kav1n',
  'a11y.skipToNotebooks': 'Skip to notebooks',
  'a11y.skipToPage': 'Skip to page',
  'nav.allNotebooks': 'All notebooks',
  'nav.starred': 'Starred',
  'nav.recent': 'Recent',
  'nav.trash': 'Trash',
  'nav.folders': 'Folders',
  'nav.tags': 'Tags',
  'nav.settings': 'Settings',
  'nav.backToLibrary': 'Back to Library',
  'nav.backToAllNotebooks': 'All notebooks',
  'library.searchPlaceholder': 'Search notebooks, handwriting, PDFs…',
  'library.newButton': 'New',
  'library.newNotebook': 'New notebook',
  'library.quickNote': 'Quick note',
  'library.newFolder': 'New folder',
  'library.importPdf': 'Import PDF',
  'library.importImages': 'Import images',
  'library.importNotebook': 'Import .nen notebook',
  'library.viewGrid': 'Grid view',
  'library.viewList': 'List view',
  'library.sortEdited': 'Last edited',
  'library.sortCreated': 'Date created',
  'library.sortTitle': 'Title (A–Z)',
  'library.select': 'Select',
  'library.selectedCount': '{count} selected',
  'library.selectEmptyHint': 'Select notebooks to move, tag, duplicate, or delete',
  'library.moveShort': 'Move',
  'library.tagShort': 'Tag',
  'library.exportShort': 'Export',
  'library.moveToFolder': 'Move to folder…',
  'library.folderCycleError': "A folder can't be moved inside itself",
  'library.editTags': 'Edit tags',
  'library.editTagsFor': 'Edit tags for {title}',
  'library.tagPlaceholder': 'Add a tag…',
  'library.addTag': 'Add tag',
  'library.duplicate': 'Duplicate',
  'library.rename': 'Rename',
  'library.renameTitle': 'Rename notebook',
  'library.renameFolderTitle': 'Rename folder',
  'library.deleteToTrash': 'Move to Trash',
  'library.deleteFolderTitle': 'Move "{folder}" and its {count} notebooks to Trash?',
  'library.deleteFolderTitleOne': 'Move "{folder}" and its 1 notebook to Trash?',
  'library.deleteFolderTitleEmpty': 'Move "{folder}" to Trash?',
  'library.deleteFolderBody':
    'The {count} notebooks inside will move to Trash, where you can restore them for 30 days.',
  'library.emptyFolderTitle': 'This folder is empty',
  'library.emptyFolderBody': 'Start a fresh notebook or import a PDF to begin writing.',
  'library.firstRunTitle': 'Start your first notebook',
  'library.firstRunBody':
    'Create a notebook on this iPad, or sign in to restore notebooks already in your Google Drive.',
  'library.emptySearchTitle': 'No matches for "{query}"',
  'library.emptySearchBody': 'Check spelling or clear tag filters to broaden your search.',
  'library.clearFilters': 'Clear filters',
  'library.trashTitle': 'Trash',
  'library.trashWindowTitle': '30-day recovery window',
  'library.trashNotice':
    "Items in Trash stay recoverable here for 30 days. Deleting now moves their Google Drive files to Google Drive's trash for 30 more days.",
  'library.trashEmptyTitle': 'Trash is empty',
  'library.trashEmptyBody': 'Deleted notebooks and folders stay recoverable here for 30 days.',
  'library.trashDaysLeft': '{days} days left',
  'library.restore': 'Restore',
  'library.restoredToFolder': 'Restored to {folder}',
  'library.restoredToLibrary': 'Restored to Library because its folder was deleted',
  'library.deleteNow': 'Delete now',
  'library.deleteNowTitle': 'Delete "{title}" permanently?',
  'library.deleteNowBody':
    "This removes it from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days.",
  'library.emptyTrash': 'Empty Trash',
  'library.emptyTrashConfirmTitle': 'Empty Trash permanently?',
  'library.emptyTrashConfirmBody':
    "This removes {count} items from this iPad and moves their Google Drive files to Google Drive's trash for 30 more days.",
  'library.badgeReadOnly': 'Update to edit',
  'library.badgeSyncUpdate': 'Update to sync',
  'library.badgeQuarantined': 'Sync issue',
  'library.recoveredBadge': 'Recovered',
  'library.recoveredNotebookTitle': 'Recovered {title}',
  'library.recoveredOrphanTitle': 'Recovered notebook',
  'library.recoveredRecordingTitle': 'Recovered recording – {date}',
  'library.recoveredBanner': 'Recovered from this iPad — your recent edits were kept safe.',
  'library.recoveredKeep': 'Keep',
  'library.moreMenu': 'Library options',
  'library.helpGestures': 'Gestures & shortcuts',
  'newNotebook.title': 'New notebook',
  'newNotebook.nameLabel': 'Title',
  'newNotebook.namePlaceholder': 'Organic Chemistry Notes',
  'newNotebook.coverLabel': 'Cover',
  'newNotebook.paperLabel': 'Paper',
  'newNotebook.templateLabel': 'Template',
  'newNotebook.sizeLabel': 'Page size',
  'newNotebook.folderLabel': 'Folder',
  'newNotebook.createCta': 'Create notebook',
  'paper.white': 'White',
  'paper.ivory': 'Ivory',
  'paper.mist': 'Mist',
  'paper.slate': 'Slate',
  'paper.oled': 'OLED',
  'template.lined': 'Lined',
  'template.grid': 'Grid',
  'template.dot': 'Dot',
  'template.blank': 'Blank',
  'template.cornell': 'Cornell',
  'template.isometric': 'Isometric',
  'template.music': 'Music',
  'template.planner': 'Planner',
  'pageSize.a4': 'A4',
  'pageSize.letter': 'Letter',
  'pageSize.widescreen': '16:9',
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
  'editor.pageIndicator': '{current} of {total}',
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
  'text.formatDone': 'Done',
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
  'search.filterAll': 'All ({count})',
  'search.filterNotebooks': 'Notebooks ({count})',
  'search.filterTextPdf': 'Typed & PDF ({count})',
  'search.filterHandwriting': 'Handwriting ({count})',
  'search.groupNotebooks': 'Notebooks',
  'search.groupTextPdf': 'Typed text & PDFs',
  'search.groupHandwriting': 'Handwriting',
  'search.indexing': 'Updating search index…',
  'search.hwrOptInPrompt':
    'Download the on-device English model (~60 MB) to search handwriting offline.',
  'search.inNotePlaceholder': 'Find in notebook…',
  'search.hitCount': '{current} of {total}',
  'sync.off': 'Sync is off',
  'sync.turnOn': 'Turn on sync',
  'sync.synced': 'Synced',
  'sync.syncedA11y': 'Synced, sync details',
  'sync.syncing': 'Syncing…',
  'sync.syncingA11y': 'Syncing…, sync details',
  'sync.offlineEmpty': 'Offline',
  'sync.offlineOne': 'Offline · 1 change saved on this iPad',
  'sync.offlineMany': 'Offline · {count} changes saved on this iPad',
  'sync.offlineA11y': 'Offline, sync details',
  'sync.reconnect': 'Reconnect Google Drive',
  'sync.reconnectShort': 'Reconnect',
  'sync.reconnectShortA11y': 'Reconnect, Google Drive',
  'sync.reconnectBannerTitle': 'Google Drive needs a quick reconnect',
  'sync.reconnectBannerBody':
    'All changes saved on this iPad. Keep writing — tap below when you are ready to back up again.',
  'sync.error': 'Sync needs attention',
  'sync.errorShort': 'Sync issue',
  'sync.errorShortA11y': 'Sync issue, sync needs attention, sync details',
  'sync.errorA11y': 'Sync needs attention, sync details',
  'sync.errorBody':
    "Your notes stay safe on this iPad. Google Drive couldn't finish backing up right now.",
  'sync.savedOnIpad': 'All changes saved on this iPad',
  'sync.backedUpAt': 'Backed up to Google Drive {time}',
  'sync.syncNow': 'Sync now',
  'sync.syncSettings': 'Sync settings',
  'sync.details': 'Details',
  'sync.viewPending': 'View pending',
  'sync.signOut': 'Sign out',
  'sync.signOutConfirmTitle': 'Sign out of Google Drive?',
  'sync.signOutConfirmBody': 'Your notes stay on this iPad. Sync stops until you sign in again.',
  'sync.exportPdfBackups': 'Export PDF backups',
  'sync.connectTitle': 'Sync with your Google Drive',
  'sync.connectLead':
    'Keep your notebooks backed up and synced across iPads using your own Google Drive — free, private, and ready whenever you are offline.',
  'sync.connectBulletOwnTitle': 'Your own NotEnoughNotes folder',
  'sync.connectBulletOwn': 'Stored in a visible NotEnoughNotes folder in your Google Drive.',
  'sync.connectBulletScopeTitle': 'Only files this app creates',
  'sync.connectBulletScope': 'Only accesses files this app creates — never your other Drive files.',
  'sync.connectBulletOfflineTitle': 'Works without a connection',
  'sync.connectBulletOffline':
    'Keeps every change on this iPad right away and merges cleanly when you are back online.',
  'sync.connectCta': 'Connect Google Drive',
  'sync.connectSkip': 'Not now — keep on this iPad',
  'sync.restoreFromDrive': 'Restore from Google Drive',
  'sync.panelTitle': 'Google Drive sync',
  'sync.accountMergeHeading': 'Switch Google account?',
  'sync.accountMergeTitle': "Merge this iPad's notes into {email}'s Google Drive?",
  'sync.accountMergeBody': 'Nothing is deleted. Choosing Cancel keeps sync turned off.',
  'sync.accountMergeCta': 'Merge',
  'sync.missingPermissionHeading': 'Folder permission needed',
  'sync.missingPermissionTitle': 'NotEnoughNotes needs access to its own Drive folder',
  'sync.missingPermissionBody':
    'It can only see files NotEnoughNotes creates, never the rest of your Drive.',
  'sync.tryAgain': 'Try again',
  'sync.retryNow': 'Retry now',
  'sync.driveFullBadge': 'Storage full',
  'sync.driveFullTitle': 'Your Google Drive is full',
  'sync.driveFullBody':
    'Your notes stay safe on this iPad. Free up space in Google Drive so backups can resume.',
  'sync.driveFullCta': 'Manage Google Drive storage',
  'sync.folderTrashed': "Your NotEnoughNotes folder is in Google Drive's trash",
  'sync.folderDeleted': 'Your NotEnoughNotes folder was deleted from Google Drive',
  'sync.folderRestore': 'Restore it',
  'sync.folderUseNew': 'Use a new folder',
  'sync.updateRequired': 'Update NotEnoughNotes to sync',
  'sync.notebookUpdateRequired': 'Update NotEnoughNotes to sync this notebook',
  'sync.quarantinedTitle': 'Part of "{title}" couldn\'t sync cleanly',
  'sync.quarantinedBody': 'Nothing on this iPad was lost. NotEnoughNotes will retry automatically.',
  'sync.movedToTrashToast': '{title} was moved to Trash on another device',
  'sync.versionsTitle': 'Version history',
  'sync.versionsOnIpad': 'On this iPad',
  'sync.versionsOnDrive': 'On Google Drive',
  'sync.restoreAsCopy': 'Restore as copy',
  'blob.downloading': 'Downloading…',
  'blob.availableOnline': 'Available when online',
  'blob.notUploadedYet': 'Not uploaded yet from {device}',
  'state.cantSaveTitle': "Changes aren't saving to this iPad",
  'state.cantSaveBody': 'Your recent edits are still in memory. Export a copy before closing.',
  'state.exportFromMemory': 'Export notebook',
  'state.exportPdf': 'Export PDF',
  'state.retry': 'Retry',
  'state.manageStorage': 'Manage storage',
  'state.storageAlmostFull': 'iPad storage is almost full ({free} left)',
  'state.storageFullTitle': 'iPad storage is full',
  'state.storageFullBody':
    'NotEnoughNotes never deletes your notes to make room. Free space on this iPad, empty Trash, or export a notebook.',
  'state.readOnlyBanner': 'Update NotEnoughNotes to edit this notebook',
  'state.readOnlyBody':
    'This notebook uses a newer format. You can still read, search, and export it here.',
  'state.checkUpdate': 'Check for update',
  'state.anotherTabUpdated': 'NotEnoughNotes was updated in another tab',
  'state.anotherTabUpdatedBody': 'Reload this tab so your notes stay up to date.',
  'state.updateReady': 'Update ready',
  'state.updateReadyBody': "Reload whenever you're ready. All changes are saved on this iPad.",
  'state.reload': 'Reload',
  'state.later': 'Later',
  'state.pdfPasswordTitle': 'Enter PDF password',
  'state.pdfPasswordNote': 'Kept in memory for this session only — never stored or synced.',
  'state.importError': 'Couldn\'t import "{filename}" — the file appears damaged or unsupported.',
  'state.chooseAnotherFile': 'Choose another file',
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
  'onboarding.welcomeTitle': 'Welcome to NotEnoughNotes',
  'onboarding.skipCta': 'Skip & start writing',
  'onboarding.progress': '{done} of 5 done',
  'onboarding.ex1Title': 'Write your name with Apple Pencil',
  'onboarding.ex1Passed': 'Pen strokes work ✓',
  'onboarding.ex1Pressure': 'Pressure active',
  'onboarding.ex2Title': '2-finger tap Undo · 3-finger tap Redo',
  'onboarding.ex2Hint': 'Or tap Undo / Redo in the floating capsule above (⌘Z / ⇧⌘Z).',
  'onboarding.ex2TryUndo': 'Try Undo button',
  'onboarding.ex3Title': 'Scratch over a mistake to erase it',
  'onboarding.ex3Hint': 'No tool switch needed — scratch back and forth over ink with any pen.',
  'onboarding.ex4Title': 'Draw a rough circle and pause briefly',
  'onboarding.ex4Hint':
    'Hold your tip still for half a second to snap clean lines, rectangles, and circles — or use the Shapes tool.',
  'onboarding.ex5Title': 'Pinch open to read the tiny secret note',
  'onboarding.ex5Hint':
    '1 finger scrolls smoothly while Apple Pencil draws; 2 fingers pinch smoothly up to 800%.',
  'onboarding.ex5ZoomBtn': 'Zoom in with button',
  'onboarding.tipUndo': 'Tip: 2-finger tap anywhere to Undo',
  'onboarding.tipShortcuts': 'Tip: Press ⌘/ anytime for keyboard shortcuts',
  'onboarding.tipFingerDraw': 'Drawing with your finger? Turn on Draw with finger',
  'onboarding.tipRadial': 'Tip: Press R or open More for the radial quick palette',
  'onboarding.tipFocus': 'Tip: Tap Focus mode (or press ⌘.) to hide the toolbar while writing',
  'onboarding.tipPreviousTool':
    'Tip: Tap Switch back to previous tool (or press X) to jump between two tools',
  'onboarding.installTitle': 'Add to your Home Screen',
  'onboarding.installBenefitStorageTitle': 'Protects your notes on this iPad:',
  'onboarding.installBenefitFullTitle': 'Full-screen paper:',
  'onboarding.installBody':
    'Installing gives you full-screen writing without browser bars and helps protect your local notebooks from being cleared by Safari.',
  'onboarding.installStep1': "1. Tap the Share icon in Safari's top bar",
  'onboarding.installStep2': '2. Tap "Add to Home Screen"',
  'onboarding.remindLater': 'Remind later',
  'onboarding.dontShowAgain': "Don't show again",
  'settings.title': 'Settings',
  'settings.general': 'General & appearance',
  'settings.pencil': 'Pencil & touch',
  'settings.gestures': 'Gestures',
  'settings.toolbar': 'Toolbar & presets',
  'settings.syncStorage': 'Sync & storage',
  'settings.recognition': 'Handwriting search',
  'settings.help': 'Gestures & shortcuts',
  'settings.about': 'About',
  'settings.optSingle': 'Single',
  'settings.optDouble': 'Double',
  'settings.optOff': 'Off',
  'settings.optMenu': 'Menu',
  'settings.optRadial': 'Radial',
  'settings.themeLabel': 'Appearance',
  'settings.reduceTransparency': 'Reduce transparency',
  'settings.handednessLabel': 'Writing hand',
  'settings.handednessRight': 'Right-handed',
  'settings.handednessLeft': 'Left-handed',
  'settings.oneFingerLabel': 'One-finger drag on canvas',
  'settings.oneFingerScroll': 'Scroll (recommended)',
  'settings.oneFingerDraw': 'Draw',
  'settings.oneFingerNothing': 'Nothing',
  'settings.testPadTitle': 'Live gesture test pad',
  'settings.testPadHint': 'Changes above apply here right away — try tapping or sketching below',
  'settings.clearPad': 'Clear pad',
  'settings.resetDefaults': 'Reset gestures to defaults',
  'settings.ipadStorageTitle': 'iPad storage',
  'settings.savedOnHomeScreen': 'Saved on your Home Screen',
  'settings.storageProtected': 'Protected',
  'settings.storageProtectedSub': "Your iPad won't clear your notes automatically.",
  'settings.storageMayClear': 'May be cleared',
  'settings.storageMayClearSub':
    "Safari may clear browser data if you don't open this site for 7 days or when storage is low.",
  'settings.requestProtection': 'Request protection',
  'settings.libraryBackupTitle': 'Library backup (.nenbackup)',
  'settings.libraryBackupSub':
    'Save or restore an archive of all notebooks, folders, tags, and audio',
  'settings.backupImport': 'Import',
  'settings.backupExport': 'Export',
  'settings.hwrTitle': 'English handwriting model',
  'settings.hwrPrivacyNote':
    '~60 MB download · Runs on this iPad. Your handwriting never leaves your device.',
  'settings.hwrDownload': 'Download (~60 MB)',
  'settings.hwrDownloading': 'Downloading English handwriting model · {done} of {total} MB',
  'settings.hwrRecognizing': 'Recognizing handwriting · {done} of {total} pages',
  'settings.hwrRemove': 'Remove handwriting model',
  'settings.reopenWelcome': 'Reopen Welcome notebook',
  'settings.licenses': 'Open-source credits',
  'settings.aboutTagline':
    'Calm handwriting & PDF notes that work without a connection and back up to your own Google Drive. Free, private, and built for Apple Pencil.',
  'shortcuts.title': 'Gestures & shortcuts',
  'shortcuts.tabKeyboard': 'Keyboard',
  'shortcuts.tabTouchPencil': 'Touch & Pencil',
  'shortcuts.catTools': 'Writing tools',
  'shortcuts.catSizePresets': 'Size & presets',
  'shortcuts.catTextFormat': 'Text formatting (focused box)',
  'shortcuts.catHistoryClipboard': 'History & clipboard',
  'shortcuts.catZoomPages': 'Zoom & pages',
  'shortcuts.catSearchWindow': 'Search & window',
  'shortcuts.searchPlaceholder': 'Filter shortcuts…',
  'shortcuts.reservedNote': 'System shortcuts ⌘W, ⌘T, ⌘Q, and ⌘H remain reserved by iPadOS.',
  'common.cancel': 'Cancel',
  'common.done': 'Done',
  'common.close': 'Close',
  'common.save': 'Save',
  'common.delete': 'Delete',
  'common.dismiss': 'Dismiss',

  // --- U1 additions (every key carries a // src: provenance comment) ---
  // src: docs/design/ia.md §5
  'a11y.skipToContent': 'Skip to content',
  // src: docs/design/ia.md §5
  'a11y.libraryNav': 'Library navigation',
  // src: docs/design/ia.md §5
  'a11y.notebooksMain': 'Notebooks',
  // src: docs/design/ia.md §5
  'a11y.documentControls': 'Document controls',
  // src: docs/design/ia.md §5
  'a11y.notebookCanvas': 'Notebook canvas',
  // src: docs/design/components.md §3.5
  'a11y.clearSearch': 'Clear search',
  // src: docs/design/components.md §3.4
  'a11y.stepperDecrease': 'Decrease',
  // src: docs/design/components.md §3.4
  'a11y.stepperIncrease': 'Increase',
  // src: docs/design/ia.md §4.2
  'a11y.loading': 'Loading…',
  // src: docs/design/components.md §2.3
  'a11y.menuControls': 'Additional options',
  // src: docs/design/screens/12-help-splash.md §2
  'splash.openingA11y': 'Opening NotEnoughNotes',
  // src: docs/design/screens/12-help-splash.md §2
  'splash.openingLibrary': 'Opening library…',
  // src: docs/ARCHITECTURE.md §8
  'save.saved': 'Saved',
  // src: docs/ARCHITECTURE.md §8
  'save.saving': 'Saving…',
  // src: docs/ARCHITECTURE.md §8
  'save.error': "Can't save",
  // src: docs/design/ia.md §7
  'save.savedOnIpad': 'Saved on this iPad',
  // src: docs/design/toolbar-rows.json
  'sync.offlineOneA11y': 'Offline · 1 change saved on this iPad, sync details',
  // src: docs/design/toolbar-rows.json
  'sync.offlineManyA11y': 'Offline · {count} changes saved on this iPad, sync details',
  // src: docs/design/ia.md §4.1
  'sync.announceOfflineEmpty': 'Offline.',
  // src: docs/design/ia.md §4.1
  'sync.announceOfflineOne': 'Offline. 1 change saved on this iPad.',
  // src: docs/design/ia.md §4.1
  'sync.announceOfflineMany': 'Offline. {count} changes saved on this iPad.',
  // src: docs/design/ia.md §4.1
  'sync.announceReconnect':
    'Reconnect Google Drive to resume backup. Your notes stay saved on this iPad.',
  // src: docs/design/ia.md §4.1
  'sync.announceError': 'Sync needs attention. Open sync details for actions.',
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
  // src: docs/task-specs/U1.md §9
  'library.emptyShellBody': 'Your notebooks live on this iPad.',

  // --- Per-task owner blocks (add keys only inside your task's block) ---
  // region B1b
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
  // src: docs/adr/0002-app-architecture-and-ink-engine.md §4
  'editor.notFound': 'Notebook not found',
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
  // endregion B1b
  // region B2w
  // src: docs/task-specs/B2w.md §1
  'state.storageUnavailableTitle': "NotEnoughNotes can't open local storage",
  // src: docs/task-specs/B2w.md §1
  'state.storageUnavailableBody':
    'Browser storage is blocked or unavailable in this window. Turn off Private Browsing or check browser settings, then reload.',
  // endregion B2w
  // region B3
  // src: docs/task-specs/B3.md §13
  'editor.toggleEraser': 'Toggle eraser',
  // src: docs/task-specs/B3.md §13
  'editor.toolOptions': 'Tool options',
  // src: docs/task-specs/B3.md §13
  'editor.colorPalette': 'Color palette',
  // src: docs/task-specs/B3.md §13
  'editor.applyPreset': 'Apply preset {n}',
  // src: docs/task-specs/B3.md §13
  'editor.nextPreset': 'Next preset or color',
  // src: docs/task-specs/B3.md §13
  'editor.widthDecrease': 'Decrease stroke width',
  // src: docs/task-specs/B3.md §13
  'editor.widthIncrease': 'Increase stroke width',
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
  // src: docs/design/screens/03-tool-options.md §3.1
  'editor.radialClose': 'Close radial palette',
  // src: docs/design/screens/02-editor.md §3.3
  'editor.puckCorner': 'Focus puck corner',
  // src: docs/task-specs/B3.md §18
  'editor.puckCornerAuto': 'Automatic',
  // src: docs/design/screens/02-editor.md §3.3
  'editor.puckCornerTopLeft': 'Top left',
  // src: docs/design/screens/02-editor.md §3.3
  'editor.puckCornerTopRight': 'Top right',
  // src: docs/design/screens/02-editor.md §3.3
  'editor.puckCornerBottomLeft': 'Bottom left',
  // src: docs/design/screens/02-editor.md §3.3
  'editor.puckCornerBottomRight': 'Bottom right',
  // src: docs/design/screens/11-settings.md §2.2
  'settings.hoverPreview': 'Apple Pencil hover preview',
  // src: docs/design/screens/11-settings.md §2.4
  'settings.defaultDock': 'Default dock',
  // src: docs/design/screens/11-settings.md §2.4
  'settings.visibleTools': 'Visible toolbar tools',
  // src: docs/task-specs/B3.md §17
  'settings.radialPalette': 'Radial palette',
  // src: docs/task-specs/B3.md §18
  'settings.radialSlot': 'Slot {n}',
  // src: docs/task-specs/B3.md §17
  'settings.radialReset': 'Reset to defaults',
  // src: docs/task-specs/B3.md §18
  'settings.radialUnavailable': '{label} (unavailable)',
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
  // endregion B3
  // region B3s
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
  // src: docs/task-specs/B3s.md §11 (no design copy; V1 to confirm)
  'editor.contextMenu': 'Canvas menu',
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
  // src: docs/design/screens/03-tool-options.md §3.2
  'editor.insertTextBox': 'Insert text box',
  // src: docs/design/screens/03-tool-options.md §3.2
  'editor.insertImage': 'Insert image',
  // src: docs/task-specs/reviews/B3s-fix.md ruling 7 (WCAG 2.5.7 vertex prompt; no design copy yet; V1 to confirm)
  'selection.vertexPrompt': 'Tap where the point should go',
  // endregion B3s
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
  // region B4
  // endregion B4
  // region B5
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
  // endregion B5
  // region B6
  // endregion B6
  // region B7
  // endregion B7
  // region B8
  // endregion B8
  // region B9
  // src: PRD §5.1 LIB-5
  'library.quickNoteTitle': 'Quick note – {date}',
  // src: docs/design/screens/01-library.md §4.1
  'library.optionsFor': 'Options for {title}',
  // src: docs/design/screens/01-library.md §4.1
  'library.star': 'Star',
  // src: docs/design/screens/01-library.md §4.1
  'library.unstar': 'Unstar',
  // src: docs/design/screens/01-library.md §4.1
  'library.pageCount': '{count} pages',
  // src: docs/design/screens/01-library.md §4.1
  'library.pageCountOne': '1 page',
  // src: docs/design/screens/01-library.md §4.1
  'library.notebookCount': '{count} notebooks',
  // src: docs/design/screens/01-library.md §4.1
  'library.trashDaysLeftOne': '1 day left',
  // src: docs/design/screens/01-library.md §4.1
  'library.trashLessThanDay': 'Less than a day left',
  // src: docs/design/screens/01-library.md §4.1
  'library.sortAsc': 'Ascending',
  // src: docs/design/screens/01-library.md §4.1
  'library.sortDesc': 'Descending',
  // src: docs/design/screens/01-library.md §4.1
  'library.newFolderTitle': 'New folder',
  // src: docs/design/screens/01-library.md §4.1
  'library.folderNameLabel': 'Folder name',
  // src: docs/design/screens/01-library.md §4.1
  'library.folderNamePlaceholder': 'Folder name',
  // src: docs/design/screens/01-library.md §4.1
  'library.createFolder': 'Create folder',
  // src: docs/design/screens/01-library.md §4.1
  'library.moveToRoot': 'All notebooks',
  // src: docs/design/screens/01-library.md §4.1
  'library.duplicateSuffix': '{title} copy',
  // src: docs/design/screens/01-library.md §5
  'library.coverPage1': 'Show Page 1 Preview',
  // src: docs/design/screens/01-library.md §4.1
  'library.openSidebar': 'Open sidebar',
  // src: docs/design/screens/01-library.md §4.1
  'library.closeSidebar': 'Close sidebar',
  // src: docs/design/screens/01-library.md §4.1
  'library.navLabel': 'Library navigation',
  // src: docs/design/screens/01-library.md §4.1
  'library.mainLabel': 'Notebooks',
  // src: docs/design/screens/01-library.md §4.1
  'library.breadcrumbLabel': 'Folder path',
  // src: docs/design/screens/01-library.md §4.1
  'library.removeTagFilter': 'Clear tag filter',
  // src: docs/design/screens/01-library.md §4.1
  'library.deleteNowA11y': 'Delete now, {title}',
  // src: docs/design/screens/01-library.md §4.1
  'library.restoreA11y': 'Restore {title}',
  // src: docs/design/screens/01-library.md §5
  'library.coverLavender': 'Lavender',
  // src: docs/design/screens/01-library.md §5
  'library.coverObsidian': 'Obsidian',
  // src: docs/design/screens/01-library.md §5
  'library.coverTeal': 'Deep Teal',
  // src: docs/design/screens/01-library.md §5
  'library.coverIvory': 'Warm Ivory',
  // src: docs/design/screens/01-library.md §5
  'library.coverForest': 'Forest Green',
  // src: docs/design/screens/01-library.md §5
  'library.coverCrimson': 'Crimson',
  // src: docs/design/screens/01-library.md §4.1
  'library.emptyStarredTitle': 'No starred notebooks',
  // src: docs/design/screens/01-library.md §4.1
  'library.emptyStarredBody': 'Star a notebook from its options to find it here.',
  // src: docs/design/screens/01-library.md §4.1
  'library.emptyRecentTitle': 'No recent notebooks',
  // src: docs/design/screens/01-library.md §4.1
  'library.emptyRecentBody': 'Notebooks you open on this iPad appear here.',
  // src: docs/design/screens/01-library.md §4.1
  'library.emptyTagTitle': 'No notebooks with this tag',
  // src: docs/design/screens/01-library.md §4.1
  'library.emptyTagBody': 'Add this tag to a notebook to find it here.',
  // src: docs/design/screens/01-library.md §4.1
  'library.deleteFolderBodyOne': 'The folder and its notebook can be restored for 30 days.',
  // src: docs/design/screens/01-library.md §4.1
  'library.deleteFolderBodyEmpty': 'The folder can be restored for 30 days.',
  // src: docs/design/screens/01-library.md §4.1
  'library.searchResults': '{count} results',
  // src: docs/design/screens/01-library.md §4.1
  'library.searchResultOne': '1 result',
  // src: docs/design/screens/01-library.md §4.1
  'library.sortLabel': 'Sort',
  // src: docs/design/screens/01-library.md §4.1
  'library.untitled': 'Untitled',
  // src: docs/design/screens/01-library.md §4.1
  'library.operationFailed': 'Couldn’t complete the library action. Try again.',
  // src: docs/design/screens/01-library.md §4.1
  'library.pageMeta': '{pages} · {edited}',
  // src: docs/design/screens/01-library.md §4.1
  'library.extraTags': '+{count}',
  // src: docs/design/screens/01-library.md §4.1
  'library.readOnlyLibrary': 'Update NotEnoughNotes to edit your library',
  // src: docs/design/screens/01-library.md §4.1
  'library.moveFolder': 'Move folder {folder}',
  // src: docs/design/screens/07-search.md §1
  'library.searchLabel': 'Search notebooks',
  // src: docs/design/screens/01-library.md §4.2
  'library.removeTag': '#{tag}, remove tag',
  // src: docs/design/screens/01-library.md §4.3
  'library.emptyFolderNoImport': 'Start a fresh notebook to begin writing.',
  // src: docs/design/screens/01-library.md §2
  'library.viewGroupLabel': 'View',
  // src: docs/design/screens/01-library.md §2
  'library.actionsGroupLabel': 'Actions',
  // endregion B9
  // region B9b
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewsHeading': 'Smart Views',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.newSmartView': 'New smart view',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.editSmartView': 'Edit filter',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.editSmartViewEllipsis': 'Edit filter…',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.renameSmartViewTitle': 'Rename smart view',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.renameSmartViewEllipsis': 'Rename…',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.deleteSmartViewTitle': 'Delete smart view?',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.deleteSmartViewEllipsis': 'Delete…',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.deleteSmartViewBody':
    '"{name}" will be deleted. Notebooks matching this Smart View will not be deleted.',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewMenuA11y': 'Smart view options for {name}',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewMissingTitle': 'Smart view not found',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewMissingBody': 'This smart view may have been deleted on another device.',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDeletedTag': 'Deleted tag',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewNameLabel': 'Name',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewNamePlaceholder': 'e.g. Exam Prep',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewTagsLabel': 'Tags',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewTagModeLabel': 'Tag match',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewTagModeAny': 'Any',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewTagModeAll': 'All',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewNoTagsHint': 'Create a tag on any notebook to filter by #tags.',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewStarredLabel': 'Starred',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewStarredAny': 'Any',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewStarredOnly': 'Starred only',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewUnstarredOnly': 'Unstarred only',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateFieldLabel': 'Date',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateAny': 'Any time',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateEdited': 'Last edited',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateCreated': 'Created',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDatePresetLabel': 'Range',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateToday': 'Today',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateLast7d': 'Last 7 days',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateLast30d': 'Last 30 days',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateCustom': 'Custom',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateFrom': 'From',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateTo': 'To',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewDateRangeError': 'Start date must be on or before end date.',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewMatchCountOne': '1 notebook matches',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewMatchCount': '{count} notebooks match',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.smartViewPredicateRequired': 'Choose at least one filter condition to save.',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.emptySmartViewTitle': 'No matching notebooks',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.emptySmartViewBody': 'No notebooks match this Smart View filter right now.',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.undoCreateSmartView': 'Create smart view',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.undoUpdateSmartView': 'Update smart view',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.undoRenameSmartView': 'Rename smart view',
  // src: docs/design/screens/01-library.md §3 · PRD LIB-5
  'library.undoDeleteSmartView': 'Delete smart view',
  // endregion B9b
  // region B10
  // endregion B10
  // region B11
  // endregion B11
  // region B11w
  // endregion B11w
  // region B11v
  // endregion B11v
  // region B12
  // src: docs/adr/0006-input-gestures-platform-bridge.md §3 (2/3-finger hold HUD "Undo ×3")
  'editor.undoRepeatHud': 'Undo ×{count}',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §3 (2/3-finger hold HUD)
  'editor.redoRepeatHud': 'Redo ×{count}',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §5 (Space held); docs/design/mockups/shortcuts.html
  'editor.panHold': 'Hold to pan page',
  // src: no design copy; V1 (history label of a scribble erase, read as "Undid scribble erase")
  'editor.scribbleEraseLabel': 'scribble erase',
  // src: docs/design/screens/11-settings.md §2.2
  'settings.oneFingerFootnote': 'Two fingers always scroll and zoom regardless of this setting.',
  // src: docs/design/screens/11-settings.md §2.2 (USB-C Pencil note)
  'settings.usbcPencilNote':
    'When a Pencil reports no pressure, like Apple Pencil (USB-C), line width follows your writing speed automatically.',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.touchHistoryHeading': 'Touch history gestures',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.canvasGesturesHeading': 'Canvas & pen gestures',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.tap2UndoLabel': '2-finger tap to undo',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.tap3RedoLabel': '3-finger tap to redo',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.holdRepeatLabel': 'Hold to repeat undo and redo',
  // src: docs/PRD.md §6.1 (2/3-finger hold "600 ms delay", customizable "Delay / Off")
  'settings.holdDelayLabel': 'Hold delay',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.longPressLabel': '1-finger long-press',
  // src: docs/design/mockups/settings.html (Gestures pane, 1-finger long-press row)
  'settings.longPressSub': 'Ignored automatically while Apple Pencil is writing',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.longPressContext': 'Context menu',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.scribbleEraseLabel': 'Scribble to erase',
  // src: docs/design/mockups/settings.html (Gestures pane, Scribble-to-erase row)
  'settings.scribbleEraseSub': 'Scratch back and forth over strokes with any pen',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.holdSnapLabel': 'Draw & hold shape snap',
  // src: docs/design/mockups/settings.html (Gestures pane, Draw & hold shape snap row)
  'settings.holdSnapSub': 'Pause briefly at stroke end to snap lines, circles, and polygons',
  // src: docs/design/screens/11-settings.md §2.3 ("hold delay selector")
  'settings.snapDelayLabel': 'Shape hold delay',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.pinchSnapLabel': 'Fast pinch-in fits width',
  // src: docs/design/screens/11-settings.md §2.3
  'settings.tap4FocusLabel': '4-finger stationary tap for Focus mode',
  // src: docs/design/mockups/settings.html (Gestures pane, 4-finger tap row; "(default Off)" dropped)
  'settings.tap4FocusSub': 'Stationary tap only — never interferes with iPadOS swipes',
  // src: no design copy; V1 (announced after Reset gestures to defaults)
  'settings.resetDone': 'Gestures reset to defaults',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §10 (Test Pad)
  'settings.showTouchDetails': 'Show touch details',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §8, §10
  'settings.edgeProtectionLabel': 'Edge protection',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §8 (Off / Bottom / All edges)
  'settings.edgeProtectionBottom': 'Bottom',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §8 (Off / Bottom / All edges)
  'settings.edgeProtectionAll': 'All edges',
  // src: no design copy; V1 (what edge protection does, native shell only per ADR-0006 §8)
  'settings.edgeProtectionHint':
    'System swipes from these edges need a second swipe while you write.',
  // src: docs/PRD.md INK-9; docs/adr/0006-input-gestures-platform-bridge.md §10
  'settings.diagnosticsHud': 'Diagnostics HUD',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §10 ("Palm thresholds (advanced, with Test Pad)")
  'settings.palmHeading': 'Palm rejection (advanced)',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmContactSize': 'Contact size',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmPenLockout': 'Pen lockout',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmGrazing': 'Grazing buffer',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmPenArrival': 'Pen arrival',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmCancelShort': 'Cancelled strokes',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmCorner': 'Corner swipes',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmEdgeGuard': 'Edge guard',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §2 (rule table)
  'settings.palmHandover': 'Draw-mode handover',
  // src: no design copy; V1 (slider value in milliseconds)
  'settings.msValue': '{value} ms',
  // src: no design copy; V1 (slider value in points)
  'settings.ptValue': '{value} pt',
  // src: no design copy; V1 (docs/task-specs/B12.md item 7 "Advanced group")
  'settings.advancedHeading': 'Advanced',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §4 (Pencil double-tap)
  'settings.pencilDoubleTapLabel': 'Pencil double-tap',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §4 (Pencil squeeze)
  'settings.pencilSqueezeLabel': 'Pencil squeeze',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §4 (`system`: the iPadOS preferred action)
  'settings.pencilSystem': 'System setting',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §4 (`eraserToggle`)
  'settings.pencilEraserToggle': 'Switch to eraser',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §4 (`previousTool`)
  'settings.pencilPreviousTool': 'Previous tool',
  // src: docs/adr/0006-input-gestures-platform-bridge.md §4 (`colorPalette`)
  'settings.pencilColorPalette': 'Color palette',
  // src: docs/PRD.md §6.2 (WebKit gap: 1-tap Previous Tool and long-press Radial Palette)
  'settings.pencilWebNote':
    'Safari can’t detect Pencil double-tap or squeeze. Use the Previous tool button, and long-press it for the radial palette.',
  // src: docs/design/screens/11-settings.md §2.3 (Test Pad chip strip)
  'settings.chipUndo2': '2-Finger Undo',
  // src: docs/design/screens/11-settings.md §2.3 (Test Pad chip strip)
  'settings.chipRedo3': '3-Finger Redo',
  // src: docs/design/screens/11-settings.md §2.3 (Test Pad chip strip)
  'settings.chipScribbleErase': 'Scribble Erase',
  // src: docs/design/screens/11-settings.md §2.3 (Test Pad chip strip)
  'settings.chipHoldShape': 'Hold Shape',
  // src: docs/design/screens/11-settings.md §2.3 (Test Pad chip strip)
  'settings.chipScroll1': '1-Finger Scroll',
  // src: no design copy; V1 (docs/task-specs/B12.md J8 `longPress1` chip)
  'settings.chipLongPress1': 'Long-Press',
  // src: no design copy; V1 (docs/task-specs/B12.md J8 `palm` chip)
  'settings.chipPalm': 'Palm Ignored',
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
  // src: docs/PRD.md §6.3 ("Find"; title of `find.open`)
  'shortcuts.actionFind': 'Find',
  // src: docs/PRD.md §6.3 ("Sidebar"; title of `view.sidebarToggle`); V1 wording
  'shortcuts.actionSidebar': 'Show or hide sidebar',
  // src: docs/design/screens/11-settings.md §2.3 (Double option of the 2-finger tap)
  'shortcuts.touchDoubleTap2': '2-finger double-tap',
  // src: docs/design/screens/11-settings.md §2.3 (Double option of the 3-finger tap)
  'shortcuts.touchDoubleTap3': '3-finger double-tap',
  // endregion B12
  // region B13
  // endregion B13
  // region B14
  // src: docs/design/screens/10-onboarding.md §4 (storage protection reason; ia.md §8 has only the lead-in)
  'onboarding.installBenefitStorageBody':
    "Safari can clear a website's saved data after a long time away. The Home Screen app is much less likely to lose it.",
  // src: docs/design/screens/10-onboarding.md §4 (full-screen reason; ia.md §8 has only the lead-in)
  'onboarding.installBenefitFullBody': 'No browser bars, so the page gets all of the screen.',
  // endregion B14
} as const;

export type StringKey = keyof typeof en;
