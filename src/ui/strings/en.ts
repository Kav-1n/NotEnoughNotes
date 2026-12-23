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
  'library.searchPlaceholder': 'Notes, ink, PDFs…',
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
  'library.emptyTrashConfirmBodyOne':
    "This removes 1 item from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days.",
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
  'editor.pageIndicator': '{current} of {total}',
  'text.formatDone': 'Done',
  'search.filterAll': 'All ({count})',
  'search.filterNotebooks': 'Notebooks ({count})',
  'search.filterTextPdf': 'Typed & PDF ({count})',
  'search.filterHandwriting': 'Handwriting ({count})',
  'search.groupNotebooks': 'Notebooks',
  'search.groupTextPdf': 'Typed text & PDFs',
  'search.groupHandwriting': 'Handwriting',
  'search.indexing': 'Updating search index…',
  'search.hwrOptInPrompt':
    'Download the on-device English model ({size}) to search handwriting offline.',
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
  'state.importNotSaved':
    'Couldn\'t import "{filename}" — it couldn\'t be saved on this iPad. Try again.',
  'state.importNotLoaded':
    'Couldn\'t import "{filename}" — part of the app didn\'t load. Try again, or reload NotEnoughNotes.',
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
  'onboarding.ex4Title': 'Draw a big circle and pause briefly',
  'onboarding.ex4Hint':
    'Hold your tip still for half a second to snap clean lines, rectangles, and circles drawn bigger than your writing — or use the Shapes tool.',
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
    '{size} download · Runs on this iPad. Your handwriting never leaves your device.',
  'settings.hwrDownload': 'Download ({size})',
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
  // src: docs/design/ia.md §8
  'a11y.skipToContent': 'Skip to content',
  // src: docs/design/ia.md §8
  'a11y.libraryNav': 'Library navigation',
  // src: docs/design/ia.md §8
  'a11y.notebooksMain': 'Notebooks',
  // src: docs/design/ia.md §8
  'a11y.documentControls': 'Document controls',
  // src: docs/design/ia.md §8
  'a11y.notebookCanvas': 'Notebook canvas',
  // src: docs/design/ia.md §8
  'a11y.notifications': 'Notifications',
  // src: docs/design/ia.md §8
  'a11y.clearSearch': 'Clear search',
  // src: docs/design/ia.md §8
  'a11y.stepperDecrease': 'Decrease',
  // src: docs/design/ia.md §8
  'a11y.stepperIncrease': 'Increase',
  // src: docs/design/ia.md §8
  'a11y.loading': 'Loading…',
  // src: docs/design/ia.md §8
  'a11y.menuControls': 'Additional options',
  // src: docs/design/ia.md §8
  'splash.openingA11y': 'Opening NotEnoughNotes',
  // src: docs/design/ia.md §8
  'splash.openingLibrary': 'Opening library…',
  // src: docs/design/ia.md §8
  'save.saved': 'Saved',
  // src: docs/design/ia.md §8
  'save.saving': 'Saving…',
  // src: docs/design/ia.md §8
  'save.error': "Can't save",
  // src: docs/design/ia.md §8
  'save.savedOnIpad': 'Saved on this iPad',
  // src: docs/design/ia.md §8
  'sync.offlineOneA11y': 'Offline · 1 change saved on this iPad, sync details',
  // src: docs/design/ia.md §8
  'sync.offlineManyA11y': 'Offline · {count} changes saved on this iPad, sync details',
  // src: docs/design/ia.md §8
  'sync.announceOfflineEmpty': 'Offline.',
  // src: docs/design/ia.md §8
  'sync.announceOfflineOne': 'Offline. 1 change saved on this iPad.',
  // src: docs/design/ia.md §8
  'sync.announceOfflineMany': 'Offline. {count} changes saved on this iPad.',
  // src: docs/design/ia.md §8
  'sync.announceReconnect':
    'Reconnect Google Drive to resume backup. Your notes stay saved on this iPad.',
  // src: docs/design/ia.md §8
  'sync.announceError': 'Sync needs attention. Open sync details for actions.',
  // src: docs/design/ia.md §8
  'library.emptyShellBody': 'Your notebooks live on this iPad.',

  // --- Per-task owner blocks (add keys only inside your task's block) ---
  // region B1b
  // src: docs/design/ia.md §8
  'editor.notFound': 'Notebook not found',
  // endregion B1b
  // region B2w
  // src: docs/design/ia.md §8
  'state.storageUnavailableTitle': "NotEnoughNotes can't open local storage",
  // src: docs/design/ia.md §8
  'state.storageUnavailableBody':
    'Browser storage is blocked or unavailable in this window. Turn off Private Browsing or check browser settings, then reload.',
  // endregion B2w
  // region B3
  // src: docs/design/ia.md §8
  'editor.toggleEraser': 'Toggle eraser',
  // src: docs/design/ia.md §8
  'editor.toolOptions': 'Tool options',
  // src: docs/design/ia.md §8
  'editor.colorPalette': 'Color palette',
  // src: docs/design/ia.md §8
  'editor.applyPreset': 'Apply preset {n}',
  // src: docs/design/ia.md §8
  'editor.nextPreset': 'Next preset or color',
  // src: docs/design/ia.md §8
  'editor.widthDecrease': 'Decrease stroke width',
  // src: docs/design/ia.md §8
  'editor.widthIncrease': 'Increase stroke width',
  // src: docs/design/ia.md §8
  'toolOptions.clearPage': 'Clear page',
  // src: docs/design/ia.md §8
  'toolOptions.highlighterTitle': 'Highlighter options',
  // src: docs/design/ia.md §8
  'toolOptions.eraserTitle': 'Eraser options',
  // src: docs/design/ia.md §8
  'toolOptions.shapesTitle': 'Shapes options',
  // src: docs/design/ia.md §8
  'toolOptions.penType': 'Pen type',
  // src: docs/design/ia.md §8
  'toolOptions.nibAuto': 'Auto (tilt/barrel roll)',
  // src: docs/design/ia.md §8
  'toolOptions.eraserSize': 'Eraser size',
  // src: docs/design/ia.md §8
  'toolOptions.usbcPressure': 'Velocity width active for USB-C Pencil',
  // src: docs/design/ia.md §8
  'toolOptions.drawsBehindInk': 'Draws behind ink',
  // src: docs/design/ia.md §8
  'toolOptions.hexLabel': 'Hex color',
  // src: docs/design/ia.md §8
  'toolOptions.pipette': 'Pick color from page',
  // src: docs/design/ia.md §8
  'toolOptions.shapeHoldSnap': 'Hold to snap with any pen',
  // src: docs/design/ia.md §8
  'toolOptions.shapeAngleLock': 'Snap angle lock',
  // src: docs/design/ia.md §8
  'toolOptions.clearPageConfirmTitle': 'Clear this page?',
  // src: docs/design/ia.md §8
  'toolOptions.clearPageConfirmBody':
    'Removes all strokes and items from this page. You can undo this.',
  // src: docs/design/ia.md §8
  'toolOptions.widthValue': '{value} points',
  // src: docs/design/ia.md §8
  'toolOptions.presetLabel': 'Preset {n}',
  // src: docs/design/ia.md §8
  'toolOptions.presetUpdate': 'Update from current',
  // src: docs/design/ia.md §8
  'toolOptions.presetRename': 'Rename',
  // src: docs/design/ia.md §8
  'toolOptions.presetRemove': 'Remove',
  // src: docs/design/ia.md §8
  'editor.radialClose': 'Close radial palette',
  // src: docs/design/ia.md §8
  'editor.puckCorner': 'Focus puck corner',
  // src: docs/design/ia.md §8
  'editor.puckCornerAuto': 'Automatic',
  // src: docs/design/ia.md §8
  'editor.puckCornerTopLeft': 'Top left',
  // src: docs/design/ia.md §8
  'editor.puckCornerTopRight': 'Top right',
  // src: docs/design/ia.md §8
  'editor.puckCornerBottomLeft': 'Bottom left',
  // src: docs/design/ia.md §8
  'editor.puckCornerBottomRight': 'Bottom right',
  // src: docs/design/ia.md §8
  'settings.hoverPreview': 'Apple Pencil hover preview',
  // src: docs/design/ia.md §8
  'settings.defaultDock': 'Default dock',
  // src: docs/design/ia.md §8
  'settings.visibleTools': 'Visible toolbar tools',
  // src: docs/design/ia.md §8
  'settings.radialPalette': 'Radial palette',
  // src: docs/design/ia.md §8
  'settings.radialSlot': 'Slot {n}',
  // src: docs/design/ia.md §8
  'settings.radialReset': 'Reset to defaults',
  // src: docs/design/ia.md §8
  'settings.radialUnavailable': '{label} (unavailable)',
  // src: docs/design/ia.md §8
  'toolOptions.eraseLabel': 'Erase',
  // src: docs/design/ia.md §8
  'toolOptions.shapeLabel': 'Shape',
  // src: docs/design/ia.md §8
  'toolOptions.moveUp': 'Move up',
  // src: docs/design/ia.md §8
  'toolOptions.moveDown': 'Move down',
  // src: docs/design/ia.md §8
  'toolOptions.addCustomColor': 'Save custom color',
  // src: docs/design/ia.md §8
  'toolOptions.colorSquare': 'Lightness and chroma',
  // src: docs/design/ia.md §8
  'toolOptions.colorHue': 'Hue',
  // src: docs/design/ia.md §8
  'toolOptions.strokePreview': 'Stroke preview',
  // endregion B3
  // region B3s
  // src: docs/design/ia.md §8
  'selection.paste': 'Paste',
  // src: docs/design/ia.md §8
  'selection.selectAll': 'Select all',
  // src: docs/design/ia.md §8
  'selection.cancel': 'Cancel selection gesture',
  // src: docs/design/ia.md §8
  'selection.clear': 'Clear selection',
  // src: docs/design/ia.md §8
  'selection.select': 'Select',
  // src: docs/design/ia.md §8
  'selection.nudge': 'Nudge',
  // src: docs/design/ia.md §8
  'selection.moveHere': 'Move here',
  // src: docs/design/ia.md §8
  'selection.rotateLeft': 'Rotate left 90°',
  // src: docs/design/ia.md §8
  'selection.rotateRight': 'Rotate right 90°',
  // src: docs/design/ia.md §8
  'selection.size': 'Size',
  // src: docs/design/ia.md §8
  'selection.sizeValue': '{value}%',
  // src: docs/design/ia.md §8
  'selection.widthValue': '{value} pt',
  // src: docs/design/ia.md §8
  'editor.contextMenu': 'Canvas menu',
  // src: docs/design/ia.md §8
  'selection.editShape': 'Edit shape',
  // src: docs/design/ia.md §8
  'selection.shapeEditFailed': "Couldn't edit that shape",
  // src: docs/design/ia.md §8
  'selection.nodeLabel': 'Shape point {index}',
  // src: docs/design/ia.md §8
  'selection.more': 'More selection actions',
  // src: docs/design/ia.md §8
  'selection.region': 'Selection',
  // src: docs/design/ia.md §8
  'selection.barLabel': 'Selection actions',
  // src: docs/design/ia.md §8
  'selection.convertToTextLabel': 'Text',
  // src: docs/design/ia.md §8
  'selection.moveToPageTitle': 'Move to page',
  // src: docs/design/ia.md §8
  'selection.page': 'Page',
  // src: docs/design/ia.md §8
  'selection.moveToPageConfirm': 'Move',
  // src: docs/design/ia.md §8
  'selection.degrees': '{value}°',
  // src: docs/design/ia.md §8
  'selection.cleared': 'Selection cleared',
  // src: docs/design/ia.md §8
  'selection.moveHerePrompt': 'Tap where the selection should go',
  // src: docs/design/ia.md §8
  'selection.pasteSkipped': 'Some items could not be pasted into this notebook',
  // src: docs/design/ia.md §8
  'selection.pasteFailed': "Couldn't paste",
  // src: docs/design/ia.md §8
  'selection.nothingToPaste': 'Nothing to paste',
  // src: docs/design/ia.md §8
  'toolOptions.lassoTitle': 'Lasso',
  // src: docs/design/ia.md §8
  'toolOptions.lassoDescription': 'Draw around ink, text, or images to transform or convert',
  // src: docs/design/ia.md §8
  'toolOptions.lassoHandwriting': 'Handwriting',
  // src: docs/design/ia.md §8
  'toolOptions.lassoTypedText': 'Typed text',
  // src: docs/design/ia.md §8
  'toolOptions.lassoImages': 'Images',
  // src: docs/design/ia.md §8
  'editor.insertTextBox': 'Insert text box',
  // src: docs/design/ia.md §8
  'editor.insertImage': 'Insert image',
  // src: docs/design/ia.md §8
  'selection.vertexPrompt': 'Tap where the point should go',
  // endregion B3s
  // region B3x
  // endregion B3x
  // region B3e
  // endregion B3e
  // region B4
  // Library-side B4 keys only; editor-only B4 keys live in src/ui/strings/editor.ts (Ruling 2).
  // src: docs/design/ia.md §8
  'pageSize.a5': 'A5',
  // src: docs/design/ia.md §8
  'pageSize.square': 'Square',
  // src: docs/design/ia.md §8
  'pages.tabCustom': 'Custom',
  // src: docs/design/ia.md §8
  'pages.customTemplateMissingFallback':
    'Custom template was unavailable. Using Lined paper instead.',
  // endregion B4
  // region B5
  // src: docs/design/ia.md §8
  'text.formatBar': 'Text formatting',
  // src: docs/design/ia.md §8
  'text.bold': 'Bold',
  // src: docs/design/ia.md §8
  'text.italic': 'Italic',
  // src: docs/design/ia.md §8
  'text.underline': 'Underline',
  // src: docs/design/ia.md §8
  'text.strike': 'Strikethrough',
  // src: docs/design/ia.md §8
  'text.blockStyle': 'Text style',
  // src: docs/design/ia.md §8
  'text.heading1': 'Heading 1',
  // src: docs/design/ia.md §8
  'text.heading2': 'Heading 2',
  // src: docs/design/ia.md §8
  'text.heading3': 'Heading 3',
  // src: docs/design/ia.md §8
  'text.body': 'Body',
  // src: docs/design/ia.md §8
  'text.listBullet': 'Bulleted list',
  // src: docs/design/ia.md §8
  'text.listNumbered': 'Numbered list',
  // src: docs/design/ia.md §8
  'text.listCheck': 'Checklist',
  // src: docs/design/ia.md §8
  'text.face': 'Font',
  // src: docs/design/ia.md §8
  'text.faceInter': 'Inter',
  // src: docs/design/ia.md §8
  'text.faceNewsreader': 'Newsreader',
  // src: docs/design/ia.md §8
  'text.faceMono': 'JetBrains Mono',
  // src: docs/design/ia.md §8
  'text.faceHand': 'Patrick Hand',
  // src: docs/design/ia.md §8
  'text.size': 'Text size',
  // src: docs/design/ia.md §8
  'text.sizeDecrease': 'Smaller text',
  // src: docs/design/ia.md §8
  'text.sizeIncrease': 'Larger text',
  // src: docs/design/ia.md §8
  'text.color': 'Text colour',
  // src: docs/design/ia.md §8
  'text.insertBox': 'Insert text box',
  // src: docs/design/ia.md §8
  'text.linkOpen': 'Open link',
  // src: docs/design/ia.md §8
  'text.linkPrompt': 'Open this link?',
  // src: docs/design/ia.md §8
  'text.moveHandle': 'Move text box',
  // src: docs/design/ia.md §8
  'text.resizeStart': 'Resize text box from the left',
  // src: docs/design/ia.md §8
  'text.resizeEnd': 'Resize text box from the right',
  // src: docs/design/ia.md §8
  'text.handleArmed': 'Handle selected. Tap where to place it.',
  // src: docs/design/ia.md §8
  'text.deletedElsewhere': 'This text box was deleted on another device.',
  // src: docs/design/ia.md §8
  'text.cannotEdit': "This text box was made by a newer version and can't be edited here.",
  // src: docs/design/ia.md §8
  'toolOptions.textFont': 'Font Family',
  // src: docs/design/ia.md §8
  'toolOptions.textSize': 'Default Size',
  // src: docs/design/ia.md §8
  'toolOptions.textColor': 'Default Color',
  // src: docs/design/ia.md §8
  'toolOptions.textWidthMode': 'Width',
  // src: docs/design/ia.md §8
  'toolOptions.textAutoWidth': 'Auto-width',
  // src: docs/design/ia.md §8
  'toolOptions.textFixedWidth': 'Fixed-width',
  // endregion B5
  // region B6
  // endregion B6
  // region B7
  // endregion B7
  // region B8
  // endregion B8
  // region B9
  // src: docs/design/ia.md §8
  'library.quickNoteTitle': 'Quick note – {date}',
  // src: docs/design/ia.md §8
  'library.optionsFor': 'Options for {title}',
  // src: docs/design/ia.md §8
  'library.star': 'Star',
  // src: docs/design/ia.md §8
  'library.unstar': 'Unstar',
  // src: docs/design/ia.md §8
  'library.pageCount': '{count} pages',
  // src: docs/design/ia.md §8
  'library.pageCountOne': '1 page',
  // src: docs/design/ia.md §8
  'library.notebookCount': '{count} notebooks',
  // src: docs/design/ia.md §8
  'library.notebookCountOne': '1 notebook',
  // src: docs/design/ia.md §8
  'library.trashDaysLeftOne': '1 day left',
  // src: docs/design/ia.md §8
  'library.trashLessThanDay': 'Less than a day left',
  // src: docs/design/ia.md §8
  'library.sortAsc': 'Ascending',
  // src: docs/design/ia.md §8
  'library.sortDesc': 'Descending',
  // src: docs/design/ia.md §8
  'library.newFolderTitle': 'New folder',
  // src: docs/design/ia.md §8
  'library.folderNameLabel': 'Folder name',
  // src: docs/design/ia.md §8
  'library.folderNamePlaceholder': 'Folder name',
  // src: docs/design/ia.md §8
  'library.createFolder': 'Create folder',
  // src: docs/design/ia.md §8
  'library.moveToRoot': 'All notebooks',
  // src: docs/design/ia.md §8
  'library.duplicateSuffix': '{title} copy',
  // src: docs/design/ia.md §8
  'library.coverPage1': 'Show Page 1 Preview',
  // src: docs/design/ia.md §8
  'library.openSidebar': 'Open sidebar',
  // src: docs/design/ia.md §8
  'library.closeSidebar': 'Close sidebar',
  // src: docs/design/ia.md §8
  'library.navLabel': 'Library navigation',
  // src: docs/design/ia.md §8
  'library.mainLabel': 'Notebooks',
  // src: docs/design/ia.md §8
  'library.breadcrumbLabel': 'Folder path',
  // src: docs/design/ia.md §8
  'library.removeTagFilter': 'Clear tag filter',
  // src: docs/design/ia.md §8
  'library.deleteNowA11y': 'Delete now, {title}',
  // src: docs/design/ia.md §8
  'library.restoreA11y': 'Restore {title}',
  // src: docs/design/ia.md §8
  'library.coverLavender': 'Lavender',
  // src: docs/design/ia.md §8
  'library.coverObsidian': 'Obsidian',
  // src: docs/design/ia.md §8
  'library.coverTeal': 'Deep Teal',
  // src: docs/design/ia.md §8
  'library.coverIvory': 'Warm Ivory',
  // src: docs/design/ia.md §8
  'library.coverForest': 'Forest Green',
  // src: docs/design/ia.md §8
  'library.coverCrimson': 'Crimson',
  // src: docs/design/ia.md §8
  'library.emptyStarredTitle': 'No starred notebooks',
  // src: docs/design/ia.md §8
  'library.emptyStarredBody': 'Star a notebook from its options to find it here.',
  // src: docs/design/ia.md §8
  'library.emptyRecentTitle': 'No recent notebooks',
  // src: docs/design/ia.md §8
  'library.emptyRecentBody': 'Notebooks you open on this iPad appear here.',
  // src: docs/design/ia.md §8
  'library.emptyTagTitle': 'No notebooks with this tag',
  // src: docs/design/ia.md §8
  'library.emptyTagBody': 'Add this tag to a notebook to find it here.',
  // src: docs/design/ia.md §8
  'library.deleteFolderBodyOne': 'The folder and its notebook can be restored for 30 days.',
  // src: docs/design/ia.md §8
  'library.deleteFolderBodyEmpty': 'The folder can be restored for 30 days.',
  // src: docs/design/ia.md §8
  'library.searchResults': '{count} results',
  // src: docs/design/ia.md §8
  'library.searchResultOne': '1 result',
  // src: docs/design/ia.md §8
  'library.sortLabel': 'Sort',
  // src: docs/design/ia.md §8
  'library.untitled': 'Untitled',
  // src: docs/design/ia.md §8
  'library.operationFailed': 'Couldn’t complete the library action. Try again.',
  // src: docs/design/ia.md §8
  'library.pageMeta': '{pages} · {edited}',
  // src: docs/design/ia.md §8
  'library.extraTags': '+{count}',
  // src: docs/design/ia.md §8
  'library.readOnlyLibrary': 'Update NotEnoughNotes to edit your library',
  // src: docs/design/ia.md §8
  'library.moveFolder': 'Move folder {folder}',
  // src: docs/design/ia.md §8
  'library.searchLabel': 'Search notebooks',
  // src: docs/design/ia.md §8
  'library.removeTag': '#{tag}, remove tag',
  // src: docs/design/ia.md §8
  'library.emptyFolderNoImport': 'Start a fresh notebook to begin writing.',
  // src: docs/design/ia.md §8
  'library.viewGroupLabel': 'View',
  // src: docs/design/ia.md §8
  'library.actionsGroupLabel': 'Actions',
  // endregion B9
  // region B9b
  // src: docs/design/ia.md §8
  'library.smartViewsHeading': 'Smart Views',
  // src: docs/design/ia.md §8
  'library.newSmartView': 'New smart view',
  // src: docs/design/ia.md §8
  'library.editSmartView': 'Edit filter',
  // src: docs/design/ia.md §8
  'library.editSmartViewEllipsis': 'Edit filter…',
  // src: docs/design/ia.md §8
  'library.renameSmartViewTitle': 'Rename smart view',
  // src: docs/design/ia.md §8
  'library.renameSmartViewEllipsis': 'Rename…',
  // src: docs/design/ia.md §8
  'library.deleteSmartViewTitle': 'Delete smart view?',
  // src: docs/design/ia.md §8
  'library.deleteSmartViewEllipsis': 'Delete…',
  // src: docs/design/ia.md §8
  'library.deleteSmartViewBody':
    '"{name}" will be deleted. Notebooks matching this Smart View will not be deleted.',
  // src: docs/design/ia.md §8
  'library.smartViewMenuA11y': 'Smart view options for {name}',
  // src: docs/design/ia.md §8
  'library.smartViewMissingTitle': 'Smart view not found',
  // src: docs/design/ia.md §8
  'library.smartViewMissingBody': 'This smart view may have been deleted on another device.',
  // src: docs/design/ia.md §8
  'library.smartViewDeletedTag': 'Deleted tag',
  // src: docs/design/ia.md §8
  'library.smartViewNameLabel': 'Name',
  // src: docs/design/ia.md §8
  'library.smartViewNamePlaceholder': 'e.g. Exam Prep',
  // src: docs/design/ia.md §8
  'library.smartViewTagsLabel': 'Tags',
  // src: docs/design/ia.md §8
  'library.smartViewTagModeLabel': 'Tag match',
  // src: docs/design/ia.md §8
  'library.smartViewTagModeAny': 'Any',
  // src: docs/design/ia.md §8
  'library.smartViewTagModeAll': 'All',
  // src: docs/design/ia.md §8
  'library.smartViewNoTagsHint': 'Create a tag on any notebook to filter by #tags.',
  // src: docs/design/ia.md §8
  'library.smartViewStarredLabel': 'Starred',
  // src: docs/design/ia.md §8
  'library.smartViewStarredAny': 'Any',
  // src: docs/design/ia.md §8
  'library.smartViewStarredOnly': 'Starred only',
  // src: docs/design/ia.md §8
  'library.smartViewUnstarredOnly': 'Unstarred only',
  // src: docs/design/ia.md §8
  'library.smartViewDateFieldLabel': 'Date',
  // src: docs/design/ia.md §8
  'library.smartViewDateAny': 'Any time',
  // src: docs/design/ia.md §8
  'library.smartViewDateEdited': 'Last edited',
  // src: docs/design/ia.md §8
  'library.smartViewDateCreated': 'Created',
  // src: docs/design/ia.md §8
  'library.smartViewDatePresetLabel': 'Range',
  // src: docs/design/ia.md §8
  'library.smartViewDateToday': 'Today',
  // src: docs/design/ia.md §8
  'library.smartViewDateLast7d': 'Last 7 days',
  // src: docs/design/ia.md §8
  'library.smartViewDateLast30d': 'Last 30 days',
  // src: docs/design/ia.md §8
  'library.smartViewDateCustom': 'Custom',
  // src: docs/design/ia.md §8
  'library.smartViewDateFrom': 'From',
  // src: docs/design/ia.md §8
  'library.smartViewDateTo': 'To',
  // src: docs/design/ia.md §8
  'library.smartViewDateRangeError': 'Start date must be on or before end date.',
  // src: docs/design/ia.md §8
  'library.smartViewMatchCountOne': '1 notebook matches',
  // src: docs/design/ia.md §8
  'library.smartViewMatchCount': '{count} notebooks match',
  // src: docs/design/ia.md §8
  'library.smartViewPredicateRequired': 'Choose at least one filter condition to save.',
  // src: docs/design/ia.md §8
  'library.emptySmartViewTitle': 'No matching notebooks',
  // src: docs/design/ia.md §8
  'library.emptySmartViewBody': 'No notebooks match this Smart View filter right now.',
  // src: docs/design/ia.md §8
  'library.undoCreateSmartView': 'Create smart view',
  // src: docs/design/ia.md §8
  'library.undoUpdateSmartView': 'Update smart view',
  // src: docs/design/ia.md §8
  'library.undoRenameSmartView': 'Rename smart view',
  // src: docs/design/ia.md §8
  'library.undoDeleteSmartView': 'Delete smart view',
  // endregion B9b
  // region B10
  // src: docs/design/ia.md §8
  'search.pageBadge': 'Page {page}',
  // src: docs/design/ia.md §8
  'search.sourceTyped': 'Typed',
  // src: docs/design/ia.md §8
  'search.sourcePdf': 'PDF',
  // src: docs/design/ia.md §8
  'search.sourceHandwriting': 'Handwriting',
  // src: docs/design/ia.md §8
  'search.filterLabel': 'Show matches from',
  // src: docs/design/ia.md §8
  'search.partialMatches': 'No result has every word. Showing partial matches.',
  // src: docs/design/ia.md §8
  'search.emptyHwrHint': 'Download the handwriting model to include handwritten notes in search.',
  // src: docs/design/ia.md §8
  'search.resultsAnnounce': '{count} matches found across {notebooks} notebooks',
  // src: docs/design/ia.md §8
  'search.resultsAnnounceOne': '1 match found in 1 notebook',
  // src: docs/design/ia.md §8
  'search.resultsAnnounceOneNotebook': '{count} matches found in 1 notebook',
  // src: docs/design/ia.md §8
  'settings.hwrInstalled': 'Installed · {size} on this iPad',
  // src: docs/design/ia.md §8
  'settings.hwrRetry': 'Try again',
  // src: docs/design/ia.md §8
  'recognition.downloadFailed': 'The handwriting model could not be downloaded. Nothing was saved.',
  // src: docs/design/ia.md §8
  'recognition.downloadOffline': 'You are offline. Connect to the internet to download the model.',
  // src: docs/design/ia.md §8
  'recognition.modelMissing':
    'The handwriting model is no longer on this iPad. Download it again to keep recognizing.',
  // src: docs/design/ia.md §8
  'recognition.removeTitle': 'Remove handwriting model?',
  // src: docs/design/ia.md §8
  'recognition.removeBody':
    'Handwriting will no longer be searchable or convertible until you download the model again. Your ink stays as it is.',
  // src: docs/design/ia.md §8
  'recognition.removeFailed': 'The handwriting model could not be fully removed. Try again.',
  // endregion B10
  // region B11
  // endregion B11
  // region B11w
  // The sync strings only lazy chunks render are in src/app/sync/strings.ts, registered with registerStrings()
  // (B11w-fix ruling 1). This one stays because U1's showToast takes a typed StringKey.
  // src: docs/design/ia.md §8
  'sync.signInOffline': "You're offline. Sign in to Google Drive once you're connected.",
  // endregion B11w
  // region B11v
  // Version history and backup strings that only lazy chunks render are in src/app/sync/versions/strings.ts,
  // registered with registerStrings(). These are toasts: U1's showToast takes a typed StringKey.
  // src: docs/design/ia.md §8
  'sync.versionRestored': 'Restored as “{title}”',
  // src: docs/design/ia.md §8
  'sync.openRestored': 'Open',
  // src: docs/design/ia.md §8
  'sync.versionRestoreFailed': "Couldn't restore this version. Your notebooks are unchanged.",
  // src: docs/design/ia.md §8
  'settings.backupSaved': 'Saved {filename}',
  // src: docs/design/ia.md §8
  'settings.backupTooLarge':
    'Your library is over the 512 MB backup limit. Export notebooks one at a time as .nen files, or turn on sync.',
  // src: docs/design/ia.md §8
  'settings.backupTooManyFiles':
    'Your library has too many files for one backup. Export notebooks one at a time as .nen files, or turn on sync.',
  // src: docs/design/ia.md §8
  'settings.backupExportFailed': "Couldn't export the backup. Nothing was saved.",
  // src: docs/design/ia.md §8
  'settings.backupImportedOne': 'Imported 1 notebook.',
  // src: docs/design/ia.md §8
  'settings.backupImportedMany': 'Imported {count} notebooks.',
  // src: docs/design/ia.md §8
  'settings.backupImportPartial':
    'Imported {count} of {total} notebooks before the import stopped.',
  // src: docs/design/ia.md §8
  'settings.backupImportCancelled': 'Import cancelled. No notebooks were imported.',
  // endregion B11v
  // region B12
  // src: docs/design/ia.md §8
  'settings.oneFingerFootnote': 'Two fingers always scroll and zoom regardless of this setting.',
  // src: docs/design/ia.md §8
  'settings.usbcPencilNote':
    'When a Pencil reports no pressure, like Apple Pencil (USB-C), line width follows your writing speed automatically.',
  // src: docs/design/ia.md §8
  'settings.touchHistoryHeading': 'Touch history gestures',
  // src: docs/design/ia.md §8
  'settings.canvasGesturesHeading': 'Canvas & pen gestures',
  // src: docs/design/ia.md §8
  'settings.tap2UndoLabel': '2-finger tap to undo',
  // src: docs/design/ia.md §8
  'settings.tap3RedoLabel': '3-finger tap to redo',
  // src: docs/design/ia.md §8
  'settings.holdRepeatLabel': 'Hold to repeat undo and redo',
  // src: docs/design/ia.md §8
  'settings.holdDelayLabel': 'Hold delay',
  // src: docs/design/ia.md §8
  'settings.longPressLabel': '1-finger long-press',
  // src: docs/design/ia.md §8
  'settings.longPressSub': 'Ignored automatically while Apple Pencil is writing',
  // src: docs/design/ia.md §8
  'settings.longPressContext': 'Context menu',
  // src: docs/design/ia.md §8
  'settings.scribbleEraseLabel': 'Scribble to erase',
  // src: docs/design/ia.md §8
  'settings.scribbleEraseSub': 'Scratch back and forth over strokes with any pen',
  // src: docs/design/ia.md §8
  'settings.holdSnapLabel': 'Draw & hold shape snap',
  // src: docs/design/ia.md §8
  'settings.holdSnapSub': 'Pause briefly at stroke end to snap lines, circles, and polygons',
  // src: docs/design/ia.md §8
  'settings.snapDelayLabel': 'Shape hold delay',
  // src: docs/design/ia.md §8
  'settings.pinchSnapLabel': 'Fast pinch-in fits width',
  // src: docs/design/ia.md §8
  'settings.tap4FocusLabel': '4-finger stationary tap for Focus mode',
  // src: docs/design/ia.md §8
  'settings.tap4FocusSub': 'Stationary tap only — never interferes with iPadOS swipes',
  // src: docs/design/ia.md §8
  'settings.resetDone': 'Gestures reset to defaults',
  // src: docs/design/ia.md §8
  'settings.showTouchDetails': 'Show touch details',
  // src: docs/design/ia.md §8
  'settings.edgeProtectionLabel': 'Edge protection',
  // src: docs/design/ia.md §8
  'settings.edgeProtectionBottom': 'Bottom',
  // src: docs/design/ia.md §8
  'settings.edgeProtectionAll': 'All edges',
  // src: docs/design/ia.md §8
  'settings.edgeProtectionHint':
    'System swipes from these edges need a second swipe while you write.',
  // src: docs/design/ia.md §8
  'settings.diagnosticsHud': 'Diagnostics HUD',
  // src: docs/design/ia.md §8
  'settings.palmHeading': 'Palm rejection (advanced)',
  // src: docs/design/ia.md §8
  'settings.palmContactSize': 'Contact size',
  // src: owner-approved copy (Kavin, 2026-12-10); docs/adr/0006-input-gestures-platform-bridge.md §2 (HF4d pen window)
  'settings.palmContactSizeHint':
    'Touches wider than this count as your resting hand while Apple Pencil is on or near the screen, for 1.5 seconds after it lifts, and always when One-finger drag is set to Draw. At other times, flat fingers up to 112 pt can still scroll and zoom, but never tap, select or edit.',
  // src: docs/design/ia.md §8
  'settings.palmPenLockout': 'Pen lockout',
  // src: docs/design/ia.md §8
  'settings.palmGrazing': 'Grazing buffer',
  // src: docs/design/ia.md §8
  'settings.palmPenArrival': 'Pen arrival',
  // src: docs/design/ia.md §8
  'settings.palmCancelShort': 'Cancelled strokes',
  // src: docs/design/ia.md §8
  'settings.palmCorner': 'Corner swipes',
  // src: docs/design/ia.md §8
  'settings.palmEdgeGuard': 'Edge guard',
  // src: docs/design/ia.md §8
  'settings.palmHandover': 'Draw-mode handover',
  // src: docs/design/ia.md §8
  'settings.msValue': '{value} ms',
  // src: docs/design/ia.md §8
  'settings.ptValue': '{value} pt',
  // src: docs/design/ia.md §8
  'settings.advancedHeading': 'Advanced',
  // src: docs/design/ia.md §8
  'settings.pencilDoubleTapLabel': 'Pencil double-tap',
  // src: docs/design/ia.md §8
  'settings.pencilSqueezeLabel': 'Pencil squeeze',
  // src: docs/design/ia.md §8
  'settings.pencilSystem': 'System setting',
  // src: docs/design/ia.md §8
  'settings.pencilEraserToggle': 'Switch to eraser',
  // src: docs/design/ia.md §8
  'settings.pencilPreviousTool': 'Previous tool',
  // src: docs/design/ia.md §8
  'settings.pencilColorPalette': 'Color palette',
  // src: docs/design/ia.md §8
  'settings.pencilWebNote':
    'Safari can’t detect Pencil double-tap or squeeze. Use the Previous tool button, and long-press it for the radial palette.',
  // src: docs/design/ia.md §8
  'settings.chipUndo2': '2-Finger Undo',
  // src: docs/design/ia.md §8
  'settings.chipRedo3': '3-Finger Redo',
  // src: docs/design/ia.md §8
  'settings.chipScribbleErase': 'Scribble Erase',
  // src: docs/design/ia.md §8
  'settings.chipHoldShape': 'Hold Shape',
  // src: docs/design/ia.md §8
  'settings.chipScroll1': '1-Finger Scroll',
  // src: docs/design/ia.md §8
  'settings.chipLongPress1': 'Long-Press',
  // src: docs/design/ia.md §8
  'settings.chipPalm': 'Palm Ignored',
  // src: docs/design/ia.md §8
  'shortcuts.actionFind': 'Find',
  // src: docs/design/ia.md §8
  'shortcuts.actionSidebar': 'Show or hide sidebar',
  // endregion B12
  // region B13
  // endregion B13
  // region B14
  // src: docs/design/ia.md §8
  'onboarding.installBenefitStorageBody':
    "Safari can clear a website's saved data after a long time away. The Home Screen app is much less likely to lose it.",
  // src: docs/design/ia.md §8
  'onboarding.installBenefitFullBody': 'No browser bars, so the page gets all of the screen.',
  // endregion B14
  // region Q1
  // src: docs/design/ia.md §8
  'settings.diagnosticsPrediction': 'Stroke prediction',
  // Coordinator ruling 3 of 2026-12-09: the switch applies only while the Diagnostics HUD is on. V1 wording.
  // src: docs/design/ia.md §8
  'settings.diagnosticsPredictionHint':
    'Draws a short predicted tail ahead of the Pencil so ink keeps up with fast strokes. This switch applies only while the Diagnostics HUD is on.',
  // src: docs/design/ia.md §8
  'settings.diagnosticsExportTrace': 'Export ink trace',
  // endregion Q1

  // region Q2
  // src: docs/design/ia.md §8
  'editor.pageIndicatorZoomA11y': '{current} of {total} · {zoom}%, page navigator',
  // endregion Q2
  // region C4
  // src: docs/design/ia.md §8
  'settings.smartGuidesLabel': 'Alignment guides',
  // src: docs/design/ia.md §8
  'settings.smartGuidesSub':
    "Snap selections to nearby content and the page's margins and center while dragging",
  // endregion C4
} as const;

export type StringKey = keyof typeof en;
