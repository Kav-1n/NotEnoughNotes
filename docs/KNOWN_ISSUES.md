# Known issues and limitations

Open bugs and platform limitations. Workers may append entries under **Open** (one line each, with task ID);
the coordinator moves them to **Resolved**.

## Open
- (B0) Playwright WebKit on Windows aborts offline `page.reload()` before service-worker interception, so the offline
  reload E2E runs on Chromium only; WebKit asserts SW registration + precache. Re-check on a real iPad (B14, H1).
- (B0) Informational `npm audit` reports 4 moderate dev-only advisories (`glob`/`minimatch` inside
  `workbox-build@7.4.1`, pinned by ADR-0005 §1). The production gate (`--omit=dev`, high) reports 0. Re-check at S1.
- (B3) Auto-Fill Closed Shapes is not built: codec v1 has no fill field (ADR-0003 §3). Needs a codec amendment first.
- (B3) Pencil tool (codec tool 5) is deferred: B1p's pencil model is merged (`eaff126`); B3x wires the tool.
- (B1p) A crafted stroke record below the decode caps can take about 0.75 s to outline (bounded; re-check
  `c80d767`). Short-circuiting the `windowEnd` and spent loops could halve it with identical output. Grain
  appearance on a Retina iPad and the hardware time budgets are unverified until B3x and Q1.
- (B3s) WebKit `ClipboardItem` PNG write inside a user gesture is unverified on iPadOS; B3s records the result, Q1
  confirms on a real iPad (unverified).
- (B3s) Two engine constants repeat `INPUT_CONFIG` values as literals: `SNAP_TOLERANCE_DEG = 5` in
  `src/engine/selection/shapeEdit.ts` and `TAP_TOLERANCE_PT = 8` in `src/engine/selection/constants.ts` (same values
  today). Import them from `INPUT_CONFIG` (B3s re-check nit R1).
- (B3s) `moveSelectionToPage` (`move.ts`) relies on `state.ts` having filtered strokes with `codec.canRender`; add the
  same check as `clipboard.ts` so it defends itself (B3s re-check nit R3).
- (B3s) Kept as built for Q2 to check with VoiceOver: native `disabled` on U1 rows and Steppers (a disabled control
  leaves the focus order), the Stepper's value change is silent, and the vertex handle `<title>` is hidden.
- (B3s) In landscape (1180 × 820) the selection More menu is capped above the bar, so its Size Stepper needs a scroll:
  put Size first in More, or let More widen into two columns. A capped popup also sits flush under the top tool pill; an
  8 pt gap needs a ruling because it moves the bar's flip point (V1 or D4).
- (B3s) Share as image and Convert to Text in the selection More menu render once B7 (`selection.shareImage`,
  `renderSelection`) and B10 register their actions.
- (B3s) No 1,000-stroke transform timing on WebKit was recorded (B3s-fix ruling 16); Q1 measures it on the server and on
  a real iPad.
- (B3) `EditorScreen.tsx` passes a controlled `moreOpen` to `EditorChrome` and sets `pointer-events: auto` on the
  `<header>` while More is open, so More items are clickable over `<main>` (accepted, B3 ruling 14). U1 follow-up:
  `EditorChrome` handles that layering itself.
- (B4) Page rotation (`page.rotate90`) is not in v1: PRD `PAGE-2` does not ask for it and rotating every stroke,
  item and PDF background is a risky bulk rewrite (B4 ruling N7). Backlog; V1 removes the Rotate rows from
  `05-pages-templates.md`.
- (B4) Custom picker templates are device-local in v1 (device key `pages.customTemplates`, pinned from blob GC
  through `blobPins`); pages that use one still carry its blob to other devices as a notebook asset (N5).
- (B5) A text style field written by a newer client is kept but not adjusted when B5 rewrites the style (for
  example `size` on a uniform scale), because writes spread the raw stored object (D3; B5 ruling T16).
- (B5) After a voided remote delete during an open typing burst, the session stays on the detached DOM host
  (`pageView.ts` drops the host before the text controller voids the delete): the text is kept and a static box
  remounts, but focus is lost and the format bar stays until the next tap. Fix: remount the live editor on the new
  host and assert it in the ruling 1B test (B5 re-check minor, `c3c268c`).
- (B5) A finger tap on a checkbox in an unfocused text box does nothing yet: B5's `ItemKind.onTap` toggles it (one undo
  step) and B3s routes `selection.selectAt` there (merge train 1), but B12's one-finger tap is still owed; the
  unfocused-checkbox and link-chip E2Es follow.
- (B2, Q3) Orphan `pg:` docs of a purged notebook whose `nb:` doc never reached this device stay stored until Repair
  runs `reconcilePurges({ scanOrphanPages: true })`; Repair has no UI entry yet (`src/app/sync/ui/problems.ts:13`).
- (U1) The `pickFiles` cancel path (`<input type="file">` `cancel` event, `focus` fallback) is unverified on real
  iPadOS Safari and the installed PWA (H1).
- (U1) WebKit support for the `prefers-reduced-transparency: reduce` media query is unverified on iPadOS; the in-app
  `[data-reduce-transparency]` path is covered by E2E (H1).
- (U1) `visualViewport` `height`/`offsetTop` during on-screen keyboard and Scribble transitions is unverified (H1).
- (U1) Real Pencil hover (`buttons === 0`), barrel roll (`twist`) and palm-touch timing are unverified on hardware
  (H1, Q1).
- (U1) WebKit `click` `pointerType`/`detail` (review fix F6) is unverified on real iPadOS Safari and the PWA (H1).
- (U1) The real `inert` focus fix-up and the Settings invoker focus return are covered in jsdom and Chromium only;
  B13 adds the WebKit E2E.
- (B2w) Device settings remove the row when the user selects the current default. That choice follows any later
  default change (V1).
- (B2w) Explicit exports and exports from the current route can include trashed notebooks. The last-opened
  fallback skips them (V1).
- (B3x) A Study Tape toggle and a move of the same strip made at the same time on two devices resolve
  last-writer-wins on the whole stroke record (ADR-0003 §2 map semantics), so the strip keeps only one of the two
  changes. Accepted as B3x's concurrency limit (X4; `B3x.md` item 4).
- (B3s) Foreign text or HTML pasted on the canvas is not used in v1: canvas paste takes only our own copies (the
  `data-nen-clip` marker) and image files a paste source accepts; anything else falls through to the internal
  clipboard or "nothing to paste" (C1 rule 4). Text boxes and inputs still paste text natively.
- (B3s, B12) WebKit may not fire the native `copy`, `cut` or `paste` event for ⌘C, ⌘X or ⌘V when nothing editable
  is focused. The keymap still runs `edit.copy`, `edit.cut` and `edit.paste` once per keystroke, and a keyboard
  paste that no native event claims reads the clipboard like menu Paste (C1 rules 5 and 7).
- (B6) HEIC and HEIF import is unverified on a real iPad: iPadOS may hand over HEIC or a converted JPEG, and WebKit
  may not decode HEIC (ADR-0005 §7 accepts it where Safari decodes it). An undecodable file shows the
  `state.importError` toast. H1 checks HEIC import (ADR-0005, Verification).
- (B8) With finger drawing on, or while the text tool is active, a finger tap draws or places text, so it cannot seek
  to a recorded stroke; seeking there uses the player's scrubber (A6). Tap-to-seek on ink needs finger drawing off
  and a drawing or selection tool (B8 review, coordinator decision).
- (B8) A recording keeps the format the recording browser chose (ADR-0005 §8), so WebM/Opus recorded in Chromium
  may not play on another device, such as iPadOS Safari (unverified). H1 checks WebM recorded on Chromium played on
  iPadOS, and MP4 played on Chromium (A2).
- (B8) If sealing throws before a recording has any segment (for example the audio blob put fails), Stop moves the
  empty recording to Trash while its `recChunks` rows stay; boot recovery then appends the segment to the trashed
  recording, so the audio is recoverable only from Trash (not lost). Seal into a live entry, or restore it from
  Trash when recovery adds a segment (`serviceRuntime.ts` ~512-525, `recovery.ts`; B8 re-check, minor m-a).
- (B8) Real-iPad checks for H1: `MediaRecorder` on iPadOS Safari (WebKit on Linux uses the stand-in), call and Siri
  interruptions, the wake lock, the single `<audio>` element's segment hand-off on iPad Safari (m2) and replay p95
  (B8 re-check, unverified).
- (B8) Tidy-ups: `src/features/audio/service.ts` uses one-letter names (`se`, `ce`, `ac`, `p`, `off`, `call`), and
  the combined m2–m4 test in `service.test.ts` should be three tests (B8 re-check, nits n-a and n-b).
- (B8, P1) B8 used 0.98 of its 1.0 KB gz initial JS cap against `47f36c1`; start-up audio code stays behind
  `@/features/audio/boot` (B8 re-check).
- (B8, P1) `compose()` (`src/app/compose.ts`) awaits the audio, sync and Library chunks one after another before the
  first render; starting the three imports together would shorten cold start on a slow network (coordinator review
  of `44057f4`).
- (B8) If the audio chunk fails to load, `compose()` falls back to an inert audio service, so Record does nothing
  and says nothing; it should show the save-problem notice or hide Record until a retry succeeds (coordinator review
  of `44057f4`).
- (B3s) In read-only, only `edit.selectAll` (⌘A) selects: the router drops the pointer interceptor in read-only
  (`engine.ts`), so lasso and tap select do not work there (B3s-fix ruling 8). Follow-up: let read-only lasso and
  tap claims through the router while the box, handles and vertices stay inert.
- (B3s) `SelectionActionBar` and `TransformOverlay` read `camera.toClient`, `camera.subscribe` and `pages.list()`
  through `engineRuntime` (named exception, B3s-fix ruling 6). Follow-up: a public read-only camera and page-list
  seam on `Engine`.
- (B3s) Shape vertices have the two-tap path (WCAG 2.5.7) but no keyboard path (WCAG 2.1.1): it needs new action
  ids and a focus model that does not fight the keymap (B3s-fix ruling 7). Q2 rules on it and fixes it.
- (B13) U1 control colours (the primitives with a 175 ms colour transition, such as `Button`) lag the page
  background by about 175 ms during a theme switch, so a screenshot or an axe run right after a switch can catch
  mid-transition colours (`e2e/support/axe.ts` waits for running transitions, B9-fix2 ruling 9). B13 suppresses
  transitions during theme changes (B13 §3 item 1).
- (B9, Q3) Two library E2E checks are weaker than they look (B9 re-check 3, N11 and N12). The mouse path of the
  outside-click case (`library-core.spec.ts:822`) runs on no project, because all three projects that run the spec
  have touch; and the 60vh popover-cap case (`:614`) can pass without testing anything if its selectors stop
  matching. Q3 hardens both: a mouse pass on every project (or a `@desktop` copy), a boolean from each `evaluate`,
  `scrollHeight > clientHeight` after the append, and the below-chip gap check.
- (U1, D4c) A hovered selected `SegmentedControl` segment shows primary text, not accent:
  `.segBtn:hover:not(:disabled)` outranks `.segBtnActive` (`Forms.module.css:38`, `:42`). It shows with trackpad or
  Pencil hover, perhaps as sticky hover after a tap (unverified). Fix: `.segBtn:not(.segBtnActive):hover:not(:disabled)`
  or `@media (hover: hover)`.
- (U1, Q2, H1) `OverlayHost` returns focus to `document.activeElement` as it was when the overlay opened, but
  iPadOS Safari does not focus a tapped `<button>`, so focus may land on `<body>` after an outside tap or Escape
  (unverified; Playwright WebKit focuses tapped buttons, so E2E cannot show it). Fix: pass the trigger as an
  explicit return target (Q2); H1 checks on a real iPad.
- (U1, D4) Text under an open menu shows faintly through the glass material (B9 re-checks 2 and 3). The D4 apply
  and Q2's contrast pass check it.
- (B3, B5, B9b; D4a–D4d) Merged CSS uses 19 custom property names that no token defines (in
  `SmartViews.module.css`, `ToolsUi.module.css`, `FormatBar.module.css` and `text.module.css`; count from the D4
  drafter, 2026-12-08). `FormatBar.module.css:12` leaves the format bar transparent, `ToolsUi.module.css:239-243`
  voids the radial halo's blur, border and bloom, `SmartViews.module.css:205` leaves `.filterPill` square and `:139`
  leaves `.dateInput` without a border. D4a adds `cssVars.test.ts` with a `KNOWN_UNDEFINED` map, D4b and D4c fix
  their files, D4d empties the map.
- (D4b) `src/app/pwa/installHint.module.css:18` puts `var(--glass-inner-highlight)` in a shadow list; the
  reduced-transparency and high-contrast hooks set it to `none` (`src/design/tokens.css:620-655`), which voids the
  whole shadow. D4b drops it.
- (B3, D4c) `.hexInput` (`ToolsUi.module.css:127`) uses `--border-subtle` as the field boundary, below 3:1
  (WCAG 1.4.11). D4c moves it to `--border-control`.
- (B1b-fix) The unload stash does not cover `unsavedAfterClose` (the closed-store path) or deferred remote updates
  (ruling 15 scope).
- (B1b-fix) Optional: skip a recovered op whose changes are already stored (a state-vector diff against the stored
  doc), so a `pagehide` transaction that did land is not uploaded twice.
- (B1b-fix) IndexedDB `prefs` transactions opened at `pagehide` never complete, like the `ops` one. If they are the
  `editor.lastView` save (unverified), WebKit can drop the saved scroll position on a reload. H1 checks on an iPad.
- (B1b-fix) DocStore emits nothing when its store closes or gets `versionchange`. Input is refused at once, but
  `status.readOnly` (banner, disabled Pen and Undo) may wait for the next status event (unverified).
- (B1b-fix) A kept post-purge op of a page whose `nb:` doc is gone is stored as a `pg:` doc that no notebook lists:
  the content is kept but not shown. `watchNotebook` and `DocInUseError` prevent post-purge edits in real sessions;
  orphan-page hygiene is optional future B2 work.
- (B2) `src/storage/index.ts` does not export `UNLOAD_STASH_PREFIX`, `UNLOAD_STASH_MAX_BYTES`,
  `UNLOAD_STASH_RECOVERY_WAIT_MS`, `UnloadStashStorage` or `UnloadStashOptions`, so `createAppServices` derives the
  storage type and the E2E repeats the prefix string. The next task that edits `src/storage/index.ts` adds them.
- (B2w, T1, Q3) The VersionError half of `e2e/b2w-boot.spec.ts:465` (was `:451`) boots to the library in about 3 of
  20 WebKit runs (5 of 60 in T1's repeat): the `addInitScript` override of `indexedDB.open` was not in effect for that
  load. No app bug is known; WebKit's GC probably collects the unrooted expando on `globalThis.indexedDB` (T1 review).
  Q3 fixes the test: `Object.defineProperty` on `globalThis`, or override `IDBFactory.prototype.open`.
- (CI) Load flakes at server load 36–51 on 8 vCPU (B1p CI #4, 2026-12-08): WebKit takes about 5 s to reopen the
  editor, so the 5 s polls at `e2e/editor-core.spec.ts:27` and `:58` can time out (tests `:7`, `:43`; the stroke
  survives); the Retry click in `e2e/b2w-boot.spec.ts:329` can chase a detaching banner button; LIB-5
  (`e2e/library-core.spec.ts:30`, 300 ms) measures 337–349 ms. B5 CI ticket 97 (load 36): the Retry click in
  `e2e/pwa-shell.spec.ts:424` chases a detaching button too, and LIB-3 (`e2e/library-core.spec.ts:348`) missed
  `Bulk 09xx` 5 s after the 200,000 px wheel on WebKit (re-run 2/2). Follow-up: longer post-reload polls and a
  render wait after the wheel (test infra).
- (CI) `e2e/shell.spec.ts:29` fails intermittently on axe colour contrast for the library pill and the empty-state
  button (seen on b3-tools, b5-text, b9-library, b1p-pencil), likely axe running mid-transition. Follow-up: wait for
  transitions before axe (Q2).
- (CI) The merged suite runs about 538 E2E tests at 2 workers. Merge train 1's E2E took 29.0 of the then 30 min
  Playwright `globalTimeout` (ticket 114); merge trains 2 and 3 raised it to 60 min (`01f0d6e`) and the web-first
  `expect` timeout to 15 s (`9a66952`), after train 2's ticket 123 failed on five WebKit 5 s `expect` timeouts at load
  about 40. Trains queue with `timeout 4500`. T1 hardened the known load flakes (`7518351`); keep the "(CI)" entries
  until a few merge CIs run clean. In T1's repeat runs, one WebKit `Reload` click in the D7 test
  (`e2e/pwa-shell.spec.ts:427`) hung 116 s (cause unverified; T1 bounds the wait), and the causes of the
  `pwa-shell.spec.ts:348` and `shell.spec.ts:213` failures are unverified (probably axe mid-transition, now waited on).
- (V1) Undo and redo do not briefly highlight the changed bounds (B1b-fix ruling 6.2).
- (Q3) The pinch unlock's A, A, B, B order (B1b Decision 9) and the B1b-fix ruling 7 token changes have no
  dedicated test.
- (P1) The catalogue guards (`scripts/catalogue-guards.test.ts`) read literal keys only: a `tPlural` key passed
  through a named `PluralKeySet` constant and template keys such as `` t(`editor.${reason}`) `` (`EditorScreen.tsx:67`)
  are not checked, so a moved key used that way would render raw. Keep such namespaces whole in one catalogue (P1
  review minor 4 and nit 6).
- (P1, B4, U2) `src/ui/primitives/index.ts` still exports `ToolButton` and `Stepper` (about 0.33 KB gz each in the
  library entry) because `b4-pages` imports them through the barrel and `u2-presets` edits `ToolbarCapsule.tsx`.
  Remove the exports and import them by path once B4 and U2 have merged (P1 slice A).
- (B3s, D4c) The compact lasso-options sheet shows Close (the Sheet default) where `03-tool-options.md` asks for a
  44 pt Done button; `e2e/b3s-lasso-options.spec.ts` accepts both (`TODO(D4c)`).
- (U1, Q2) The anchored `Popover` does not trap focus while keyboard-navigating (`components.md` line 88:
  `aria-modal="false"`, Escape returns focus to the trigger). Q2 fixes it in the shared Popover.
- (B3, D4c) The lasso tool swaps its icon to `lasso-select` when a filter is off but shows no "tiny active dot"
  (`03-tool-options.md:50`). D4c or V1 decides whether the icon swap is enough (lasso E2E review nit 4).
- (B3, D4c, Q2) Toolbar tool buttons never set `aria-expanded` while `ToolOptionsPopover` is open
  (`components.md:49`, `toolbarItems.ts`).
- (T1, Q3) `LocalStore.tx` retries an `UnknownError` by itself within about 6.25 s after `clearFaults()`, so the
  `toPass` blocks at `e2e/b2w-boot.spec.ts:410`, `e2e/pwa-shell.spec.ts:475`, LIB-5 (`e2e/library-core.spec.ts:68`)
  and `e2e/editor-core.spec.ts:29` pass even if the Retry click does nothing. Q3 makes them prove that Retry ran (T1
  review minor 1).
- (T1, Q3) T1 review nits: a load lag over 2 s can trigger Reload before the test clicks it; `waitForEditorReady`
  assumes the editor unmounted first; the `settleTransitions` at `e2e/pwa-shell.spec.ts:372` is redundant.
- (B14p, Q1) The B14p E2E hash leave (`e2e/b14p-present.spec.ts:284-303`) does not assert the wake-lock release
  (the unmet part of ruling 6); jsdom covers every exit path (`present.test.tsx:234-302`). Wrap
  `__nen.services.services.bridge.acquireWakeLock` in `page.evaluate`, count acquires and releases, and assert they
  match after the puck exit and the hash leave (confirmation N1).
- (B14p) No unit test pins the laser trail's `t` interpolation (`laserTool.ts:85-98`) or its opaque core
  (`:259-277`): mutants X9 and X9b survive. Add a four-sample coalesced move over 12 ms and a `globalAlpha === 1`
  check to `laserTool.test.ts` (confirmation N3).
- (B14p, H1) The laser core is stroked at the width of each segment's newer end, so long synthetic segments show
  faint width steps at the joints (`laserTool.ts:270-272`); at 120–240 Hz Pencil input they should vanish
  (unverified). Fix only if it shows on an iPad (confirmation N4).
- (B14p, Q1) The focus check after the puck exit accepts `focus` or `more` (`b14p-present.spec.ts:265-266`); assert
  `focus` when `[data-item-id="focus"]` is in the chrome and `more` otherwise (confirmation N5).
- (B14p, U1, Q2) The More menu's toggle rows (Presentation, Focus) are plain `menuitem`s: use `menuitemcheckbox`
  with `aria-checked`, and `aria-keyshortcuts` (B14p ruling 7).
- (B14p, H1) Unverified without an iPad: Pencil hover for the laser, `navigator.wakeLock` keeping the screen awake,
  VoiceOver in presentation, and the trail's look and frame time at 120 Hz.
- (B4, Q2) Page Navigator: drag auto-scroll keeps running after a drag that ends outside the list once the source
  card has been virtualised away, so the list keeps pulling to one edge until the navigator closes; `draggedPageId`
  is never cleared on `dragend` (`PageNavigator.tsx:478-530`, `:970-1006`; B4 re-check 2 C1, probe F). Stop on
  `dragleave` out of the body, on document-level `dragend`/`drop` and after about 150 ms without `dragover`; clear
  `draggedPageId` in each; add an E2E for a cancelled drag.
- (B4, Q2) After the drawer/grid swap, focus goes to the first visible card or out of the list, not to the card that
  had focus (`PageNavigator.tsx:346-365`, `:407-411`; re-check 2 C4). Record the focused page id on
  `focusin`/`focusout` and restore focus to that card after the swap.
- (B4, Q1) The `thumbnails` lane has no frame-bound test and no per-task P20 bound (B4-fix2 ruling 3 tests (a) and
  (d)), so the exact R3 bug and a fallback that never yields both pass every test (re-check 2 C2, mutants M3a, M3b).
  With `systemClock` and a fake frame source, assert each task ≤ 8 ms and each frame ≤ budget + one task.
- (B4) `docs/notes/B4.md` "Fix round 2" misreports ruling 2 (base 188.0 KB, not 188.6; the head is +2,385 B gz, not
  "+1.8 KB, under the cap"), has no P20 table, and mislabels correction 5 and ruling 10 (re-check 2 C3).
  `docs/notes/B4-review.md` "Re-check 2" is the record.
- (B4, P1) Library initial JS +2,385 B gz over train 2 `a8536a2`, 337 B over B4's +2,048 B cap with all four levers
  applied. Accepted by the coordinator: the library entry is 190.5 KB at train 5 and P1 slice B takes at least
  8 KB off before B13, the sync train, B10 and B7. Largest parts: `features/templates/boot.ts` +0.73 KB, bundler
  glue +0.39 KB, `app/services/device/keys.ts` +0.26 KB, `features/templates/runtime.ts` +0.23 KB,
  `ui/primitives/Badge.tsx` +0.14 KB (pulled into the entry by the navigator).
- (B4) Nits: the thumbnail fallback's last task draws every highlighter and DOM item without a yield
  (`thumbnails.ts:754-768`); at 1180×820 the grid shows one full row plus partial rows at most scroll offsets (more
  height or row snapping); stale round-1 grid-manager shots sit next to the retaken ones in `.shots/B4/`
  (re-check 2 N1–N3).
- (B4, B2) `scheduleBackgroundBlobGc` (`src/storage/purge.ts:412-425`) calls `runBlobGc` without `pinned`, and
  `PurgeDeps` has no `pinned` field, so the background sweep ignores the picker's template pins (B4 review; P23 checks
  only the direct path). Add `pinned` to `PurgeDeps` and pass `services.blobPins.collect()` through.
- (B4) `src/app/services/device/device.test.ts` has no per-owner regions; split it by owner as the other shared
  tests are (B4-fix).
- (B4, H1) Unverified without an iPad: drag and drop in iPadOS Safari (rulings 12 and C1; all tests use synthetic
  events), the OffscreenCanvas thumbnail worker, memory with 100 pages, the JPEG fill, lane task timings under
  JavaScriptCore, and remote freshness of thumbnails after a sync.
- (B4, WCAG 2.5.3) The page indicator pill (`src/features/templates/ui/PageIndicatorPill.tsx:84-95`) fails axe's
  `label-content-name-mismatch` on multi-page notebooks: its accessible name is "{current} of {total}, page
  navigator", while away from fit-width the pill also shows " · 150%" (the likely cause; unverified). Found by B3x's
  fix round, which disables that rule only in `e2e/b3x-ink-extras.spec.ts:583-591`. Fix the name (or move the zoom
  out of the button), then remove the B3x exception.
- (B6, Q1) The remaining `[IMG-1]`/`[IMG-2]` E2E rows (B6 ruling 9): proportional corner scale vs free edge resize,
  the rotate handle, ink and highlighter above an image, dark-paper non-inversion, reduced transparency through CDP
  where supported, and a combined over-4096 px plus EXIF orientation-6 fixture. Unit tests and the re-check's live
  probe P6 cover the behaviour (B6 re-check follow-up 1).
- (B6, Q2) Crop mode does not exit when `edit.selectAll` (⌘A) sets a selection or the active page changes, so the
  selection bar can show next to the crop bar; `validateSession()` checks only the item and read-only state and its
  `ctx.selection.subscribe` is a no-op (`src/features/images/extension.ts:203-210`; follow-up 2).
- (B6, Q3) `src/features/images/integration.test.ts:539-548` does not drive `kind.render` or assert that
  `requestBlob` was called, and `renderPageToCanvas` has no direct image-below-ink test (follow-up 3).
- (B6, Q2) The crop Shrink and Expand steppers use `zoom-out`/`zoom-in`; add Lucide `minus` (and `plus` if missing)
  to the shared catalogue with an `iconography.md` §2.3 row and switch `CropOverlay.tsx:481,489` (follow-up 4).
- (B6) Nits: a duplicate `max-inline-size` in `Images.module.css:142` (line 152 supersedes it); `ImagesDeps.store`,
  `docStore` and `model` are unused but kept for the Deliverable 1 seam (follow-ups 5 and 6).
- (B6, B7) B7 adds the cropped-image PDF export E2E row (B7 spec: whichever merges second). B6's `requestBlob` is
  wired since merge train 8 (`f499b87`, `createLateRequestBlob` in `src/app/editor/installs.ts`).
- (CI, Q3) An orphaned `vite preview` left in a worktree by an earlier Playwright run makes Vite's command lock
  refuse the next run's web server ("Found another Vite preview process for this project"), failing stage 7 at
  once (train 5 ticket 145). Kill strays before a run (`pgrep -f 'vite.js preview'` with that cwd) or add
  `--bypass-lock` to the `webServer` command in `playwright.config.ts` (the port stays strict).
- (CI, Q1) Pixel-probe E2E checks must not count the page's paper as ink: B4 made ruled paper the default template,
  and INK-2 (`e2e/b3-ink.spec.ts`) then read the ruled lines in its 44 px probe window as ink on webkit-portrait
  (44 against < 24; bisected to the B4 merge `776113f`). Train 6 fixed the probe (`47f36c1`: only ink-dark pixels
  count, colour distance > 300; a smoothing-off mutant still fails). New probes use blank paper or the same rule.
- (CI) Playwright's global timeout can end the E2E stage under heavy server load: ticket 157 (train 6) reached 746
  of 807 tests in 60 minutes at a load average near 45 and stopped with 61 not run. `41a339c` (sync train) raises
  it to 90 minutes; trains run CI under `timeout 7200`. When a run stops on it, list what did not run (`npx
  playwright test --list` against the log), run those tests one spec file per command, then `npm run ci -- --from 8`.
  Ticket 160 (train 7, which predates `41a339c`) ran under an outer `timeout 4500` that stopped it at 18:23:30 UTC with
  45 tests not run; they passed one spec file per command (CP-17).
- (U1, Q2) `StatusHost` mounts `ToastPill` outside any landmark: axe reports `region` (moderate) on the toast, so
  `checkTip` in `e2e/gestures-touch.spec.ts` turns `region` off with a TODO(Q2). Put the toast host in a landmark and
  remove the exception (B12 open issue 1).
- (U1, Q2) Every toast is capped at about 50vw: `.toast` in `src/ui/overlays/Overlays.module.css` uses
  `inset-inline-start: 50%` with a translate, so shrink-to-fit halves the width. At 507 pt a tip wraps to three
  lines and the icon shrinks; at 320 pt the pill becomes a near-circle with one word per line and no icon. Use
  `inset-inline: var(--size-edge-band); margin-inline: auto; width: fit-content`, `flex-shrink: 0` on the icon and a
  smaller radius once the text wraps (B12 open issue 2; R10 and axe pass, so no test catches it).
- (U1, Q2) `SegmentedControl` (`.segBtn` in `src/ui/primitives/Forms.module.css`) gives every segment the same width
  with a 44 px `min-width` that replaces the automatic minimum, so at tablet widths "Touch & Pencil" runs into its
  12 px inline padding (B12 fix round). Size segments by their labels.
- (B12, P1) 10 older `shortcuts.*` keys (`en.ts` 335–345 except `shortcuts.title`) are used only by the lazy
  shortcut overlay and could move to `editor.ts` in a later P1 slice (B12 fix round).
- (B12) 7 older top-level `describe` titles in files B12 extended (`device.test.ts`, `services.test.tsx`,
  `src/ink/index.test.ts`) have no PRD prefix (B12 open issue 3).
- (B12, B13) The GEST-3 E2E, the Settings gesture rows and the Test Pad are mounted by B13; the Test Pad chunk must
  register the editor catalogue because `testPad.ts` uses `editor.scribbleEraseLabel` (B12 follow-ups).
- (P1, Q2) A cold library sheet open (before the idle warm-up or the service-worker precache) whose chunk fails to
  load leaves the panel set with nothing rendered and no toast; `LazySheet` stays mounted, so tapping the same
  opener again does not retry (`src/app/library/lazySheets.tsx:40-58`; P1 review M1, probe B-P4). On a cold-open
  rejection call `(props.close ?? props.onClose)?.()` and toast `library.operationFailed` (danger), so the next tap
  remounts and retries.
- (P1, Q2) On a cold sheet open, `TextField autoFocus` focuses the input before `Sheet` records
  `document.activeElement`, so the input becomes `returnFocusTo` and Escape lands on `<body>` instead of the menu
  opener (`OverlayHost.tsx:70`, `NewNotebookSheet.tsx:121`, `OperationSheet.tsx:81`; P1 review M2, probe B-P3).
  The same timing as the other `autoFocus` sheets (New folder): fold into Q2's explicit-trigger focus-return fix.
- (B2w, B7) `handlers.onExportNotebook` and `handlers.onEmptyTrash` in `src/app/services/statusFeeds.ts:63,73`
  (SafetyBanner, StorageFullSheet) have no `.catch`: an uncached chunk or a `saveFile` error becomes an unhandled
  rejection with no feedback (pre-existing since B2w; P1 review M3). Add
  `.catch(() => showToast({ key: 'library.operationFailed', tone: 'danger' }))`.
- (P1) Manual conflict edits in `src/app/services/createAppServices.ts` must keep slice B's `import()` form for
  `purge` and `blobGc`; a 3-way merge resolves it cleanly on b12, b13, b3x and b8 (P1 review N1, probe B-P5).
- (P1) Candidate (c), editor keys and icons to `editor.ts`/`editorIcons.ts` (about −1.5 KB gz more), was left out
  of slice B because it conflicted with 8 branches; reverting `fce8bb9` brings it back in a later P1 slice once
  those branches have merged (P1 note, slice B).
- (U2, U1) A preset that lives in More (narrow widths, or a fifth preset) cannot be renamed or updated where the
  student sees it; rename happens in Settings only (U2 re-check, carried).
- (U2, B13) Once the `#/settings` routes are registered, do the 375 pt preset rename through Settings in
  `e2e/u2-presets.spec.ts` and drop its `TODO(B13)` (`:334`).
- (U2, Q1) The ruling 4 E2E check on preset labels measures the colour swatch, not the label, so it cannot fail
  (`e2e/u2-presets.spec.ts:290-291`, `:304-305`); measure the real label (U2 re-check 2, minor 1).
- (U2, D4c) At 200 % text and 375 pt, the default names Preset 2 and Preset 3 truncate to "Prese…" in More: the
  6ch floor is 4–5 px short (`src/ui/overlays/Overlays.module.css:259-292`). Let the detail give way first and
  assert the whole name (U2 re-check 2, minor 2).
- (U2, Q1) The ruling 8 reachability check compares the row with the unclipped `role="menu"` list, not its scroller
  (`e2e/u2-presets.spec.ts:253-263`); use `toBeInViewport({ ratio: 1 })` or the scroller's box (re-check 2, nit 3).
- (U2) Test tidy-ups: type with `userEvent` in the component rename test (`presets.test.tsx:647`), and use one
  "has a detail" test in `ContextMenu.tsx` (`:187`, `:207` and `:213` differ) (re-check 2, nits 4 and 5).
- (U2, D4c) Badge text is capped at 12 px; the Obsidian bar on dark glass, sticky hover on touch, and colour-only
  presets of the same pen (identical glyphs) are open design follow-ups from the U2 review.
- (U2, D4a) `components.md` §1.2 says "10×3" for the preset grid; the built grid is 12×3. Correct the doc.
- (U2, H1) Real-iPad checks of the preset bar (Pencil hover, long-press, VoiceOver) are open.
- (U2, Q1) More at 375×744 with three presets: the add row needs a 23 px scroll; 375×812 fits without one (U2 polish
  check, nit 5).
- (G1, D4c) Dark theme: the Obsidian ink dot (`rgb(25, 24, 32)`) on the active Pen slot and on the focus puck is
  almost invisible on dark glass; give the dot a light ring there (G1 wiring check, observation 1).
- (G1, D4c) At 320 pt the Pen options segmented controls are cramped: "Ballpoint" touches the Fountain glyph, and
  "Curated | Color-blind safe | Custom" run together. The B3 overflow and axe tests still pass (G1 wiring check,
  observation 2).
- (G1, B13) The `pencil-only` icon role (Lucide `PointerOff`) has no rendering call site yet. A library-side
  Settings row needs it in `CORE_ICON_MAP`; the catalogue guard test will flag that (G1 wiring check, nit 3).
- (G1) `scripts/icon-sheet.ts` still reads the now empty `PROPOSED_DIR` (`:13`, `:409`; it falls back to
  `withdrawn/` and `glyphs/`). Harmless; drop it at the next sheet change (G1 wiring check, nit 4).
- (G1, Q1) Three icon behaviours work in the browser but have no unit pin: `tool.select:ballpoint` shows
  `ballpoint-pen`, the live `preset.apply:N` icon follows the preset's tool (an empty slot reports `pen`), and
  `RadialOverlay` feeds the live pen type (`toolsUi.test.tsx:909` passes `penType` as a prop; its title also claims
  `view.focusToggle`, which `:720` asserts instead) (G1 wiring re-check, nit 5 and info 2).
- (G1) The line references in `docs/notes/G1.md:123-124` drifted with the train 6 and U2 merges (for example
  `EditorScreen.tsx:211` is gone; the preset icon now lives in `tools/presets.ts:35`) (G1 wiring re-check, nit 6).
- (Engine, Q1) Dark theme: 1-device-pixel seams show on the white page on a grid of about 218 CSS px, like canvas
  tile gaps showing the dark backdrop; the light theme hides them. Seen at 1180 pt in Chromium (unverified on a
  device; G1 wiring re-check, `.shots/G1r/4-focus-puck-full-dark-land1180.png`).
- (U2, D4c) At 320 pt the More bottom sheet shows its 23 rows in an inner scroll area of about 5 rows (Focus mode is
  row 15) (G1 wiring re-check).
- (U2, overlays) `.sheetBodyDense` beats `.sheetBody` by source order only (`Overlays.module.css`); use
  `.sheetBody.sheetBodyDense` (U2 polish re-check, minor 1).
- (U2, Q1) U2 test gaps: `u2-presets.spec.ts:328` reads the sheet body's `scrollTop`, not the menu card's
  (`menu.parentElement`); `u2-sheet.spec.ts:183-185` skips the scroll instead of failing when the "Preset N" row is
  missing; nothing checks More's own inline alignment (a mutant with 12 px inline padding passed); add a title
  against menu card x check next to the Pen options one (U2 polish re-check, follow-ups 2, 3 and 5).
- (B11, B2) An orphan `nb:` doc is re-linked as "Recovered notebook" only after two full reconciliations ≥ 24 h apart
  (B11-fix ruling 8, option (a)). Option (b), a merge-safe re-link that cannot race a library entry not yet on
  Drive, is a B2 follow-up (B11 open issue 9).
- (B11, B2) Doc upload sessions above 5 MiB (`MULTIPART_MAX_BYTES`) live in memory only: after a restart the doubt
  protocol sends the whole file again under the same id (nothing is lost). An optional `session` on `PendingUpload`
  (B11 proposal 5) would let them resume; SP1a showed the session `Location` and a 308's `Range` are readable and
  later chunks need no `Authorization`.
- (B11, B2) A recorded `problem.newerSchema` is never cleared after an app update (B11 re-check nit 4): uploads
  resume through `blockingSchema` (`src/sync/engine/records.ts:165`), but `syncHoldsDoc` (`src/storage/blobGc.ts:207`)
  still sees a problem and keeps that notebook's unreferenced blobs, and `resetSyncState` keeps the field. Clear it
  once the build reads that schema.
- (B11, V1, B9) Two devices with post-delete edits each make a "Recovered <title>" copy (B11-fix ruling 2: a
  duplicate beats a loss). Put the device name in the second copy's title. Concurrent blob re-uploads after a
  recovery race can leave duplicate blob files on Drive; they are harmless (deduped by `sha`).
- (B11) `src/sync/engine/factory.ts` (2,041 lines) holds the cycle and leadership code: split it into `cycle.ts` and
  `leader.ts` with no behaviour change (B11 deviation 1; B11-fix ruling 14, nit 13).
- (B11, Q3) Setup race: two devices that set up sync at once can each create a root, or folders under one root.
  Both move to the oldest root (`src/sync/engine/folders.ts:500-544`), but the newer root stays live in Drive with
  whatever reached it first; nothing trashes it (inferred from code, unverified). Duplicate `Exports` folders under
  the active root stay too: each device writes PDFs to its own (`collectActiveDirs`, `folders.ts:142-165`, covers
  only `log`, `snap` and `blobs`). No test targets the race (B11 open issue 4); Q3 can add one.
- (B11) Burned plan ids: `createRootFromPlan` and `ensureDirs` treat a `409` as "the folder exists"
  (`src/sync/engine/folders.ts:246-255`), so a planned folder id that Drive burned (created, then deleted) is not
  replaced the way uploads and the device file now are (B11-fix ruling 14). A spurious `sync.folderDeleted` may
  follow (inferred from code, unverified).
- (B11, V1) A failed unload-stash recovery shows `error` with `sync.failing` (B11-fix ruling 16), whose Retry cannot
  help in that session; only a reload retries. Add a problem code whose action is Reload.
- (B11) Pencil contact is per tab: a follower tab's contact does not pause the leader tab's Drive work (B11-fix
  ruling 17 waits on the leader tab's own scheduler).
- (B11, B2) `yieldPurgeSlice` (`src/storage/purge.ts`) and `yieldGcSlice` (`src/storage/blobGc.ts`) wait for a
  `compaction` slot without an abort signal, so an abort or dispose cannot cut that wait short (minor; seen in no
  failure).
- (B11) Void-marker wait (B11 re-check minor 3, `src/sync/engine/purge.ts:339-357`): if device A purged a notebook
  offline (its Drive files stayed untrashed and predate A's page token) and pulls B's restore while B is offline, A
  lists the live target files without applying them and waits for B's `forceApply` snapshots, *Repair* or the 24 h
  reconcile. No data is lost.
- (B11, CI) The B11 fix round's storage code (rulings 2, 7 and 9 in `src/storage/{purge,blobGc,opsQuery}.ts`) added
  0.8 KB gzip to the initial JS (188.0 to 188.8 KB at the B11 re-check, nit 5); `src/sync/**` stays lazy. The sync
  train measured 185.4 KB after its round 2 (cap 200 KB).
- (B11w, B11) Reconnect retry (B11 re-check minor 1): a 401 that silent renewal cannot fix at once moves auth to
  `reconnect` (`src/sync/auth/webTokenAuth.ts:566-577`), but `isSafeMoment` still waits until 5 min before
  `expiresAt` (`src/sync/auth/renewal.ts:68`), so a transient 401 can show Reconnect for about 55 min instead of the
  30-min budget (SYNC-2 seeds 20261208 and 52817). Fix: skip the expiry check in `reconnect` and adopt the PROPOSED
  ADR-0004 §13.1 sentence (a 401 on use counts as expired). Also: a `stillSafe` abort (`webTokenAuth.ts:582-596`)
  returns `'unavailable'` and leaves auth `verified` (B11w-fix ruling 2), while the engine sets `authFailed` and
  does not retry (`src/sync/engine/factory.ts:1070-1087`); a provider that renews without a reload (Stage B
  `NativeAuth`, ADR-0004 §13.2) needs a 30-min engine retry of `renewSilently()`.
- (B9, U1, B11w) Below 1024 pt, B9's overlay drawer (`--z-modal` 80, `src/design/tokens.css:222`) stacks above U1's
  Sheet (`--z-sheet` 60, `:220`) and Popover (`--z-popover` 50, `:219`), and the `library.sync` slot gets no close
  handle, so B11w closes the drawer with `closeTopOverlay()` before it opens DriveConnectSheet or the sync popover.
  Focus then returns to B9's "Open sidebar" button. Fix: a close handle in the `library.sync` slot props (B9), or an
  overlay order where a sheet opened from the drawer stacks above it (U1).
- (U1, B11w) The sync popover is 320 pt wide, not the spec's 348 pt (`08-sync-storage.md` §2): U1's `Popover` has a
  fixed width (`src/ui/overlays/Popover.tsx:196`, `Overlays.module.css:116`) and no width prop. Add a width prop or
  a `wide` variant.
- (B11w, H1) SP1b is still open: on a real iPad, once H1's HTTPS origin exists and the owner agrees, check sign-in,
  `prompt=none` renewal in the Home Screen app, the redirect return to a worker-controlled page, and the missing
  permission (S8) path live.
- (V1, B11w) S15 sign-out announces the S7 key `sync.announceMergeCancelled` (`src/app/sync/ui/controls.ts:60-64`,
  `:94-99`). The copy is right; V1 may split the key (B11w-fix ruling 5).
- (CI, B11) Load flake in `src/sync/engine/purge.test.ts:652` ("3 devices, Drive trash expired: two holders, one
  with a stale view, keep every stroke everywhere", seed 4106, prefix `purge-void-three`): it failed once in the
  sync-train Vitest run (b had pulled a's purge before the restore) and passed 3 of 3 solo runs. Likely cause
  (unverified): drains move the fake clock under load, so a poll of b falls due. Fix: take b offline, or freeze the
  clock, between the trash round (line 642) and the restore (line 653), as `contact.test.ts` does.
- (B14, U1) A lazy chunk that fails to load resolves `undefined`: B14's `vite:preloadError` listener prevents the
  default (`src/main.tsx:24-27`), so Vite's preload helper swallows the error and code that reads the module throws
  (the Library cover crashed this way offline, fixed in `48de910`). The editor and library screens crash the page:
  `lazy(registration.load)` (`src/app/router/screenRegistry.tsx:53`) wraps `src/app/compose.ts:239` and `:225`, no
  error boundary wraps a screen, and `preloadScreen` reads `mod.default` (`:66-71`). Likely case: opening a notebook
  offline before the editor chunk is cached. Fix: a helper that turns `undefined` into a rejection, used by every
  loader, plus a screen error boundary with Retry. Full loader list: `docs/notes/sync-train.md` (round 2).
- (B14, U1) Slot fills inside a `FillErrorBoundary` (`src/app/slots/index.tsx:210`) vanish until reload when their
  chunk fails: the ⌘/ overlay (`src/app/keyboard/ShortcutOverlayHost.tsx:8`), the page pill, add-page card and pages
  overlay (`src/app/editor/pages/index.tsx:5-11`), the crop overlay (`src/app/editor/images/fills.tsx:7`) and the
  text format bar, link chip and tool options (`src/app/editor/text/fills.tsx:7-9`). `loadTextEditor`
  (`src/features/text/loader.ts:22-28`) also keeps its rejection, so text editing stays broken until reload; other
  async loaders throw a `TypeError` too (whether each caller handles it is unverified).
- (B14) Offline, a missing chunk raises B14's outdated-build banner (`src/app/pwaEvents.ts:133-136`,
  `reportOutdated('preloadError')`) on each failed retry; whether it shows only once is unverified. An import that
  failed while online with the server unreachable is retried only on the next mount (no `online` event comes).
- (B11, B11w) Two paths of the E4 pending-count fix have no test (sync-train review minors 1 and 2; both mutations
  survived): the `seenUpTo` guard in `loadCounts` (`src/sync/engine/factory.ts:649-656`), which keeps a doc that is
  committed during `readLocalCounts` counted, and `publish(false)` in `onCommitted` (`:1360`), which updates
  subscribers and follower tabs during Pencil contact. Add a test that commits while `readLocalCounts` is held open,
  and one that sees `chipPendingCount > 0` through `bindSyncView` or a follower tab during contact.
- (B11) A follower tab's pending count leaves out its own latest commit until the leader's `nen-sync-status` reply
  (a few milliseconds; `src/sync/engine/factory.ts:530-557`), and `dispose()` (`:1955-1980`) leaves `uncounted`
  filled; the UI resets on unbind (sync-train review nit 1).
- (B9, B14) The Library cover thumbnail keeps a no-op `online` listener while cards are mounted, also after the
  chunk has loaded (`subscribe` in `src/app/library/coverThumbnail.tsx:42-51`; sync-train review nit 2).
- (LIB-4) A purge that waits on a held doc finishes only when that doc is released, at the next sweep or at the next
  launch: an editor kept open in the same tab, or a doc another tab keeps writing to (two attempts per run), keeps it
  pending, and a failed background retry shows no toast. Optional: let the thumbnail service drop a cover render for
  a notebook marked purged so the page is released sooner (`src/features/templates/thumbnails.ts`; synctrain-lib4
  note).
- (LIB-4) A doc holder that releases during app teardown, after the feature cleanups and before `docStore.destroy()`,
  starts one redundant `purgeItems` run; it is harmless (`isPurgeValid` holds, `purgeLocal` is one strict transaction,
  and a `StoreClosedError` is caught at `src/app/library/trash.ts:51`). Gate the retry on a disposed flag, or drop the
  release waiters at the start of `services.dispose()` (train 8 fixes review, L1).
- (LIB-4) A `PurgeInvalidError` on one pending notebook (for example a remote restore during `docStore.flush()`)
  ends the retry pass, so the other pending notebooks wait for the next release, sweep or launch. Treat it as already
  handled inside `attemptPurge` (`src/app/library/trash.ts:65`, `:97-104`; review L2).
- (LIB-4, sync) `purgeItems` and the boot or sync `reconcilePurges` share no queue. In a narrow window on an
  unuploaded, locally expired notebook, `reconcilePurges` could write an empty "Recovered …" shell while `purgeLocal`
  deletes the pages (`src/storage/purge.ts:795-846`); no user data is lost, since the notebook was validly purged.
  LIB-4 narrows the window by finishing skipped purges before the next boot (review L3).
- (Tooling) `scripts/check-changed.sh`'s incremental `tsc` reported TS2339 in `src/features/images/codec.ts` (lines 64
  and 104–107: `drawImage`, `fillStyle`, `fillRect` on `OffscreenCanvasRenderingContext2D | RenderingContext`) in
  `synctrain-lib4`, which does not touch that file, while the full `npm run typecheck` passed. Cause unverified (a
  stale build cache, or a lib setting that differs from the full run).
- (U2, CI) WebKit's U2 [TOOL-2] preset case (`e2e/u2-presets.spec.ts:57`) failed on webkit-landscape in ticket 162:
  after the third preset was removed, the add slot that took its place did not get focus (`:202`). The focus hand-off
  runs in one animation frame and can find the toolbar before React commits, so it focuses the stale preset button,
  which React then replaces, and focus drops to `<body>`. Fix round 1 (`4ee42af`, note `a5e2af4`: wait up to 10 frames
  for the toolbar to change) failed the train 8 fixes review (blocker U1): under WebKit load a late hand-off frame pulls
  focus back after the user has moved it, so the next keyboard action opens the wrong preset's menu and can delete the
  wrong preset (`:202` failed in 1 of 3 runs). The re-fix on `Kav-1n/u2-focusfix` lands in train 9.
- (B11v) Export backup refuses a library whose entries add up to more than 512 MiB uncompressed or more than 65,535
  files (V7, V12, `src/features/export/backup/limits.ts`): nothing is written, and the toast says to export notebooks
  one at a time as .nen files or turn on sync. Bigger backups need a streaming ZIP writer (follow-up).
- (B11v) A backup's `prefs.ybin` (this device's preferences) is exported but never imported (V7): Import adds the
  notebooks only and keeps the preferences of the device that imports.
- (B11v) Importing the same backup again, or re-running an import that was cancelled or failed part-way, adds new
  copies of the notebooks that had already come in, with new ids, as Duplicate does (V13; PRD `SYNC-5` forbids only
  duplicate ids). An interrupted import shows only complete notebooks: one cut off after its `nb:` write stays hidden
  until the ADR-0003 §10 orphan rule re-links it, its loose page docs are left to local GC, and the backup's tags,
  folders and smart views stay merged (the backup file still holds everything). Follow-up: skip notebooks already
  imported from the same backup.
- (B11v, B13) No E2E reaches the Settings backup card (`VersionsAndBackupSettingsSection`) yet: nothing routes to
  `SyncSettingsSection` until B13 adds `#/settings/sync`. jsdom covers the card in all three sync states; whichever of
  B13 and B11v merges second adds its axe pass and Export and Import clicks to `e2e/b11v-versions-backup.spec.ts`.
- (B11v) Remote blob GC keeps every blob a retained Drive version manifest pins, but `healLiveBlobs` does not upload
  a pinned blob that has gone missing from Drive. A Drive version whose blob is on neither Drive nor this iPad cannot
  be restored: Restore stops before it writes anything and says the notebooks are unchanged. Follow-up: heal pinned
  blobs from local copies.
- (B11v) When a notebook purge is voided (it raced with a restore, B11-fix ruling 1), the void path untrashes only
  the notebook's log and snapshot files (`targetFiles` in `src/sync/engine/purge.ts`). The version manifests the purge
  trashed stay in Drive's trash, so that notebook loses its Drive versions (the notebook itself is kept). Follow-up:
  list the `k=ver` manifests of a notebook target there too.
- (B11v, H1) Unverified without an iPad: saving and opening a `.nenbackup` through Files in Safari and in the Home
  Screen app; the Library's New → Import .nen notebook picker with `accept` `.nen,.nenbackup` (iPadOS may grey out a
  custom extension) and its need for the tap's user gesture; the backup download in Safari after the async export
  (`saveFile` clicks an `<a download>` and revokes the object URL at `setTimeout` 0); memory with a library near the
  512 MiB cap.
- (Q3, B11v) Q3-F5: `copyNotebookFromScratch` (`src/storage/purge.ts`) writes the copy's page docs first, then its
  `nb:` doc, a flush and the `lib` entry last, so a failure that is not retried between those steps (a hard read error
  when it opens a later page doc or the `nb:` doc) leaves the page docs already written stored under fresh ids that no
  notebook lists. Both callers do this: `importNenBackup` (notebook k+1 of an import) and version restore. The user's
  data stays intact and a retry works, but Repair never collects the leftovers (its orphan scan needs a purge
  tombstone), and by code reading sync uploads them: their ops are local (`src/model/origins.ts:53-56`),
  `listDirtyDocs` finds them in its store-wide scan with no library check (`src/sync/engine/push.ts:448-467`), and
  `pushDocs` gates only `nb:` docs (`push.ts:541-545`, 573-582). Tests: the two `it.fails` "Q3-F5" cases in
  `src/test/faults/audio-and-archives.test.ts` (import `e0b1aab`, version restore `10d4c78`). Fix direction: a new
  non-purge delete reason in `src/storage/deleteHelpers.ts` that drops the written docs on failure, plus closing them
  in `src/storage/docStore.ts`; it needs its own spec and review (after train 10).

## Platform constraints to track (from early research; verify in Phase 1)
- No Mac/Xcode on the dev machine: native iOS builds can only be produced on cloud macOS CI (needs user OK).
- Web apps cannot block iPadOS system gestures (screen edges, 4/5-finger multitasking, Pencil corner swipes).
- Apple Pencil double-tap / squeeze are not exposed to web content (native shell needed).

## Resolved
- (CI, LIB-4) WebKit's [LIB-4] 30-day Trash expiry case (`e2e/library-core.spec.ts`) failed in tickets 136 and 162:
  a purge that met `DocInUseError` while the cover render held the notebook's first page stayed pending until the
  next launch ("Delete now" and "Empty Trash" had the same race). `bf5bba5` (train 8) retries it when the last holder
  releases the doc (`DocStore.whenReleased`), and the retry purges only entries the live library still marks purged.
- (B11, B11w) The status read 0 pending (`synced`) during Pencil contact and up to 1 s after it, because B11-fix
  ruling 9 defers the counts read (B11 re-check minor 2): fixed by the sync-train E4 fix (`6140d6f`, a local commit
  counts at once through `uncounted` in `src/sync/engine/factory.ts:275`), merged by the sync train.
- (B1b-fix, B11) Sync awaits `docStore.recovered()` before any Drive work, and after `false` runs none
  that session: B11-fix ruling 16 (`672029b`), merged by the sync train.
- (B4, CI) WebKit's dark-mode axe step in `e2e/b4-pages.spec.ts:813-816` was flaky (tickets 147 and 157 and the
  train-6 catch-up run): train 7's `91a0e66` makes `settleTransitions` wait two frames, then until no transition is
  listed; no repeat in train 7's CI (`c2946d0`, CP-17).
- (B3, B3s) The lasso-options E2E from B3's toolbar: `e2e/b3s-lasso-options.spec.ts` (`02bb8bb`, confirmed by
  gemini-4-carbon), merged by merge trains 2 and 3 (`a626251`).
- (B3) The disabled stub Pen before the engine mounts: fixed by B3-fix3 (`1bb9298`); B3-fix4 (`ff7a144`) tightened the
  cap tests and named the defaults; both merged by merge trains 2 and 3 (`a626251`).
- (B5) `e2e/support/text.ts` picked *Text box* in the More menu by keyboard because the canvas took the tap before B3
  ruling 14; B3 restored the pointer tap (`7a4d00e`, merged by merge train 1 `1b34f28`).
