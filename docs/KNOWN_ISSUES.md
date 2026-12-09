# Known issues and limitations

Open bugs and platform limitations. Workers may append entries under **Open** (one line each, with task ID);
the coordinator moves them to **Resolved**.

## Open
- (B0) Playwright WebKit on Windows aborts offline `page.reload()` before service-worker interception, so the offline
  reload E2E runs on Chromium only; WebKit asserts SW registration + precache. Re-check on a real iPad (B14, H1).
- (B0) Informational `npm audit` reports 4 moderate dev-only advisories (`glob`/`minimatch` inside
  `workbox-build@7.4.1`, pinned by ADR-0005 §1). The production gate (`--omit=dev`, high) reports 0. Re-check at S1.
- (B3) Auto-Fill Closed Shapes is not built yet. Codec v1 bit 7 `filled` (and bit 8 `dotted`) exist since C6a
  (ADR-0003 §3 amendment); C6 builds the rendering and the UI and closes this entry.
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
- (U1, D4) Text under an open menu shows faintly through the glass material (B9 re-checks 2 and 3). The D4 apply and
  Q2's contrast pass check it. D4a (train 10) makes the glass opaque at the token layer (`--glass-bg` alpha 1,
  `backdrop-filter: none`), so D4d can propose Resolved.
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
- (CI) The merged suite runs over 1,000 E2E tests on 8 projects at 2 workers. The Playwright `globalTimeout` went from
  30 to 60 min (`01f0d6e`, after merge train 1's E2E took 29.0 of 30 min in ticket 114), to 90 min (`41a339c`), to
  180 min with a 240 s per-test timeout (`35932da`) after ticket 223 ran about 3.4 tests a minute at a load average
  near 55 and a selection anatomy test timed out at 120 s in WebKit, and to 360 min (`d97feab`) for train 9's final
  run. The web-first `expect` timeout went to 15 s (`9a66952`) after train 2's ticket 123 failed on five WebKit 5 s
  `expect` timeouts at load about 40. Train CIs queue with an outer `timeout` above the E2E limit (train 9:
  `timeout 25200`). T1 hardened the known load flakes (`7518351`); keep the "(CI)" entries until a few merge CIs run
  clean. In T1's repeat runs, one WebKit `Reload` click in the D7 test (`e2e/pwa-shell.spec.ts:427`) hung 116 s (cause
  unverified; T1 bounds the wait), and the causes of the `pwa-shell.spec.ts:348` and `shell.spec.ts:213` failures are
  unverified (probably axe mid-transition, now waited on).
- (CI) Train 10's CI at load 55–77 on 16 vCPU (2026-12-09): three tests failed, then passed 2 of 2 alone. On
  webkit-landscape, [SET-1] (`e2e/b13/settings.spec.ts:54`) kept System checked after the Dark click, so `data-theme`
  did not become `dark` within 15 s (`:135`), and [SET-2] (`:340`) kept Check for updates disabled with an empty status
  for 10 s (`:349`) while `reg.update()` (`pwaEvents.checkForUpdate`) waited, probably behind the new service worker's
  precache install. SET-2 also timed out on chromium-landscape at load 72.6 in Q1's re-check and passed on a rerun. On
  chromium-landscape, [ONB-1]'s keyboard run (`e2e/b13/onboarding.spec.ts:356`) reached the Welcome notebook through
  Help → Reopen Welcome, but the overlay did not show within 15 s (`:394`), and the trace records no request for the
  overlay's lazy chunk after the test's reload, so the gate (`src/app/onboarding/install.ts:122-145`) most likely
  rendered nothing. Cause not found (unverified: the gate and the overlay subscribe to `onboarding.completed` in an
  effect, which misses a change made before the effect runs). Follow-ups: give the update status a longer wait or stub
  `reg.update()` in SET-2; if SET-1 recurs, trace the radio click; read `onboarding.completed` with
  `useSyncExternalStore` in the gate and the overlay.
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
- (B4, WCAG 2.5.3) The page indicator pill (`src/features/templates/ui/PageIndicatorPill.tsx:84-96`) fails axe's
  `label-content-name-mismatch` whenever its zoom suffix shows (any zoom away from fit width): the visible text is
  "1 of 2 · 250%", the accessible name "1 of 2, page navigator" (measured by the B3x re-check). Fix: start the name
  with the visible text and include the zoom, for example `'{current} of {total} · {zoom}%, page navigator'`; then
  remove the pill's exclude from the full-page axe runs in `e2e/b3x-ink-extras.spec.ts`.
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
  remove the exception (B12 open issue 1). B13's one-time tips now raise it in unrelated tests: in train 9's final CI a
  tip was up at the axe checks of `u2-presets.spec.ts:57` (on `chromium-landscape`) and of the [GEST-4] @layout overlay
  test (on every layout project), so `ad1a7a1` and `968a877` turn tips off there, as b10-search and the untagged
  [GEST-4] test already do. T10a (one Notifications landmark) fixes it in train 11.
- (B7, B11v, U1) Outside the editor, a PDF import pill or a backup pill covers the `StatusHost` toast: both pill
  stacks use the toast's bottom offset and `--z-toast` and come later in the DOM
  (`src/features/pdf/ui/PdfHost.module.css:4-9`, `src/features/export/ui/ExportSheet.module.css:286-291`; the toast
  adds only `--nen-editor-bottom-clearance`, which is 0 in the library). A sighted user misses the toast while a pill
  shows; VoiceOver still announces it. Four code comments say the pills sit one row above the toast
  (`PdfHost.module.css:1`, `PdfHostUi.tsx:24-25`, `ExportHostUi.tsx:23`, `ExportSheet.module.css:283`). Fix: stack
  the pills one row above the toast, or lift the toast while a pill shows, and correct the comments (T10a review
  issue 4, PF-1).
- (U1, Q2) `SegmentedControl` (`.segBtn` in `src/ui/primitives/Forms.module.css`) gives every segment the same width
  with a 44 px `min-width` that replaces the automatic minimum, so at tablet widths "Touch & Pencil" runs into its
  12 px inline padding (B12 fix round). Size segments by their labels.
- (B12, P1) 10 older `shortcuts.*` keys (`en.ts` 335–345 except `shortcuts.title`) are used only by the lazy
  shortcut overlay and could move to `editor.ts` in a later P1 slice (B12 fix round).
- (B12) 7 older top-level `describe` titles in files B12 extended (`device.test.ts`, `services.test.tsx`,
  `src/ink/index.test.ts`) have no PRD prefix (B12 open issue 3).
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
- (U2, B13) Do the 375 pt preset rename through Settings (`#/settings/toolbar`) in `e2e/u2-presets.spec.ts` and drop
  its `TODO(B13)` (`:435`).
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
  device; G1 wiring re-check, `.shots/G1r/4-focus-puck-full-dark-land1180.png`). The B8 UI check saw faint vertical
  lines about every 256 pt and one horizontal line across the page in every dark WebKit screenshot (tile seams?); it may
  be a headless WebKitGTK artifact. Check on the real iPad (H1).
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
- (U1, B11w) The sync popover is 320 pt wide, not the spec's 348 pt (`08-sync-storage.md` §2): `Popover` defaults
  to 320 pt (`src/ui/overlays/Overlays.module.css:116`). Since T10b (`73dfe5b`) a caller can widen it with its own
  class and the `width` prop, as Elements does at 340 pt (`src/app/editor/elements/ElementsPopover.tsx:589`); the sync
  popover (`src/app/sync/ui/SyncOverlays.tsx:33`) does not do this yet.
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
- (B14, U1) A lazy chunk that fails to load online resolves `undefined`: B14's `vite:preloadError` listener prevents the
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
- (B14) Fixed by T9a's P1b (`6b22573`): offline, a missing chunk no longer raises B14's outdated-build banner
  (`src/app/pwaEvents.ts`, `reportOutdated('preloadError')`) on each failed retry; it rejects to its caller. Still open
  for loaders other than the library sheets: an import that failed while online with the server unreachable is retried
  only on the next mount (no `online` event comes).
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
- (B11v, B13) No E2E checks the Settings backup card (`VersionsAndBackupSettingsSection`) yet, though B13 has added
  `#/settings/sync`: its axe pass and Export and Import clicks are still owed in `e2e/b11v-versions-backup.spec.ts`
  (jsdom covers the card in all three sync states).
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
  512 MiB cap; the Version history notebook selector's native iPadOS picker under `appearance: none`.
- (B3x, X4) A strip that a remote edit covers in the middle of a stroke-mode eraser gesture joins the tape shield only
  when a later batch's candidates include it, so touching the visible tail of an older stroke under that strip removes
  the whole stroke (re-check m2). B3x-fix ruling 1 prescribes this; it needs a concurrent remote edit inside one
  gesture, and one Undo restores the stroke. Possible fix: re-walk the page when a PageChange turns a tape stroke
  covered during a gesture.
- (B3x, Q2) Zoom Box overview slices exceed 8 ms on the dense fixture: p95 27 ms, max 49 ms under load ≈ 39 on 8 cores
  (a quiet-machine p95 near 5.6 ms is an estimate, unverified). Each 512 px chunk's `renderBase` plus `appendInk` runs
  in one step with no deadline check (`src/engine/zoomBox/overviewRenderer.ts:288-297`). Fix: draw a chunk's strokes
  in deadline-sized sub-batches if B1b's `appendInk` composes additively, otherwise a B1b ruling; measure on a device
  (re-check m4).
- (B3x, H1) The X8 report has gaps (re-check m5): the wet-draw p95 (budget 1.5 ms) is not separated from the
  `pointermove` p95, the tape wet-against-committed diff is not reported, WebKit `pointermove` p95 is 4.0 ms (the
  budget), and the shield's first batch took 23.89 ms; all measured under load ≈ 39. Re-measure on a device.
- (B3x) Nits from the re-check: `src/engine/tools/eraser.ts` splits its hit loop (an `eligibleIds` loop plus a second
  loop) outside the B3x region (n3); a tap on the overview with no pointerdown seen still moves the frame (n4); the
  `isTopBand` heuristic in the toolbar-inset measure (`ZoomBoxPane.tsx:188-240`) assumes a top toolbar band (n5).
- (B3x, V1) At 320 pt the Zoom Box pane is 343 px tall, 42 % of the window; V1's layout should revisit it (n8).
- (B3x, U1) The Zoom Box measures the toolbar in the DOM to keep clear of it (B3x-fix ruling 11); a CSS variable
  published by the toolbar should replace the measure.
- (B3x, B12) Bare Enter fires a keymap action even while a widget has focus (Space already does not); B3x guards its
  own action (B3x-fix ruling 4). Offered to B12's owner as a general keymap rule.
- (B3x, G1, V1) The look-alike pen-type segments in the Pen options wait for V1 (B3x review nit 25); any new glyph
  needs Kavin's real-size sheet first.
- (B3x, P1) Lazy-load the Zoom Box (≈ 6 KB gz) and `TapeOptionsPanel` (≈ 0.5 KB gz) on first use; B3x grew the editor
  chunk from 160.6 to 170.4 KB gz.
- (B3x, H1) Unverified without an iPad: real Pencil pressure, tilt, hover and palm; the 120 Hz feel and the grain look;
  implicit pointer capture (P8); VoiceOver names and announcements; an iPadOS hardware Return; overview slice time and
  Split View on a device; a PDF page's pending background in the overview; a remote strip move mid-gesture keeping the
  old outline in the shield session (by reading only); full-suite coverage.
- (B3x, T1) Tighten `e2e/b3x-ink-extras.spec.ts` (re-check 2): each Return asserts only that the frame moved down,
  not one line, so a handler that fires twice would pass; assert each step equals the frame height within 0.5 % (m7).
  The tab 2 overview check waits a fixed 300 ms without confirming that tab 1 has received the remote stroke, and its
  held pen commits a dot on the lift, so the E2E test cannot catch a missing contact-end flush (the unit test
  `inkExtras.test.tsx:565` does); poll tab 1's stroke count first, hold a contact that does not draw, and check a
  pixel at the stroke's place (m8). Also: compare alpha in the wet-against-committed check (n10), assert more than
  half of the 303 samples are ink (n11), and replace `if (dBox && pBox)` with not-null expects (n12).
- (B3x, engine) `ViewportSnapshot` (`src/engine/types.ts:488-492`) has no `xPt`, so the Zoom Box Close check compares
  4 of the 5 camera fields; expose `xPt`, then compare it (re-check 2 n9).
- (B13, B4, V1) At 320 to about 466 pt the closed Welcome overlay covers B4's page indicator on the Welcome notebook:
  none of it can be tapped at 320 pt and 30 % at 375 pt until Skip or completion, and 2.4.11 is met only by an 8 pt
  sliver (re-check m1, `src/app/onboarding/WelcomeOverlay.module.css:20-28`). Fix: lift the compact overlay above the
  indicator row or move it to the top at compact widths, and add the indicator to the E2E box check
  (`e2e/b13/onboarding.spec.ts:110-158`), with a left-hand (`.containerLeft`) case (m7).
- (B13, P1) The onboarding `install` chunk loads on every boot and statically imports
  `@/ui/strings/registerEditor` (`src/app/onboarding/install.ts:5`), so the editor catalogue (9.3 KB gz) is parsed after
  first paint even in a Library-only session (re-check m3). Load it with the first tip, or where the tip renders.
- (B13, P1) Initial JS: B13 adds 2,357 B gz against its base (185.3 to 187.6 KB); its own share is about 1.6 to 1.7 KB
  once the barrel hoist is taken out, over the 1,024 B cap. The coordinator accepted it at the train 9 merge, since
  every ruling 19 lever is applied and no feature was cut. Follow-ups: import `InstallCoachMark` and `buildSeedBundle`
  deeply instead of through the `pwa` and `model` barrels (654 B measured, not the 0.88 KB the B13 note claims, m4),
  and move the boot `hydrateTheme` hint write (`src/app/theme/hydrateTheme.ts:39`) into the install chunk (64 B, n6).
- (B13, B14) When the `install` chunk fails to load, a theme change made in that session applies but is not saved,
  because `persistTheme` subscribes in that chunk (re-check m2). The unhandled `TypeError` itself is fixed in train 9
  (`src/app/compose.ts`, with a `firstRunCompose.test.tsx` case). It belongs with the lazy-loader resilience follow-up:
  B14's `vite:preloadError` listener calls `preventDefault()` (`src/main.tsx:24-27`), so every dynamic import in the app
  that fails online resolves `undefined` instead of rejecting.
- (B13) A rejected Help "Reopen Welcome" is unhandled and not announced: `src/app/settings/sections/Help.tsx:25` uses
  `void reopenWelcome(…).finally(…)`. Add a `catch` that announces the failure, as the Sync handlers do (m5).
- (B13) Test gaps: the parity buttons' negative paths (a failed `history.undo` for ex2, the ex3 and ex4 negatives, and
  "ex5 done only if the zoom rose"); the re-checker's mutant at `WelcomeOverlay.tsx:387` survives (m6).
- (B13, V1) At 320×820 the toolbar capsule covers the Welcome masthead title: the seed's top reserve
  (`src/app/onboarding/welcomeLayout.ts`) does not scale with the fit zoom (m8). At 320 pt the open overlay panel also
  overlaps the toolbar until a canvas tap collapses it (n4).
- (B13) Two tabs that tap "Reopen Welcome" at the same moment can create two Welcome copies: the single flight is per
  tab and the tracking key is last-writer-wins, so one copy goes untracked. Nothing is lost (m10, from code reading).
- (B13) The ex5 pinch keeps its start zoom for 400 ms after both fingers lift (`WelcomeOverlay.tsx:335-343`, a WebKit
  grace added in the fix round) where ruling 4 says "before both fingers lift"; a re-fit that raises the zoom inside
  that window could tick ex5. Accepted as a deviation (m11).
- (B13, B9) The Welcome notebook shows a fixed display date; take it from the install time instead.
- (B13, U1, B9) Settings opens on the route's section; restoring the last-used section was dropped (B13-fix ruling 9).
- (B13, Kavin) The Welcome typo word is drawn from `WELCOME_TYPO_STROKES`, not recorded handwriting, and the exercise
  zones are solid, not dashed: both wait for Kavin's recording and a dashed-border decision.
- (B13, P1) `registerStrings()` has no shared collision guard across catalogues.
- (B13) Nits from the re-check: removing the `registerEditor` import from `src/app/settings/index.tsx:1-2` still
  passes guard 5, because `defaults.ts` reaches it through `@/features/templates` (n1); a stray `// B4` comment on the
  `showToast` import at `src/app/editor/installs.ts:3` (n2); `type PuckCornerSetting` sits between imports at
  `src/app/editor/tools/settings/index.tsx:25` (n3); `docs/notes/B13.md` keeps the original 198.8 KB bundle block
  beside the fix-round numbers (n5).
- (B13, H1) Unverified without an iPad: theme boot in a standalone web app with the `theme-color` status bar; Apple
  Pencil on the Test Pad and in the exercises; VoiceOver names and order; sticky hover on the dark pill; the software
  keyboard and `tipShortcuts`.
- (U2) The preset focus hand-off waits for the toolbar's preset slots to change kind or accessible name. A save
  beyond the bar's capacity (the new preset goes to More), or a change between two unnamed presets that differ only
  in nib angle or stabiliser, changes neither, so the hand-off waits the full 10 frames (about 160 ms) before the
  fallback focus runs (U2-focusfix note; train 8 fixes review, nit U3).
- (U2) A pending preset focus hand-off is dropped for good the first time focus lands somewhere else, even if focus
  then comes straight back to the invoking slot; focus stays where the user put it (U2-focusfix note, round 2).
- (U2, tests) Two variants of the round 3 fix still pass the preset tests: never clearing the captured menu focus
  return after its one pass, and capturing it for Save as well as Remove. The shipped code clears it and limits it to
  Remove, so users see no difference; a bounce test and a bar Save under an open popover would pin both down
  (`presets.test.tsx`; train 8 fixes review, section 7, nit R3-1). Two unit tests would kill nit R3-1's surviving
  mutants: (a) bounce focus back to `menuReturnTo` after its one allowed return, which must cancel the hand-off; (c)
  save from the bar while a non-trapping overlay is open. Also wanted: an E2E 1→0 remove and a pointer Remove
  `:focus-visible` check (U2 focus check, nit 1; exact tests in the note). The JSDoc of `presetDomSignature`
  (`ToolsOverlay.tsx:83`) mentions only filled slots, though the function also covers add slots. The focus candidates at
  `:100`, `:115` and `:127` skip `disabled` but not `aria-disabled="true"`, unlike `:106` (nit 2).
- (U2, a11y) Removing a preset or choosing Update from current gives no polite live-region announcement, unlike
  Save ("Saved as preset {n}") and a duplicate save. After removing an earlier preset, VoiceOver reads only the
  replacement button. Fix: add `toolOptions.presetRemovedAnnounce` ("Removed preset {n}") and
  `toolOptions.presetUpdatedAnnounce` ("Updated preset {n}"), and call `announce()` from the preset menu's Remove and
  Update handlers (`src/app/editor/tools/ui/ToolsOverlay.tsx:492-506`, `:616-645`). From Kavin's gemini-4-neon
  quality check of the U2 focus fix (`docs/notes/U2-focusfix-check.md`, `9dad891`, minor 1). UI follow-up: Opus or
  Neon.
- (U2, robustness) The preset focus hand-off polls for at most 10 animation frames (`PRESET_FOCUS_MAX_FRAMES`,
  `ToolsOverlay.tsx:73-94`, `:175-241`). That is about 167 ms at 60 Hz but only about 83 ms on a 120 Hz ProMotion
  iPad, so a prefs commit delayed by heavy load can outlast it and focus a stale slot. A refactor could replace the
  polling: `ContextMenu` would skip its focus return when an action claims focus (`skipReturnFocus`), and the toolbar
  would focus the target slot in a `useLayoutEffect`. Check on a real iPad in H1 (U2 focus check, minor 2).
- (C6a review spec item, predates C6a) Clear page deletes stroke records the running build cannot read. An older build
  leaves records with unknown flag bits out of the stroke index (`src/engine/spatial/strokeIndex.ts:128-133`), so its
  erasers, selection and scribble never reach them, but Clear page (`src/engine/tools/index.ts:249-270`) counts and
  deletes every stroke id on the page, unreadable ones included. The step is undoable and nothing is deployed yet, so
  today it only matters for future flag bits 9-15. Follow-up: Clear page skips (or counts and warns about) records the
  build cannot decode. Owner: a later engine fix (coordinator).
- (B8, D4) While shown, every B8 banner in `editor.banner` (the S13/M6 resume SafetyBanner among them) covers the
  bottom-start page pill (shared SafetyBanner placement), so the page count disappears while it shows (B8 UI check,
  n8; B8 fix round 3). Owner: D4 (banner placement).
- (Engine, Q1) 808-4,124 `getBoundingClientRect` calls app-wide during a 30-step pan with the player open; no
  baseline. For Q1 (performance) to look at (B8 UI check).
- (B8, H1) Real-iPad check still owed: the iPadOS 26 Safari and Home Screen app microphone-permission paths in the
  new How to fix sheet, and the recorder errors (B8 UI check; B8 fix round 3).
- (B9b) `smartViews` is missing from the collection list of `observeDocHlcFields` (`src/model/yHelpers.ts`; B9b never
  added it), so Smart View `createdAt` HLCs are observed only when read (`readObservedHlc`, `src/model/library.ts`),
  not on `DocStore` load or a remote or tab apply. One-line fix plus a test; owner: a later train fix.
- (B3s, B3x) ADR-0006 §10 (Settings ownership) has no row for the lasso filters, which live in the device keys
  `selection.lassoFilters` (B3s) and `tape.lassoFilter` (B3x, the Study Tape switch); add the row at the next docs
  pass (C-picks docs report).
- (Engine) `renderSelection` (`src/engine/core/engine.ts`) always renders the light tone, so the selection drag
  preview (`transform.ts`) and the PNG that Copy writes to the system clipboard (`clipboard.ts`) may show light-paper
  colours on dark paper (unverified; C-picks docs report).
- (B11v) A malformed `versions` row blocks local blob GC deletion while its notebook is live, or when its key is not a
  version key (V2, by design; the GC report sets `deletionBlocked`). Once its notebook is validly purged, GC ignores
  it, and the purge's row delete or the boot prune removes it (B11v fix round 1).
- (B11v) The Version history sheet pins the local rows it lists (fix round 1, item 6), but a prune that read the rows
  in the same instant as the sheet, before the pin landed, can still delete one row; a Restore of it then fails with
  the restore-failed toast. The sheet does not refresh its list when a version is written while it is open; a
  follow-up could subscribe it to new rows (B11v re-check 1, rulings 2 and 3).
- (B11v) The local version read guard is per tab (`src/storage/versions.ts`; fix round 1, item 2b): a purge in another
  tab does not wait for this tab's restore, which then either finishes from the bytes it holds or fails before its
  first write (unverified on iPad; B11v re-check 1, ruling 1).
- (B13, B14) The install coach mark covers Settings → Sync & storage (major, UX): B13 mounts B14's
  `InstallCoachMark` in the "iPad storage" card (`src/app/settings/sections/Sync.tsx`), but its card style
  (`src/app/pwa/installHint.module.css` `.card`) is `position: fixed`, top right, at `--z-toast` and 440 px wide, so
  in a Safari tab it floats over the Sync card and takes the taps meant for "Sign out" until it is closed. Follow-up
  (UI, Opus or Neon): an inline variant for the Settings mount. `e2e/b11w-sync-sign-in.spec.ts` (S7) dismisses it
  until then. Found by the train 9 pre-flight.
- (B13, B11w) On a new iPad the first run seeds and opens the Welcome notebook, so the Library is never empty and
  B11w's empty-state "Restore from Google Drive" action (`src/app/library/index.tsx`) never shows. Restore still
  works through the sidebar's Turn on sync. Follow-up (UI, Opus or Neon): offer Restore while the Library holds only
  the Welcome notebook. Found by the train 9 pre-flight.
- (B13, U1) The shortcuts tip fires on the first hardware keypress even when that key is ⌘/
  (`src/app/onboarding/tips.ts` `recordHardwareKeypress`), so "Tip: Press ⌘/ anytime for keyboard shortcuts" shows
  over the shortcut overlay it advertises. Follow-up: skip the tip when the keypress opens the overlay. The tip toast's
  missing landmark is covered by the (U1, Q2) `StatusHost` entry. `e2e/gestures-keyboard.spec.ts` [GEST-4] turns tips
  off until then. Found by the train 9 pre-flight.
- (B13, U1) A tip's announcement can replace the announcement of the action that triggered it. The first hardware
  shortcut on a device (say ⌘Z) queues the one-time shortcuts tip, whose toast announces through the same single
  polite live region (`src/ui/a11y/liveRegionBus.ts` keeps only the last message). When the tip lands after "Undid
  stroke", a VoiceOver user may hear only the tip. This made `e2e/gestures-keyboard.spec.ts:208` time out at `:220`
  in the D4a and D4b gates; that test now turns tips off (`39c21b5`). Follow-up: show a tip only after the live region
  has been quiet for about a second, or queue announcements with a short minimum dwell. Found by the train 10 triage.
- (B2, Q3) A page deleted forever on another iPad loses this iPad's unuploaded strokes on it when its notebook is then
  deleted forever too and both deletions arrive in one pull: the notebook-level recovery copy skips validly purged
  pages (`src/storage/purge.ts`, about lines 949 to 956) and the page doc is purged after it, against D8
  (ARCHITECTURE §9, ADR-0003 §10). Found by the Q3 review (issue 3, reproduced at the train 9 base); the Q3 fix round
  (train 10) fixes it.
- (B2, Q3) A page that its notebook does not list (likely a crash between the page's commit and the notebook's commit,
  inferred) loses this iPad's unuploaded strokes when the notebook is deleted forever on another iPad: the purge
  sweep's recovery copy takes only the pages the notebook lists, but the sweep also purges the unlisted page with the
  notebook (`src/storage/purge.ts`), against D8. Found by the Q3 fix round (Q3-F4, reproduced at the train 9 base);
  the same round (train 10) fixes it.
- (B10, B5) Typed-text search reads text boxes with its own walk over the Yjs fragment
  (`src/features/search/sources.ts`), not B5's `plainTextOf`, so a later change to B5's text model can drift from what
  search indexes. Follow-up: switch to `plainTextOf`. Found by the B10 review.
- (B10, B1b) Recognised handwriting does not label the page's "Handwriting" image for screen readers yet: B10 R11
  waits for B1b's `PagesApi.setInkLabel`. Follow-up: wire it once it exists. Found by the B10 review.
- (B10, B4) Search results show a page-number paper tile, not a preview of the page (B4 thumbnails are not wired into
  `SearchResults`). Follow-up (UI, Opus or Neon). Found by the B10 review.
- (B10, Q1) Search and recognition speed on a real iPad is unmeasured: the p95 of a query over 10,000 pages (one-letter
  prefixes especially) and the time to recognise one line. Q1 measures both. Found by the B10 review.
- (B3e) Elements tests: the CSS token guard reads only `tokens.css`, so a module-local custom property fails it; the
  chip check runs at 1024 pt only and ignores alpha; no E2E covers Escape mid-drag, a drag from the Sheet or the
  backdrop restore (B3e re-check 3, RC3-2).
- (B3e) Elements tests: the card menu's unit test pins neither the 20 pt margin nor the upward flip; the E2E's edge
  band measures the inner list (7 pt inset) and opens only the first card's menu; no test covers a tap outside the
  menu, a resize, the rename field's keys or its place in WebKit; the in-app Reduce transparency check sets the
  attribute by hand (B3e re-check 4, RC4-5).
- (B3e) The `.nenbackup` Elements tests have no 0-stroke skip case and no 4 MiB case, and `elementsSkipped` does not
  separate id collisions from 0-stroke records (B3e re-check 1, N3).
- (B3e) The Elements popover's read-only state checks the current page, while a stamp targets the page under the
  viewport centre or the menu point; when only one of them is read-only, the cards and the result disagree (B3e
  re-check 1, N5).
- (B3e) Untested: Reduced Motion, focus return, editing after a stamp and a real lasso drag; the "Element 1 in full"
  check sees horizontal overflow only (B3e re-check 1, N7).
- (B3e) The tap that closes the Elements card menu also does what it lands on: with a card menu open, a tap on
  another card stamps that element and closes the popover or Sheet, and Close, the colour switch and Save selection
  act the same way (`src/app/editor/elements/ElementsPopover.tsx:302-325`). Older than T10b, which made a tap outside
  the menu the normal way to close it; the stamp can be undone. Fix: ignore the next `click` once (a one-shot
  capture-phase listener) when an outside `pointerdown` inside the dialog closes the menu, with an E2E step (T10b
  review, issue 1).
- (B3e, tests) The RC4-1 E2E (`e2e/b3e-elements.spec.ts:917-948`) still passes on WebKit without the
  `scrollIntoView` call it guards (`ElementsPopover.tsx:246-248`). Fix: seed three elements, open Elements at
  320x800, rename the first and the last card, hit-test the field with `elementFromPoint` against the scroller's box,
  and check that the test fails on `webkit-landscape` without `scrollIntoView` (T10b review, issue 2).
- (B3e, D4c) At 320 pt the Elements rename field ends flush with the scroller, so the bottom of its focus ring is cut
  off. Fix: `scroll-margin-block: 4px` on `.renameInput` in `src/app/editor/elements/ElementsPopover.module.css`,
  which D4c owns (T10b review, issue 3).
- (B3e, tests) T10b test gaps: no test sees `trigger.focus()` (`ElementsPopover.tsx:317-319`) and only the E2E guards
  the outside `pointerdown`'s `preventDefault` (add a unit assertion; drop `trigger.focus()` or say why it stays);
  the outside tap runs at 1024 pt only, not at 320 and 506; the toast `toHaveCount(0)` check does not show that a
  toast was up; one test covers five items; nothing covers the Escape owner's release on unmount (T10b review, issues
  4 and 6).
- (U1) `Popover`'s measured-width path (`src/ui/overlays/Popover.tsx:178-190` and `:206`) duplicates the `width`
  prop that Elements passes (`ElementsPopover.tsx:589`), is untested, and reads `getBoundingClientRect()` on every
  render of an open non-compact popover. Fix: keep one mechanism (T10b review, issue 5).
- (D4) `src/design/tokens.css` (generated from `docs/design/tokens.json`): the `prefers-reduced-transparency` block
  (`:613-624`) and the `prefers-contrast: more` block (`:635-649`) use (0,1,0) selectors, so under a dark system
  appearance the (0,2,0) system-dark rule (`:341-342`) wins when the theme is System or Dark: the glass stays (about
  90% alpha, 22 px blur), the scrim stays translucent, and the high-contrast border, text and focus-ring overrides are
  lost. The in-app Reduce transparency setting works. Safari lacks the Reduce Transparency media feature (MDN;
  unverified on iPad) but supports `prefers-contrast` (B3e re-check 3).
- (B8) With Settings open as a sheet over an editor that shows the storage-full banner, `applyClearance` also removes
  `--nen-audio-banner-top` (`src/features/audio/ui/bottomClearance.ts:35-38`), so the inert, dimmed recording pill
  sits on the dimmed banner behind the scrim until Settings closes (B8 re-check 3, Ru2).
- (B8, tests) B8g sections 4 to 8 (`e2e/b8-audio.spec.ts:865-1019`) and its bottom-dock check at 1180 (`:853-860`)
  each check one 8 s toast at several widths; T10c gave only sections 1 and 2 a fresh toast per width (Ru3). The
  margin was at least 5.5 s at load average 45, so the risk is a flaky run, not a false pass. Fix: a fresh toast per
  width where the loop does not depend on one banner session, or a longer test-only toast duration (T10c review,
  issue 3).
- (B8) Dragging the toolbar into the bottom dock measures the capsule while it is still sliding in, so the 76 pt
  fallback stays published until the next window resize (`src/app/editor/audio/fills.tsx:142-159`); invisible while
  the island height is fixed at 52 pt. Fix: measure again on the toolbar's `transitionend` (T10c review, issue 4).
- (B8, U1) Any `ToolbarCapsule` rendered without a `label` is marked `data-nen-toolbar="writing"`
  (`src/ui/toolbar/ToolbarCapsule.tsx:431` and `:440`), and the fills helper takes the first marked element; today
  only EditorChrome's label-less capsules carry it. Fix: an explicit prop that EditorChrome sets, when EditorChrome is
  next in scope (T10c review, issue 6).
- (B8) A recording start failure right after Stop waits behind the 8 s Saved toast
  (`src/features/audio/constants.ts:22`) in the shared FIFO toast queue (`src/app/status/toasts.ts:50-109`) (B8 fix
  round 3, Rn5).
- (B8) `formatSpokenDuration` (`src/features/audio/constants.ts:384`) and the "of" in the scrubber's `aria-valuetext`
  (`src/features/audio/ui/AudioPlayerBar.tsx:300`, `:505`) are hard-coded English (B8 fix round 3, Rn6).
- (B8, tests) `src/features/audio/replay.test.ts` "… low p95 latency" asserts a wall-clock p95 below 25 ms. Under
  `nice -n 10` at a load of about 50 it failed 3 of 11 runs (30.6 to 51.3 ms): 2 of 5 on B7's head and 1 of 6 on
  `c8ac422`, which has no B7 code (B7 fix round 1).
- (B3, D4c) The custom colour square in the pen colour picker shows no gradient (inferred from the CSS rules, not yet
  seen in a shot): its inline background (`src/app/editor/tools/ui/ColorPicker.tsx:321`) reads `var(--surface-canvas)`,
  which `src/design/tokens.css` never defines (since `f038ae5`), so the whole inline `background` is invalid at
  computed-value time. The same name leaves the stroke preview (`.strokePreview`, `ToolsUi.module.css:180`) without its
  background. D4c fixes both (`a523b57` on `Kav-1n/d4c-editor`, lands in train 11): the square's end colours come from
  the hue, and the preview uses `--bg-surface`. Found by the coordinator from D4a's `KNOWN_UNDEFINED` list.
- (Tooling) The incremental `tsc` in `scripts/check-changed.sh` can report errors that the full `npm run typecheck`
  does not: on train 9 it flagged `drawImage` and `fillRect` on a `getContext('2d')` result in
  `src/features/images/codec.ts` (fixed by narrowing in `50038de`). Likely cause (inferred): overload matching on a
  union follows type-creation order, which differs between incremental and clean builds. The full typecheck decides.
  Found by the coordinator in the train 9 checks.
- (B7, Q1) B7's PDF rasters have their own 96 MB LRU (`RASTER_POOL_BYTES`, `src/features/pdf/constants.ts:16`),
  outside the engine's 250 MB tile pool (`POOL_CAP_BYTES`). The worst case is 346 MB against ADR-0002 §6's 250 MB.
  The 500-page browser peak is unmeasured (the review's unit probe peaked at 94.2 MiB). Follow-up: let
  `BackgroundEnv` charge rasters to the shared pool, then measure in Q1 (B7 review #3).
- (B7, PRD §5.8 `PDF-2`; owner decision 2026-12-09) A realistic 20-page export is 4,740.1 KiB. Its counted part is
  2,834.1 KiB, 2.98× the 950.7 KiB budget, and uniform-width pens are up to 8.2× their budget, because every stroke is
  a filled outline. B7f, after feature-complete, writes the constant-width pens as stroked centrelines with width `w`
  (RDP tolerance 0.3 pt) and measures; then the coordinator sets the `PDF-2` budget (owner decision 1A; B7 review
  #4). The pencil already exports as a solid soft stroke by default (`bodyOnly`, owner decision 2A, `645adbb`). The
  centreline export is in progress in B7f (train 11).
- (B7, B11w) PDF backups pick Drive or local from B11w's public status, which cannot show three windows: a stash
  recovery still pending (it reads as `syncing`), the binding check (`bindingState` `'unknown'`), and
  `auth.account.sub` differing from the bound account. In those windows compose hands out the Drive writer. B11w's
  `writeExport` waits for `recoverySettled` and `ensureBinding()`, then throws "Sync is off" when its gate is shut, so
  Drive is never written early, but such a notebook counts as a failed backup rather than a local save. Follow-up: a
  gate query on B11w's public API, and disabling "Export PDF backups" during Reconnect (B11w).
- (B7, U1) The interrupted-import notice sits outside a landmark, like every toast (see the (U1, Q2) `StatusHost`
  entry).
- (B7) Smaller follow-ups from the B7 review's audit: PDF drag-and-drop import (B7 or B9; `PDF-1` does not need it);
  faint tile seams every 1024 px and an unresolved `darkPaperHex` on dark PDF pages (Engine); `pageOrders(prev, next,
  n)` belongs in `@/model`, and PDF pages carry a redundant default `template` (Model); the WebKit anchor-download Save
  on iPad Safari is unverified (`src/platform/web.ts:396-410`, H1) (B7 review, item 8; B7 re-check 1).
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
- (Q3, test harness) `newDevice` (`e2e/sync/app.ts:341-366`) does not set `__nenSkipFirstRun`, which the fixture sets
  (`e2e/support/test.ts:104`), so a second device opens the first-run Welcome notebook. `e2e/q3-faults.spec.ts` works
  around it with `skipFirstRun`.
- (Q3, test harness) FakeDrive has no delay fault, so no E2E test can hold a Drive request open across a new pen
  contact; E4's Drive client gate (`src/sync/engine/factory.ts:320`) and apply quiet (`src/sync/engine/pull.ts:379`)
  have no browser guard.
- (Q3, test tooling) Playwright's WebKit build returns from `page.close({ runBeforeUnload: true })` at once but keeps
  the page alive until the context closes, so `pagehide` never runs and Web Locks stay held. Close a tab with
  `page.goto('about:blank')`, then `page.close()` (`closeTab` in `e2e/q3-faults.spec.ts`). No other spec uses
  `runBeforeUnload` today.
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:221–263` checks only the computed `font-family`, so it passes if the Inter face
  fails to load; assert the FontFace `status` after `document.fonts.ready` (not `document.fonts.check`) (D4a review
  §12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:265–329` reads only the first wordmark lockup; the hero mark (20px, `--shadow-md`,
  accent container) and the compact mark have no E2E guard (a 20px → 10px hero mutant stays green) (D4a review §12).
- (D4a, D4d) `src/design/cssVars.test.ts` counts a declaration anywhere in `src/**/*.css` and skips TS/TSX inline
  `var()` and `index.html`; add a TS/TSX `var()` scan and, if wanted, a per-module check for module-local names (D4a
  review §12).
- (D4a, D4c or Q2) Dark `text.tertiary` on `bg.pressed` is 4.13:1 on `.menuShortcut` in a pressed menu item
  (`src/ui/overlays/Overlays.module.css:315–319`, :232–233; fine pointer only, transient); use `--text-secondary` there,
  as `.menuItemActive` does (:323–324) (D4a review §12).
- (D4a, Q2) Dark `border.control` on `bg.pressed` is 2.70:1 inside pressed secondary buttons and steppers
  (`src/ui/primitives/Button.module.css:32–34`, `Forms.module.css:185`); the outer boundary stays ≥ 3.23:1, so Q2
  confirms the 1.4.11 reading (D4a review §12).
- (D4a, D4c) `src/ui/toolbar/Toolbar.module.css:514` names the old `#2c273c` / `#322f3f` / `#4b4561`; the idle preset
  ring (`--glass-rt-border`, :516–529) is now `#32323C` on `#202025`, 1.28:1 (base 1.59:1) (D4a review §12).
- (D4a, Q2 or D4c) Light `text.tertiary` on `bg.selected` is 4.43:1 on the active TagChip count
  (`src/ui/primitives/Indicators.module.css:63–64`, :91–94); older than D4a, which raised it from 4.30 (D4a review §12).
- (D4a, D4c or a G task) `scripts/icon-sheet.ts` `THEMES` (:272–299) and the sheet page (:737) hard-code the pre-D4
  chrome (`#f8f7fc` / `#191820` app, `#ffffff` / `#222129` surface, `#d6d2e3` / `#322f3f` borders); nothing runs it, so
  the next icon sheet would show glyphs on the old chrome. Take the values from `THEME_COLORS` (D4a review §12, nit 12).
- (D4a, D4d) `e2e/d4-shots.spec.ts:105–107` seeds cards that tie on "Last edited", so the card order changes between
  runs and between shot sets (again in the CP-19 sets); seed distinct timestamps (D4a review §12, nit 9).
- (D4a, D4b) `docs/design/screens/01-library.md:20–21` gives a 24 pt main gutter (312 / 292 pt), but `.main` pads with
  `--size-edge-band` 20px (`src/app/library/Library.module.css:22`) (D4a review §12, nit 10).
- (D4a, H1) Inter replaces SF Pro as the UI face on iPad: check the cold-boot font swap and label widths at 320 pt and
  in Split View, for example the Pen options segmented labels of the (G1, D4c) 320 pt entry (D4a review §12).
- (T9a, B14) P1c, not taken for train 10: B14's `vite:preloadError` listener still calls `preventDefault()` online
  (`src/main.tsx`), so a chunk that fails to load online resolves `undefined`. Never preventing it, online included, and
  gating only the banner would leave no `undefined` anywhere; it is a wider B14 change, and the
  `e2e/pwa-shell.spec.ts:519` assertion (`[true, true]`) flips to `[false, false]` (T9a note, P1).
- (T9a, B14) P1d: raise "updated in another tab" only after confirming that a new build is live, for example by fetching
  `index.html` with `cache: 'no-store'` and comparing the entry script hash (a URL check is not portable: WebKit's error
  carries no URL). It closes what P1b leaves open: behind a captive portal or on Wi-Fi without internet
  `navigator.onLine` stays true, so the false banner can still appear; so can a load that fails in the instant before
  `onLine` turns true, or one in the immediate `online` re-warm of the library sheets. More code and a design decision
  (T9a note, P1 and open points).
- (T9a, U1) No root error boundary: one render error blanks the app. Add an error boundary or
  `createRoot(…, { onUncaughtError })` in `src/main.tsx:88`; the fallback UI needs design and copy (T9a note, P4).
- (T9a, B10, B7) Search (`src/features/search/client.ts:46-70`, `runtime.ts:67`) and the PDF text job
  (`src/features/pdf/lateBoot.ts:148`) need handling for a failed lazy load, including the `undefined` that an online
  failure resolves, so that they retry later (T9a note, P4).
- (T9a, B10, tests) A search runtime load can start while the page unloads: the scheduler runs pending waits at once
  when the document hides (`src/lib/scheduler/index.ts:89-99`), so the search client's quiet wait
  (`src/features/search/client.ts:73-75`) imports the runtime during a reload or a navigation to Google, which then
  cancels it. WebKit logs the cancelled load as a JavaScript console error ("Cannot load … due to access control
  checks."), which Playwright reports as a page error: train 10's CI failed the Reconnect test this way
  (`e2e/b11w-sync-status.spec.ts:274`, `:289` after the allowance) (it failed 1 of 2 runs alone). Harmless to the user.
  `9f1ca45` allows such cancelled loads (a JS chunk, or Google's token request as in train 9's CI) in "the hour runs
  out" only. Follow-up: start no lazy load while the page is hidden (wait for `visible`), in the search client or in
  `scheduler.quiet()`.
- (T9a, D4b) In portrait the status host (fixed at 84 px, centred) covers the library header's sync chip, Open sidebar
  and Library options, and the `anotherTab` banner has no dismiss, so all three stay unreachable while it shows. The R10
  gate (`e2e/support/geometry.ts`) does not check banners covering controls. D4b moves the host, for example below the
  library header: layout only, no copy (T9a note, P3; coordinator ruling).
- (T9a, tests) Optional: a global `actionTimeout` in `playwright.config.ts`, so that a control covered by a banner fails
  fast in every spec instead of at the test timeout (test #350 waited 12 min). A global change, so T9a only flagged it
  (T9a note, P4).
- (T9a, tests) `EXPECTED_OFFLINE_ERRORS` (`e2e/sync/app.ts:80`) does not allow the keymap's `[keymap] load failed`
  console line (`src/app/keyboard/lazyKeymap.ts:174`), so a B11w device that goes offline before its keymap chunk loads
  fails the error guard. Not seen; it was the same before T9a, with a different message (T9a note).

## Platform constraints to track (from early research; verify in Phase 1)
- No Mac/Xcode on the dev machine: native iOS builds can only be produced on cloud macOS CI (needs user OK).
- Web apps cannot block iPadOS system gestures (screen edges, 4/5-finger multitasking, Pencil corner swipes).
- Apple Pencil double-tap / squeeze are not exposed to web content (native shell needed).

## Resolved
- (U1, Q2) Every toast was capped at about 50vw: `.toast` in `src/ui/overlays/Overlays.module.css` used
  `inset-inline-start: 50%` with a translate, so shrink-to-fit halved the width, and at 320 pt the pill became a
  near-circle with one word per line (B12 open issue 2). B8's fix gives it `inset-inline: var(--size-edge-band)`,
  `margin-inline: auto` and `inline-size: max-content` under the `min(440px, …)` cap, a smaller radius (`--radius-lg`),
  and an icon and action that do not shrink (`031c967`, merged `81f4fa9`; merge train 9 `3e87139`, CP-19).
- (T9a, B14, B11w) Train 9's final CI (`50038de`): `e2e/b11w-sync-status.spec.ts:350` (a corrupt file is quarantined)
  timed out once on `webkit-portrait` behind the "NotEnoughNotes was updated in another tab" banner. Cause: the library
  sheets' idle warm-up failed inside the test's offline window, and B14's `vite:preloadError` listener reported the
  failed chunk as an update. Fixed in T9a: offline, a failed chunk raises no banner and rejects to its caller (P1b); a
  lazy sheet that fails to load closes, toasts and retries (P2); the B11w tests fail fast on the banner (T3) (`6b22573`,
  `809dad5`, `c6e77b9`; T9a, train 10).
- (P1, Q2) A cold library sheet open whose chunk failed to load left the panel set with nothing rendered and no toast,
  and tapping the same opener again did not retry (P1 review M1, probe B-P4). T9a's P2 treats a rejected load or a
  module without a component as a failure: the panel closes, `library.operationFailed` is toasted, the next tap remounts
  and retries, and the sheets warm again on `online` (`src/app/library/lazySheets.tsx`, `lazySheets.test.tsx`;
  `809dad5`; T9a, train 10).
- (B3e) When its right-edge clamp engaged, the Elements popover ended flush with the window's edge: `Popover` positioned
  it as 320 pt wide while it is 340 pt (B3e re-check 3, RC3-3). `Popover` now takes a custom or measured width, and the
  340 pt Elements popover keeps the 20 pt edge band (`73dfe5b`, E2E `5ac2d51`; T10b, train 10).
- (B3e) At 320 pt the Elements rename field could open out of sight (WebKit did not scroll the Sheet to it), and a save
  toast could cover it (B3e re-check 4, RC4-1). Opening the field now scrolls it into view and dismisses pending save
  toasts (`6dd6c7f`, E2E `5ac2d51`; T10b, train 10).
- (B3e) The Elements card menu kept its place after a resize or rotation (B3e re-check 4, RC4-2). It now closes on a
  viewport resize and on a Popover ↔ Sheet switch (`bc78824`, E2E `5ac2d51`; T10b, train 10).
- (B3e) In the Elements rename field, Escape also closed the popover or Sheet, and Enter left focus on the page body
  (B3e re-check 4, RC4-3). The field registers an Escape owner while renaming, and Enter and Escape return focus to the
  card's "…" button (`7ef1bfb`, E2E `5ac2d51`; T10b, train 10).
- (B3e) A tap elsewhere in the Elements popover did not close the card menu, which covered Close at 320 and 506 pt (B3e
  re-check 4, RC4-4). An outside `pointerdown` now closes it and returns focus to its "…" button (`ec0da4b`, E2E
  `5ac2d51`; T10b, train 10).
- (B8) The bottom-docked toolbar was found by its English aria-label "Writing tools" (else the first
  `[role="toolbar"]`), and its ResizeObserver kept the element found first (B8 re-check 3, Ru1). It is now found by a
  `data-nen-toolbar` attribute and observed again after a remount (`d9e6d66`; T10c, train 10).
- (B8, tests) B8g rode one 8 s toast across 5 widths and another across 4, and below 744 pt `startToolbarRecording`
  waited for "More options", which the wide layout also shows (B8 re-check 3, Ru3). B8g now takes a fresh toast at each
  width, and the helper waits for the narrow row (`885cd0c`; T10c, train 10).
- (B8, tests) R10 asserted only that focus was not on `<body>` after closing a player opened from the Saved toast's Play
  (B8 re-check 3, Ru4). It now pins focus on the Recordings pill with `toBeFocused()` (`00fbdd4`; T10c, train 10).
- (B7, tests) `src/features/pdf/csp.test.ts` scanned whatever `dist/` held, and the CI runs the tests (stage 5) before
  the build (stage 6), so a `dist/` left by an older tree failed it while the code was fine. The scan is removed;
  `check:dist` covers the built output (`2ccdd5a`; T10c, train 10).
- (B7, B8) Compose step 6 kept B8's own `createLateRequestBlob(() => services.sync)` for audio's `requestBlob` (B7-int
  issue 2). It now reuses region B7's `requestBlob` (`c902098`; T10c, train 10).
- (B3x, B3) Return at the bottom of a page never wrapped to the next page at high zoom: `camera.restore` snaps the
  frame to device pixels, which left `frame.y` up to about 0.2 pt short of the edge that `stepFrameNewLine` tested with
  a 1e-3 tolerance. The edge tolerance in `src/engine/zoomBox/math.ts` (Return and the previous-line step) is now
  1 pt, with a unit test (`3e12fb5`, B3x fix round 2, in train 9).
- (B3x, U2) U2 moved `presetIcon` into `src/app/editor/tools/presets.ts`, and when B3x merged that code (`41a339c`)
  the B3x region of `PRESET_TOOL_META` stayed empty, so a Pencil preset showed the generic pen icon and the name "Pen"
  (re-check 2 m6). Fixed in train 9 (`9da838e`, `072b907`), with tests for the icon, the name, the accessible label
  and the More-menu detail.
- (U2, CI) WebKit's U2 [TOOL-2] preset case (`e2e/u2-presets.spec.ts:57`) failed on webkit-landscape in ticket 162:
  after the third preset was removed, the add slot that took its place did not get focus (`:202`). The focus hand-off
  ran in one animation frame and could find the toolbar before React committed, so it focused the stale preset
  button, which React then replaced, and focus dropped to `<body>`. Round 1 (`4ee42af`) waits until the toolbar DOM
  shows the change, at most 10 frames. Round 2 (`b7ffc7d`) drops a pending hand-off as soon as focus lands anywhere
  but the page, the closing menu or the invoking slot, and gives each request its own 10 frames, so a late frame can
  no longer pull focus to another preset. Round 3 (`a859879`, merged `ce226d3`; merge train 9 `3e87139`, CP-19) lets
  a pointer-opened menu's own focus return pass once on Remove, so that return no longer cancels the hand-off and
  leaves focus on `<body>` (`ToolsOverlay.tsx`; jsdom tests reproduce all three races; re-checks `4cdba53`,
  `a69061f`).
- (B3) Pencil tool (codec tool 5) is deferred: B1p's pencil model is merged (`eaff126`); B3x wires the tool. Done: B3x's
  `createPencil` (`src/engine/tools/pen.ts`, `1434953`) draws codec tool 5 and is registered in
  `src/app/editor/installs.ts` (merged `fc3964d`; merge train 9 `3e87139`, CP-19).
- (B13) U1 control colours (the primitives with a 175 ms colour transition, such as `Button`) lag the page
  background by about 175 ms during a theme switch, so a screenshot or an axe run right after a switch can catch
  mid-transition colours (`e2e/support/axe.ts` waits for running transitions, B9-fix2 ruling 9). B13 suppresses
  transitions during theme changes (B13 §3 item 1). Done: `bindThemeToDocument` (`src/app/theme/applyTheme.ts`) sets
  `data-theme-switching` for two frames on each theme switch, and `src/app/theme/theme.css` turns transitions off under
  it (`8fca43d`, merged `34191be`; merge train 9 `3e87139`, CP-19).
- (B12, B13) The GEST-3 E2E, the Settings gesture rows and the Test Pad are mounted by B13; the Test Pad chunk must
  register the editor catalogue because `testPad.ts` uses `editor.scribbleEraseLabel` (B12 follow-ups). Done:
  `src/app/settings/sections/Gestures.tsx` mounts the gesture rows and the Test Pad, `e2e/b13/settings.spec.ts` has the
  [GEST-3] case, and the Settings chunk's entry (`src/app/settings/index.tsx`) imports `registerEditor` for the Test Pad
  (`8fca43d`, fix round `6f65428`, merged `34191be`; merge train 9 `3e87139`, CP-19).
- (B2w, T1, Q3) The VersionError half of `e2e/b2w-boot.spec.ts:465` (was `:451`) boots to the library in about 3 of
  20 WebKit runs (5 of 60 in T1's repeat): the `addInitScript` override of `indexedDB.open` was not in effect for that
  load. No app bug is known; WebKit's GC probably collects the unrooted expando on `globalThis.indexedDB` (T1 review).
  Q3 fixes the test: `Object.defineProperty` on `globalThis`, or override `IDBFactory.prototype.open`. Done: the test's
  init script now overrides `IDBFactory.prototype.open` instead of setting an expando on `indexedDB`, after the case
  failed in ticket 223 on WebKit portrait (`02a20bc`; merge train 9 `3e87139`, CP-19).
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
