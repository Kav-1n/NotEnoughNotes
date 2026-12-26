# Known issues and limitations

Open bugs and platform limitations. Workers may append entries under **Open** (one line each, with task ID);
the coordinator moves them to **Resolved**.

## Open
- (B0) Playwright WebKit on Windows aborts offline `page.reload()` before service-worker interception, so the offline
  reload E2E runs on Chromium only; WebKit asserts SW registration + precache. Re-check on a real iPad (B14, H1).
- (B0) Informational `npm audit` reports 4 moderate dev-only advisories (`glob`/`minimatch` inside
  `workbox-build@7.4.1`, pinned by ADR-0005 §1). The production gate (`--omit=dev`, high) reports 0. Re-checked at S1
  (2026-12-09, `d781bd2`): unchanged.
- (B1p) A crafted stroke record below the decode caps can take about 0.75 s to outline (bounded; re-check
  `c80d767`). Short-circuiting the `windowEnd` and spent loops could halve it with identical output. Grain
  appearance on a Retina iPad and the hardware time budgets are unverified until B3x and Q1.
- (B3s, C2b) WebKit `ClipboardItem` PNG write inside a user gesture is unverified on iPadOS; B3s records the result, Q1
  confirms on a real iPad (unverified). Since C2b, Copy waits up to 3 s for the text fonts (`FLAT_FONT_WAIT_MS`,
  `src/features/text/flat.ts:17`); the clipboard write still starts inside the tap (`docs/notes/C2b.md:13-14`,
  `:132-134`; WebKit E2E `e2e/c2b-text-canvas.spec.ts:842`), but whether iPadOS keeps the gesture through that wait is
  unverified.
- (B3s) Two engine constants repeat `INPUT_CONFIG` values as literals: `SNAP_TOLERANCE_DEG = 5` in
  `src/engine/selection/shapeEdit.ts` and `TAP_TOLERANCE_PT = 8` in `src/engine/selection/constants.ts` (same values
  today). Import them from `INPUT_CONFIG` (B3s re-check nit R1).
- (B3s) `moveSelectionToPage` (`move.ts`) relies on `state.ts` having filtered strokes with `codec.canRender`; add the
  same check as `clipboard.ts` so it defends itself (B3s re-check nit R3).
- (B3s) Kept as built for Q2 to check with VoiceOver: native `disabled` on U1 rows and Steppers (a disabled control
  leaves the focus order), the Stepper's value change is silent, and the vertex handle `<title>` is hidden.
- (B3s) In landscape (1180 × 820) the selection More menu is capped above the bar, so its Size Stepper needs a scroll:
  put Size first in More, or let More widen into two columns. A capped popup also sits flush under the top tool pill; an
  8 pt gap needs a coordinator ruling because it moves the bar's flip point (V1 carried it untouched,
  `docs/notes/V1.md:293`).
- (B3s, Q1) The 1,000-stroke transform misses its budget on the server: bake and encode take 38.04 ms p50 and 59.51 ms
  p95 (node, Q1's queued run at load 32.8) against a 20 ms budget, and 27.5 to 54.4 ms in dev runs depending on load. Q1
  follow-up 2's queued run (train 12) measured 30.64 ms p50 and 35.79 ms p95 at load 18.2, still over 20 ms. The browser
  worker round trip and WebKit were not measured (B3s-fix ruling 16); the iPad protocol's optional `P-XFORM` check
  (lasso about 1,000 strokes, drag and drop) measures it on a real iPad (H1). Q1's review ranks it fourth: verify on the
  iPad and optimise if it is over 20 ms there (Q1 note, deferred item 5, follow-up 2).
- (B3) `EditorScreen.tsx` passes a controlled `moreOpen` to `EditorChrome` and sets `pointer-events: auto` on the
  `<header>` while More is open, so More items are clickable over `<main>` (accepted, B3 ruling 14). U1 follow-up:
  `EditorChrome` handles that layering itself.
- (B4) Page rotation (`page.rotate90`) is not in v1: PRD `PAGE-2` does not ask for it and rotating every stroke, item
  and PDF background is a risky bulk rewrite (B4 ruling N7). Backlog; V1 Phase A removed the Rotate rows from
  `05-pages-templates.md` (`5dfc7c2`, train 12).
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
- (B2w) Device settings remove the row when the user selects the current default. That choice follows any later default
  change. Kept by Coordinator Ruling R2 (the ADR-0003 §1 behaviour and the D7 recovery path stand), so V1 did not change
  it (`docs/notes/V1.md:295`).
- (B2w) Explicit exports and exports from the current route can include trashed notebooks. The last-opened fallback
  skips them. Kept by Coordinator Ruling R2 (the ADR-0003 §1 behaviour and the D7 recovery path stand), so V1 did not
  change it (`docs/notes/V1.md:295`).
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
  chromium-landscape, [ONB-1]'s keyboard run (`e2e/b13/onboarding.spec.ts:490`) reached the Welcome notebook through
  Help → Reopen Welcome, but the overlay did not show within 15 s (`:528`), and the trace records no request for the
  overlay's lazy chunk after the test's reload, so the gate (`src/app/onboarding/install.ts:122-145`) most likely
  rendered nothing. Cause not found (unverified: the gate and the overlay subscribe to `onboarding.completed` in an
  effect, which misses a change made before the effect runs). Follow-ups: give the update status a longer wait or stub
  `reg.update()` in SET-2; if SET-1 recurs, trace the radio click; read `onboarding.completed` with
  `useSyncExternalStore` in the gate and the overlay.
- (CI) Train 13's final CI on `0ab1b166` (2026-12-10, load 13–31 on 16 vCPU, ten shards shared between the two
  queue slots): two tests failed, then passed 2 of 2 alone. On webkit-landscape, [HF3-2]
  (`e2e/hf3-hold-snap.spec.ts:516`, the highlighter case at `:543`) recorded the tip pulse removed 607 ms after it was
  added, against a 600 ms bound (`:448`): the pulse's 280 ms removal timer (`src/engine/overlay/tipPulse.ts:126`) ran
  about 330 ms late. On webkit-portrait, `e2e/d4d-contrast.spec.ts:541` failed on the `[keymap] load failed` error of
  the (B14, tests) entry. If HF3-2 fails again, give its bound more room under load (test infra).
- (B1b, post-v1) Undo and redo do not briefly highlight the changed bounds (B1b-fix ruling 6.2). V1 left it out of scope
  (engine code, outside V1's paths) and carried it as post-v1 (`docs/notes/V1.md:296`).
- (Q3) The pinch unlock's A, A, B, B order (B1b Decision 9) and the B1b-fix ruling 7 token changes have no
  dedicated test.
- (P1) The catalogue guards (`scripts/catalogue-guards.test.ts`) read literal keys only: a `tPlural` key passed through
  a named `PluralKeySet` constant and template keys such as `` t(`editor.${reason}`) `` (`EditorScreen.tsx:125`) are not
  checked, so a moved key used that way would render raw. Keep such namespaces whole in one catalogue (P1 review minor 4
  and nit 6).
- (P1, B4, U2) `src/ui/primitives/index.ts` still exports `ToolButton` and `Stepper` (about 0.33 KB gz each in the
  library entry) because `b4-pages` imports them through the barrel and `u2-presets` edits `ToolbarCapsule.tsx`.
  Remove the exports and import them by path once B4 and U2 have merged (P1 slice A).
- (B3s, D4c) The compact lasso-options sheet shows Close (the Sheet default) where `03-tool-options.md` asks for a
  44 pt Done button; `e2e/b3s-lasso-options.spec.ts` accepts both (`TODO(D4c)`).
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
- (B14p, H1) Unverified without an iPad: Pencil hover for the laser, `navigator.wakeLock` keeping the screen awake,
  VoiceOver in presentation, and the trail's look and frame time at 120 Hz.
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
  (`thumbnails.ts:756-770`); at 1180×820 the grid shows one full row plus partial rows at most scroll offsets (more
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
- (B4, B3x, HF6, tests) The full-page axe runs in `e2e/b3x-ink-extras.spec.ts` still exclude the page indicator pill
  (`[data-testid="page-indicator-wrap"]`, `:894`, `:900`; stale comment `:891-892`), although Q2 fixed its name (see the
  Resolved WCAG 2.5.3 entry). Remove the exclude and the comment once a run shows the pill passes there. HF6's
  `e2e/hf6-trace-export.spec.ts:154-155` runs axe before the pinch for the same fixed mismatch
  (`docs/notes/HF6.md:144-147`, `:215-217`); drop that ordering and its comment then.
- (B6, Q1) The remaining `[IMG-1]`/`[IMG-2]` E2E rows (B6 ruling 9): proportional corner scale vs free edge resize,
  the rotate handle, ink and highlighter above an image, dark-paper non-inversion, reduced transparency through CDP
  where supported, and a combined over-4096 px plus EXIF orientation-6 fixture. Unit tests and the re-check's live
  probe P6 cover the behaviour (B6 re-check follow-up 1).
- (B6, Q3) `src/features/images/integration.test.ts:539-548` does not drive `kind.render` or assert that
  `requestBlob` was called, and `renderPageToCanvas` has no direct image-below-ink test (follow-up 3).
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
- (B7, B11v, U1) A PDF import pill or a backup pill covers the `StatusHost` toast wherever
  `--nen-editor-bottom-clearance` is 0: in the library, and in the editor while no bottom chrome shows (no audio banner,
  audio overlay or bottom-docked toolbar; `src/features/audio/ui/bottomClearance.ts:47-57` then removes the property).
  Both pill stacks use the toast's bottom offset and `--z-toast` and come later in the DOM
  (`src/features/pdf/ui/PdfHost.module.css:4-9`, `src/features/export/ui/ExportSheet.module.css:286-291`). A sighted
  user misses the toast while a pill shows (VoiceOver still announces it), and the pill takes the taps meant for the
  toast's action: while the PDF error pill shows, the finger-draw tip's "Draw" cannot be tapped (`elementFromPoint` at
  the toast's centre and over Draw returns the pill). Four code comments say the pills sit one row above the toast
  (`PdfHost.module.css:1`, `PdfHostUi.tsx:24-25`, `ExportHostUi.tsx:23`, `ExportSheet.module.css:283`). Fix: stack the
  pills one row above the toast, or lift the toast while a pill shows, and correct the comments; add an E2E hit-test
  (`elementFromPoint` at the toast's centre returns the toast) in the library and in the editor without bottom chrome
  (T10a review issue 4 and re-check 1, R1-2; PF-1).
- (B12, P1) 10 older `shortcuts.*` keys (`en.ts` 335–345 except `shortcuts.title`) are used only by the lazy
  shortcut overlay and could move to `editor.ts` in a later P1 slice (B12 fix round).
- (B12) 7 older top-level `describe` titles in files B12 extended (`device.test.ts`, `services.test.tsx`,
  `src/ink/index.test.ts`) have no PRD prefix (B12 open issue 3).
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
  6ch floor is 4–5 px short (`src/ui/overlays/Overlays.module.css:266-299`). Let the detail give way first and
  assert the whole name (U2 re-check 2, minor 2).
- (U2, Q1) The ruling 8 reachability check compares the row with the unclipped `role="menu"` list, not its scroller
  (`e2e/u2-presets.spec.ts:253-263`); use `toBeInViewport({ ratio: 1 })` or the scroller's box (re-check 2, nit 3).
- (U2) Test tidy-ups: type with `userEvent` in the component rename test (`presets.test.tsx:647`), and use one
  "has a detail" test in `ContextMenu.tsx` (`:190`, `:210` and `:216` differ) (re-check 2, nits 4 and 5).
- (U2, D4c) Badge text is capped at 12 px; the Obsidian bar on dark glass, sticky hover on touch, and colour-only
  presets of the same pen (identical glyphs) are open design follow-ups from the U2 review.
- (U2, D4a) `components.md` §1.2 says "10×3" for the preset grid; the built grid is 12×3. Correct the doc.
- (U2, H1) Real-iPad checks of the preset bar (Pencil hover, long-press, VoiceOver) are open.
- (U2, Q1) More at 375×744 with three presets: the add row needs a 23 px scroll; 375×812 fits without one (U2 polish
  check, nit 5).
- (G1, D4c) Dark theme: the Obsidian ink dot (`rgb(25, 24, 32)`) on the focus puck is almost invisible on dark glass;
  give the dot a light ring there. On the active Pen tile it reads better since D4c's solid active tile (`5ffab00`,
  train 11) (G1 wiring check, observation 1; D4c review).
- (G1, D4c) Since D4c the custom colour popover's hex row wraps at 320 and 1180 pt ("Save custom color" moves to a
  second row; `.hexRow`, `src/app/editor/tools/ui/ToolsUi.module.css:181-188`; row at
  `src/app/editor/tools/ui/ColorPicker.tsx:471-506`), one more 52 px row in a popover that already scrolls (G1 wiring
  check, observation 2; D4c review, re-check 1); not measured again after V1. V1 fixed the cramped segments ("Ballpoint"
  against the Fountain glyph, and "Curated | Color-blind safe | Custom" running together): they stack at 13.75 em or
  narrower (`e2e/v1-layout.spec.ts:264-373`; `cc7298b`, `169f1eb`, `77533de`).
- (G1, B13) The `pencil-only` icon role (Lucide `PointerOff`) has no rendering call site yet. A library-side
  Settings row needs it in `CORE_ICON_MAP`; the catalogue guard test will flag that (G1 wiring check, nit 3).
- (G1) `scripts/icon-sheet.ts` still reads the now empty `PROPOSED_DIR` (`:13`, `:409`; it falls back to
  `withdrawn/` and `glyphs/`). Harmless; drop it at the next sheet change (G1 wiring check, nit 4).
- (G1, Q1) Two icon behaviours work in the browser but have no unit pin: `tool.select:ballpoint` shows `ballpoint-pen`,
  and `RadialOverlay` feeds the live pen type (`toolsUi.test.tsx:1104` passes `penType` as a prop; its title also claims
  `view.focusToggle`, which `:915` asserts instead) (G1 wiring re-check, nit 5 and info 2). A third, the live
  `preset.apply:N` icon following the preset's tool (an empty slot reports `pen`), has had a unit pin since `9da838e`
  (`src/engine/tools/tools.test.ts:774`).
- (G1) The line references in `docs/notes/G1.md:123-124` drifted with the train 6 and U2 merges (for example
  `EditorScreen.tsx:211` is gone; the preset icon now lives in `tools/presets.ts:35`) (G1 wiring re-check, nit 6).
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
- (B11, B9, post-v1) Two devices with post-delete edits each make a "Recovered <title>" copy (B11-fix ruling 2: a
  duplicate beats a loss). Put the device name in the second copy's title. Concurrent blob re-uploads after a recovery
  race can leave duplicate blob files on Drive; they are harmless (deduped by `sha`). Out of V1's scope (sync code,
  `docs/notes/V1.md:298`).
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
- (B11, post-v1) A failed unload-stash recovery shows `error` with `sync.failing` (B11-fix ruling 16), whose Retry
  cannot help in that session; only a reload retries. Add a problem code whose action is Reload (out of V1's scope, sync
  code, `docs/notes/V1.md:299`).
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
- (B9, U1, B11w) Below 1024 pt, B9's overlay drawer (`--z-modal` 80, `src/design/tokens.css:223`) stacks above U1's
  Sheet (`--z-sheet` 60, `:221`) and Popover (`--z-popover` 50, `:220`), and the `library.sync` slot gets no close
  handle, so B11w closes the drawer with `closeTopOverlay()` before it opens DriveConnectSheet or the sync popover.
  Focus then returns to B9's "Open sidebar" button. Fix: a close handle in the `library.sync` slot props (B9), or an
  overlay order where a sheet opened from the drawer stacks above it (U1).
- (U1, B11w) The sync popover is 320 pt wide, not the spec's 348 pt (`08-sync-storage.md` §2): `Popover` defaults
  to 320 pt (`src/ui/overlays/Overlays.module.css:116`). Since T10b (`73dfe5b`) a caller can widen it with its own
  class and the `width` prop, as Elements does at 340 pt (`src/app/editor/elements/ElementsPopover.tsx:649`); the sync
  popover (`src/app/sync/ui/SyncOverlays.tsx:33`) does not do this yet.
- (B11w, H1) SP1b is still open: on a real iPad, once H1's HTTPS origin exists and the owner agrees, check sign-in,
  `prompt=none` renewal in the Home Screen app, the redirect return to a worker-controlled page, and the missing
  permission (S8) path live. Protocol and sign-off table ready in `docs/DEPLOY.md` §4–§5 and `docs/IPAD_CHECKLIST.md`
  Session 7 (`S7-1`).
- (B11w) S15 sign-out announces the S7 key `sync.announceMergeCancelled` (`src/app/sync/ui/controls.ts:60-64`,
  `:94-99`). The copy is right; a later strings pass may split the key (B11w-fix ruling 5; V1 carried it,
  `docs/notes/V1.md:300`).
- (CI, B11) Load flake in `src/sync/engine/purge.test.ts:652` ("3 devices, Drive trash expired: two holders, one
  with a stale view, keep every stroke everywhere", seed 4106, prefix `purge-void-three`): it failed once in the
  sync-train Vitest run (b had pulled a's purge before the restore) and passed 3 of 3 solo runs. Likely cause
  (unverified): drains move the fake clock under load, so a poll of b falls due. Fix: take b offline, or freeze the
  clock, between the trash round (line 642) and the restore (line 653), as `contact.test.ts` does.
- (B14, U1) A lazy chunk that fails to load online resolves `undefined`: B14's `vite:preloadError` listener prevents the
  default (`src/main.tsx:24-27`), so Vite's preload helper swallows the error and code that reads the module throws
  (the Library cover crashed this way offline, fixed in `48de910`). The editor and library screens crash the page:
  `lazy(registration.load)` (`src/app/router/screenRegistry.tsx:53`) wraps `src/app/compose.ts:413` and `:399`, no
  error boundary wraps a screen, and `preloadScreen` reads `mod.default` (`:66-71`). Likely case: opening a notebook
  offline before the editor chunk is cached. Fix: a helper that turns `undefined` into a rejection, used by every
  loader, plus a screen error boundary with Retry. Full loader list: `docs/notes/sync-train.md` (round 2).
- (B14, U1) Slot fills inside a `FillErrorBoundary` (`src/app/slots/index.tsx:218`) vanish until reload when their
  chunk fails: the ⌘/ overlay (`src/app/keyboard/ShortcutOverlayHost.tsx:8`), the page pill, add-page card and pages
  overlay (`src/app/editor/pages/index.tsx:5-11`), the crop overlay (`src/app/editor/images/fills.tsx:7`) and the
  text format bar, link chip and tool options (`src/app/editor/text/fills.tsx:8-10`). `loadTextEditor`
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
- (B3x, Q1) Zoom Box overview slices exceed 8 ms on the dense fixture: p95 27 ms, max 49 ms under load ≈ 39 on 8 cores
  (a quiet-machine p95 near 5.6 ms is an estimate, unverified). Each 512 px chunk's `renderBase` plus `appendInk` runs
  in one step with no deadline check (`src/engine/zoomBox/overviewRenderer.ts:294-303`). Fix: draw a chunk's strokes in
  deadline-sized sub-batches if B1b's `appendInk` composes additively, otherwise a B1b ruling; measure on a device
  (re-check m4; Q2 passes it to Q1 as a performance item).
- (B3x, H1) The X8 report has gaps (re-check m5): the wet-draw p95 (budget 1.5 ms) is not separated from the
  `pointermove` p95, the tape wet-against-committed diff is not reported, WebKit `pointermove` p95 is 4.0 ms (the
  budget), and the shield's first batch took 23.89 ms; all measured under load ≈ 39. Re-measure on a device.
- (B3x) Nits from the re-check: `src/engine/tools/eraser.ts` splits its hit loop (an `eligibleIds` loop plus a second
  loop) outside the B3x region (n3); a tap on the overview with no pointerdown seen still moves the frame (n4); the
  `isTopBand` heuristic in the toolbar-inset measure (`ZoomBoxPane.tsx:188-240`) assumes a top toolbar band (n5).
- (B3x) At 320 pt the Zoom Box pane takes a large share of the window: it measured 343 px, 42 % (n8), before V1 cut the
  compact overview from 84 to 64 px and tightened its padding (`src/app/editor/inkExtras/ZoomBoxPane.module.css:98-118`;
  `54c580d`), about 24 px less by the CSS, so about 319 px or 39 % (not measured again). Going further means hiding
  controls (`docs/notes/V1.md:301`).
- (B3x, U1) The Zoom Box measures the toolbar in the DOM to keep clear of it (B3x-fix ruling 11); a CSS variable
  published by the toolbar should replace the measure.
- (B3x, B12) Bare Enter fires a keymap action even while a widget has focus (Space already does not); B3x guards its
  own action (B3x-fix ruling 4). Offered to B12's owner as a general keymap rule.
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
- (B3x, engine) `ViewportSnapshot` (`src/engine/types.ts:565-569`) has no `xPt`, so the Zoom Box Close check compares 4
  of the 5 camera fields; expose `xPt`, then compare it (re-check 2 n9).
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
  "ex5 done only if the zoom rose"); the re-checker's mutant at `WelcomeOverlay.tsx:395` survives (m6).
- (B13) Two tabs that tap "Reopen Welcome" at the same moment can create two Welcome copies: the single flight is per
  tab and the tracking key is last-writer-wins, so one copy goes untracked. Nothing is lost (m10, from code reading).
- (B13) The ex5 pinch keeps its start zoom for 400 ms after both fingers lift (`WelcomeOverlay.tsx:343-351`, a WebKit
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
  (`ToolsOverlay.tsx:85`) mentions only filled slots, though the function also covers add slots. The focus candidates at
  `:102`, `:117` and `:129` skip `disabled` but not `aria-disabled="true"`, unlike `:108` (nit 2).
- (U2, a11y) Removing a preset or choosing Update from current gives no polite live-region announcement, unlike
  Save ("Saved as preset {n}") and a duplicate save. After removing an earlier preset, VoiceOver reads only the
  replacement button. Fix: add `toolOptions.presetRemovedAnnounce` ("Removed preset {n}") and
  `toolOptions.presetUpdatedAnnounce` ("Updated preset {n}"), and call `announce()` from the preset menu's Remove and
  Update handlers (`src/app/editor/tools/ui/ToolsOverlay.tsx:516-530`, `:647-676`). From Kavin's gemini-4-neon
  quality check of the U2 focus fix (`docs/notes/U2-focusfix-check.md`, `9dad891`, minor 1). UI follow-up: Opus or
  Neon.
- (U2, robustness) The preset focus hand-off polls for at most 10 animation frames (`PRESET_FOCUS_MAX_FRAMES`,
  `ToolsOverlay.tsx:75-96`, `:197-263`). That is about 167 ms at 60 Hz but only about 83 ms on a 120 Hz ProMotion
  iPad, so a prefs commit delayed by heavy load can outlast it and focus a stale slot. A refactor could replace the
  polling: `ContextMenu` would skip its focus return when an action claims focus (`skipReturnFocus`), and the toolbar
  would focus the target slot in a `useLayoutEffect`. Check on a real iPad in H1 (U2 focus check, minor 2).
- (C6a review spec item, predates C6a) Clear page deletes stroke records the running build cannot read. An older build
  leaves records with unknown flag bits out of the stroke index (`src/engine/spatial/strokeIndex.ts:134-139`), so its
  erasers, selection and scribble never reach them, but Clear page (`src/engine/tools/index.ts:253-274`) counts and
  deletes every stroke id on the page, unreadable ones included. The step is undoable and nothing is deployed yet, so
  today it only matters for future flag bits 9-15. Follow-up: Clear page skips (or counts and warns about) records the
  build cannot decode. Owner: a later engine fix (coordinator).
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
- (Engine, C2b) On dark paper the selection drag preview shows ink and typed text in light-paper colours until the drop:
  `renderSelection` (`src/engine/core/engine.ts:878`) always renders the light tone, and the preview
  (`src/engine/selection/transform.ts`) draws from it (`docs/notes/C2b.md:298`, follow-up at `:325`). The PNG that Copy
  and Share as image write is light on purpose (C2 ruling 4, `docs/task-specs/C2.md:296-300`; C2b decision 2,
  `docs/notes/C2b.md:129-131`).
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
- (B13, B14) The install coach mark covers Settings → Sync & storage (major, UX): B13 mounts B14's `InstallCoachMark` in
  the "iPad storage" card (`src/app/settings/sections/Sync.tsx`), but its card style
  (`src/app/pwa/installHint.module.css` `.card`) is `position: fixed`, top right, at `--z-toast` and 440 px wide, so in
  a Safari tab it floats over the Sync card and takes the taps meant for "Sign out" until it is closed. Follow-up (UI,
  Opus or Neon): an inline variant for the Settings mount. `e2e/b11w-sync-sign-in.spec.ts` (S7) dismisses it until then.
  Found by the train 9 pre-flight. At 320 pt with the docked Can't-save banner, the banner covers the mark's
  "Remind later" and "Don't show again" at 100 to 200 % text; Close stays usable at 100 and 150 %, but at 200 % it is
  above the viewport (y −421), so no control in the mark can be tapped while the banner shows (D4d re-check A, probe
  P2). Since Q2b (train 12) the compact card is capped at the viewport height less the two edge bands and scrolls
  (`src/app/pwa/installHint.module.css:27-28`), so at 320 pt it stays inside the viewport at 100 to 200 % text with its
  heading and Close at the top (`e2e/q2-a11y-audit.spec.ts:865-929`; Q2b review, B4, and its re-check). Since Q2c
  (train 13) its actions sit in a footer pinned to the card's bottom edge (`position: sticky` on an opaque
  `--bg-surface`, with a top hairline and an upward shadow; `src/app/pwa/installHint.module.css:32-43`), so "Remind
  later" and "Don't show again" are in view without scrolling at 100 to 200 % text (`e2e/q2-a11y-audit.spec.ts:930-937`;
  Q2b re-check, R2; `docs/notes/Q2.md:669-670`). The docked-banner figures above predate Q2b and were not measured
  again. The coach mark can also show over an open Version history sheet in the editor (V1 review; a product follow-up;
  whether it takes taps there is unverified); V1's baselines set `pwa.installDismissed` to keep it away
  (`e2e/v1-visual-baselines.spec.ts:526-531`).
- (B13, B11w) On a new iPad the first run seeds and opens the Welcome notebook, so the Library is never empty and
  B11w's empty-state "Restore from Google Drive" action (`src/app/library/index.tsx`) never shows. Restore still
  works through the sidebar's Turn on sync. Follow-up (UI, Opus or Neon): offer Restore while the Library holds only
  the Welcome notebook. Found by the train 9 pre-flight.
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
- (B10, Q1) Search and recognition miss their budgets on the server, and the iPad is unmeasured. P-SRCH: a query over
  10,000 pages takes 274.5 ms p95 for one-character prefixes (50 keystrokes) against 150 ms; two or more characters take
  125.65 ms p95 (357 keystrokes), and the row's p95 is 168.08 ms (node; the browser row is not measured). In Q1
  follow-up 2's queued run (train 12, load 11.4 to 12.4) the row passes (p95 109.35 ms), but one-character prefixes
  still take 156.11 ms p95. Q1's review ranks it third, a must-fix before the PWA ships (B10 follow-up 14; for example a
  minimum prefix length, a debounce or a result cap). P-HWR: TrOCR takes 1,307.1 ms p50 and 1,489.5 ms p95 per line in
  wasm against 800 ms (1,205.9 and 1,264.9 ms in follow-up 2's run, load 14.6 to 14.8); PP-OCRv5 is not measured because
  no model is pinned (R3; pin one in `scripts/models.lock.json` in a task that owns the model fetch). The iPad protocol
  (`docs/perf/ipad-protocol.md`) times recognition per line in Step 3 and search in its optional `P-SRCH` check (H1).
  Found by the B10 review; numbers from Q1 (Q1 note, deferred items 4 and 7, open issue 6, follow-up 2).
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
- (D4) `src/design/tokens.css` (generated from `docs/design/tokens.json`): the `prefers-reduced-transparency` block
  (`:622-633`) and the `prefers-contrast: more` block (`:644-658`) use (0,1,0) selectors, so under a dark system
  appearance the (0,2,0) system-dark rule (`:344-345`) wins for System and for explicit Dark. With
  `prefers-contrast: more` the high-contrast glass, border, text-secondary and focus-ring overrides are lost (measured
  in D4d and its review: glass `rgb(32, 32, 37)` instead of `rgb(16, 16, 17)`, text-secondary `rgb(184, 187, 196)` and
  border-control `rgb(116, 120, 133)` instead of `rgb(244, 244, 246)`; still AA at 5.62:1 text and 3.23:1 UI; the
  `system-dark` and `explicit-dark-dark-scheme` rows of `e2e/d4d-contrast.spec.ts`, `:205` and `:210`). With
  reduced-transparency media the translucent scrim (`rgba(0,0,0,.52)`), the inner highlight and `--border-glass`
  `#2e2e36` stay (read from the CSS; Playwright cannot emulate that media feature; unverified). The in-app hooks (`:635`
  `data-reduce-transparency`, `:660` `data-contrast='more'`; (0,2,0) and later) work. Fix: generate the dark selectors
  as `:root:not([data-theme='light']), [data-theme='dark']` in `scripts/tokens.ts`, keeping the blocks after `:344-345`
  (D4d note §12). Safari lacks the Reduce Transparency media feature (MDN; unverified on iPad) but supports
  `prefers-contrast` (B3e re-check 3).
- (B8) With Settings open as a sheet over an editor that shows the storage-full banner, `applyClearance` also removes
  `--nen-audio-banner-top` (`src/features/audio/ui/bottomClearance.ts:35-38`), so the inert, dimmed recording pill
  sits on the dimmed banner behind the scrim until Settings closes (B8 re-check 3, Ru2).
- (B8, tests) B8g sections 4 to 8 (`e2e/b8-audio.spec.ts:865-1019`) and its bottom-dock check at 1180 (`:853-860`)
  each check one 8 s toast at several widths; T10c gave only sections 1 and 2 a fresh toast per width (Ru3). The
  margin was at least 5.5 s at load average 45, so the risk is a flaky run, not a false pass. Fix: a fresh toast per
  width where the loop does not depend on one banner session, or a longer test-only toast duration (T10c review,
  issue 3).
- (B8, T12a) In `runAudioBootRecovery` (`src/features/audio/recovery.ts:218-243`), an orphan segment whose first chunk
  has `startMs === 0` (`startMsDerived`) matches the first unclaimed existing segment with the same blob SHA-256. If
  segment 0's background seal failed before `appendSegment` (keeping its `recChunks` rows per A12), and a resumed
  segment 1 in the same recording encoded to byte-identical audio and sealed before reload, boot recovery claims
  segment 1's position (`alreadySealed: true`) and deletes segment 0's `recChunks` rows, losing segment 0. Fix: store an
  explicit segment index/id on `RecordingSegment` (or restrict `startMsDerived` to `segIdx > 0` so `segIdx === 0` always
  uses `startMs: 0` with default `(blob, startMs)` identity, and order recovered segments by `startMs`) (T12a review,
  minor 1; T12a fixed the live case and the `e2e/b8-audio.spec.ts:597` WebKit flake).
- (B8) Dragging the toolbar into the bottom dock measures the capsule while it is still sliding in, so the 76 pt
  fallback stays published until the next window resize (`src/app/editor/audio/fills.tsx:142-159`); invisible while
  the island height is fixed at 52 pt. Fix: measure again on the toolbar's `transitionend` (T10c review, issue 4).
- (B8, U1) Any `ToolbarCapsule` rendered without a `label` is marked `data-nen-toolbar="writing"`
  (`src/ui/toolbar/ToolbarCapsule.tsx:451` and `:460`), and the fills helper takes the first marked element; today only
  EditorChrome's label-less capsules carry it. Fix: an explicit prop that EditorChrome sets, when EditorChrome is next
  in scope (T10c review, issue 6).
- (B8) A recording start failure right after Stop waits behind the 8 s Saved toast
  (`src/features/audio/constants.ts:22`) in the shared FIFO toast queue (`src/app/status/toasts.ts:50-109`) (B8 fix
  round 3, Rn5).
- (B8) `formatSpokenDuration` (`src/features/audio/constants.ts:384`) and the "of" in the scrubber's `aria-valuetext`
  (`src/features/audio/ui/AudioPlayerBar.tsx:300`, `:505`) are hard-coded English (B8 fix round 3, Rn6).
- (B8, tests) `src/features/audio/replay.test.ts` "… low p95 latency" asserts a wall-clock p95 below 25 ms. Under
  `nice -n 10` at a load of about 50 it failed 3 of 11 runs (30.6 to 51.3 ms): 2 of 5 on B7's head and 1 of 6 on
  `c8ac422`, which has no B7 code (B7 fix round 1).
- (Tooling) The incremental `tsc` in `scripts/check-changed.sh` can report errors that the full `npm run typecheck`
  does not: on train 9 it flagged `drawImage` and `fillRect` on a `getContext('2d')` result in
  `src/features/images/codec.ts` (fixed by narrowing in `50038de`). Likely cause (inferred): overload matching on a
  union follows type-creation order, which differs between incremental and clean builds. The full typecheck decides.
  Found by the coordinator in the train 9 checks.
- (B7, Q1) B7's PDF rasters have their own 96 MB LRU (`RASTER_POOL_BYTES`, `src/features/pdf/constants.ts:16`),
  outside the engine's 250 MB tile pool (`POOL_CAP_BYTES`). The worst case is 346 MB against ADR-0002 §6's 250 MB.
  The 500-page browser peak is unmeasured (the review's unit probe peaked at 94.2 MiB). Follow-up: let
  `BackgroundEnv` charge rasters to the shared pool, then measure in Q1 (B7 review #3).
- (B7, B11w) PDF backups pick Drive or local from B11w's public status, which cannot show three windows: a stash
  recovery still pending (it reads as `syncing`), the binding check (`bindingState` `'unknown'`), and
  `auth.account.sub` differing from the bound account. In those windows compose hands out the Drive writer. B11w's
  `writeExport` waits for `recoverySettled` and `ensureBinding()`, then throws "Sync is off" when its gate is shut, so
  Drive is never written early, but such a notebook counts as a failed backup rather than a local save. Follow-up: a
  gate query on B11w's public API, and disabling "Export PDF backups" during Reconnect (B11w).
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
- (D4a, D4d) `src/design/cssVars.test.ts` scans `index.html` and TS/TSX string literals for `var()` (from the TypeScript
  AST since `4e2a5eb`). Open: dynamic names such as `src/app/editor/selection/barModel.ts:57`
  (`` `var(${tokenPrefix}${sw.id})` ``) are not scanned (all 18 expansions are declared today), and a per-module check
  for module-local names stays optional (D4a review §12; D4d review finding 5).
- (D4a, D4c or a G task) `scripts/icon-sheet.ts` `THEMES` (:272–299) and the sheet page (:737) hard-code the pre-D4
  chrome (`#f8f7fc` / `#191820` app, `#ffffff` / `#222129` surface, `#d6d2e3` / `#322f3f` borders); nothing runs it, so
  the next icon sheet would show glyphs on the old chrome. Take the values from `THEME_COLORS` (D4a review §12, nit 12).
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
- (RC2 CI, release 2 RC, tests) The same navigation-cancelled load failed `e2e/b2w-boot.spec.ts:116` [SYNC-1] once on
  webkit-portrait in the RC2 CI (release-hf2 cbad769, 2026-12-09): `page.reload()` cancelled the thumbnail worker's
  script (`thumbs-*.js`; `new Worker` in `src/app/compose.ts:291-292`, started by `getWorker()` in
  `src/features/templates/thumbnails.ts:414-445` from a scheduler wait that runs at once when the page hides,
  `src/lib/scheduler/index.ts:88-98`). WebKit logged "Cannot load … due to access control checks.", which Playwright
  reports as a page error; the test's own snapshot check passed, so no data was lost. First failure in about 60 CI runs
  (load average near 30); it passed on re-run. The same error failed `e2e/s1-security.spec.ts:1022` [SEC-7] once on
  webkit-portrait in release 2's RC (release-hf5 `4323cc3`, 2026-12-10, load about 21), most likely when the test's
  probe navigation (`:1084-1085`) cancelled the load; a direct re-run passed 3 of 3 (`--repeat-each=3`, `--workers=1`).
  Fix with the same follow-up (start no lazy load or worker while the page is hidden), or allow the cancelled worker
  load in the reload and navigation tests as `e2e/b11w-sync-status.spec.ts:213-214` does. Harmless to the user.
- (T9a, tests) Optional: a global `actionTimeout` in `playwright.config.ts`, so that a control covered by a banner fails
  fast in every spec instead of at the test timeout (test #350 waited 12 min). A global change, so T9a only flagged it
  (T9a note, P4).
- (T9a, tests) `EXPECTED_OFFLINE_ERRORS` (`e2e/sync/app.ts:80`) does not allow the keymap's `[keymap] load failed`
  console line (`src/app/keyboard/lazyKeymap.ts:174`), so a B11w device that goes offline before its keymap chunk loads
  fails the error guard. Not seen; it was the same before T9a, with a different message (T9a note).
- (tests) A reload in WebKit can cancel the old document's idle `appKeyboard-*.js` request. B14's `vite:preloadError`
  handler calls `preventDefault()` while online (`src/main.tsx:24-28`), so the import resolves `undefined`, the loader's
  destructuring throws (`src/app/compose.ts:238`) and `src/app/keyboard/lazyKeymap.ts:174` logs `[keymap] load failed`
  (`TypeError: Cannot destructure property 'installAppKeyboard' from null or undefined value`), which fails the console
  guard (`e2e/support/test.ts:110-116`, `:181`). Seen on `webkit-landscape` in `e2e/library-core.spec.ts:221` (H2 + HF1
  RC CI; it passed 3 of 3 on a re-run) and on `webkit-portrait` in `e2e/d4d-geometry.spec.ts:590` (D4d CI). Fix: treat
  an undefined module as a cancelled load, or end the guard at navigation.
- (T10a, U1) `NotificationsPortal` chooses its standalone fallback `<section>` from `hostCount` during render
  (`src/ui/overlays/NotificationsRegion.tsx:139-145`), but `NotificationsRegion` raises `hostCount` only in its layout
  effect (`:80-81`). So when a region and an active pill mount in the same commit, or a pill shows before any region
  mounts, the pill renders in a fallback section first and then remounts into the region: its message is announced
  again, and focus on its Cancel button is lost (T10a review probes P3, P4). The app cannot reach this today, because
  the pill hosts register lazily, long after `StatusHost` mounts (`src/features/pdf/hostStore.ts:162-178`,
  `src/features/export/host.ts:25-35`, `src/app/compose.ts:172,195`); a remount of the overlay subtree, for example an
  error-boundary reset, would reach it. Fix: render `null` until a layout effect confirms `hostCount === 0`, or drop the
  fallback and wrap the isolated tests in `NotificationsRegion` (T10a review, nit 5; left as a follow-up, T10a note).
- (T10a, U1) Every `NotificationsPortal` portals into the one target `<div>`
  (`src/ui/overlays/NotificationsRegion.tsx:113`, `:139-141`), so the DOM order of `pdf-host-pills` and
  `export-host-pills`, and with it which stack paints on top (they share a row and `--z-toast`), follows which one
  appeared first; before T10a it was the fixed `app.overlay` fill order (`src/app/slots/index.tsx:118-122`). It matters
  only while an import and a backup run at the same time (probe P6). Fix: a fixed target per consumer, for example an
  `order` prop that picks one of two target divs, or record the change (T10a review, nit 6; left as a follow-up, T10a
  note).
- (B3e, H1) On iPadOS Safari and in the installed PWA, check a touch or Apple Pencil tap that closes an Elements card
  menu: does it send a compatibility `mousedown` after its cancelled `pointerdown` (the paired capture-phase `mousedown`
  guard, `24ac66b`, `src/app/editor/elements/ElementsPopover.tsx:351-356`, exists only for that case), does its `click`
  arrive within 1 s of `pointerup` (`CLICK_SUPPRESS_AFTER_UP_MS`, `:52`, `31564d0`), and does a long touch press send a
  click at all? Playwright's WebKit on Linux swallowed every touch tap's click even with a 0 ms timer, so the runs do
  not show how much of the 1 s margin iPadOS needs. Also note where focus lands after the menu closes (if the tap does
  not focus "…", it should return to the control focused before: Close at 320 pt, "Close Elements" at 1024 pt; never
  `<body>`), and whether VoiceOver and Switch Control send pointer events before their click (T11a review, issues 2 and
  4, unverified lists and re-check 1).
- (B3e, U1) Elements passes `width={340}` (`src/app/editor/elements/ElementsPopover.tsx:649`) for its position maths,
  but its CSS box is `min(21.25rem, calc(100vw - 2.5rem))` (`ElementsPopover.module.css:4`), 340 px only while 1 rem is
  16 px (`src/design/global.css:13` sets `font-size: 100%`): with a larger default font size the popover is wider than
  `Popover` assumes (unverified on iPad). Older than T11a: `width={340}` came with T10b (T11a review, unverified list).
- (B3e, D4d) `.card:hover` (`src/app/editor/elements/ElementsPopover.module.css:77`) is not inside
  `@media (hover: hover)`, so after a touch tap a card keeps its lavender hover border (seen in the T11a review's touch
  shots; iPadOS unverified). The T11a review gives the CSS to D4c, whose review does not list it (T11a review, outside
  scope).
- (B3e, U1) Save toasts ("Saved … to Elements", with Rename) sit over the Elements Sheet's lower cards, one after
  another and for at least 8 s each (one app-wide FIFO queue, `src/app/status/toasts.ts:60`, `:109`;
  `ACTION_TOAST_MIN_MS`, `src/ui/overlays/ToastPill.tsx:28`), and a tap there lands on the toast; RC4-1 dismisses them
  only when a rename starts, and `19e4a3f` reloads the page in the issue 1 E2E to avoid them. Older than T11a (T11a
  review, outside scope). No data is at risk: the toast takes the tap, and its Rename action is not destructive. Since
  Q2c (train 13) a toast no longer covers a menu that is open inside the Sheet; it still covers the cards. Workaround:
  wait for the toasts to go (at least 8 s each; a toast has no close button and no swipe, and a tap on it may pause its
  timer: `onMouseEnter`, `src/ui/overlays/ToastPill.tsx:107-109`, unverified on iPad).
- (B13, H1) Tips wait for `TIP_QUIET_MS` (1.5 s) of live-region quiet since T11c, but the timing is unverified with
  VoiceOver: on an iPad, at the default and a slow speech rate, check that "Undid stroke" is spoken in full before the
  shortcuts tip. Tuning means changing that one constant (`src/app/onboarding/tips.ts:39`), its two E2E mirrors and the
  pin test in `tips.test.ts`, which fails on any change and names both mirrors (T11c note, open issue 1).
- (B13, U1) Two edge cases of T11c's overlay rule remain. The keymap chunk loads lazily: if it is not loaded at the
  first ⌘/ and the overlay takes longer than about 1.65 s to open (the 150 ms idle gate plus the 1.5 s quiet window),
  the shortcuts tip can show just before the overlay opens (not tested). And only the shortcuts tip is kept off the
  overlay: another tip already queued (for example `tipUndo`) can still show while it is open; a general rule (no tip
  while a modal is open) needs its own ruling (T11c note, open issues 2 and 3).
- (B13, tests) `e2e/u2-presets.spec.ts:42` (`ad1a7a1`) and `e2e/b10-search.spec.ts:244` still turn tips off, because
  their tips are not the overlay's: three tool picks queue the radial tip, and ⌘F queues the shortcuts tip. Both can
  turn tips on again now that T10a's Notifications landmark has landed (train 11), though T10a's note keeps them off for
  test determinism (T11c note, follow-up 6; T10a note).
- (B11w) `src/app/sync/integration.test.ts:907` (E4) can fail under heavy load: `drainUntil` (`src/test/syncHandle.ts`)
  moves the fake clock 500 ms per quiet round, so slow real-time work during sign-in can push it past the 60 s bound
  (cause unverified). Seen once at load average 70 in T11c's `check-changed`; the file passed 3 of 3 runs alone.
  Follow-up: count rounds instead of fake time, or loosen the bound (T11c note, follow-up 9).
- (D4c, tests) The [TOOL-1] reduced-transparency check in `e2e/d4c-editor.spec.ts` reads the capsule's
  `background-color`, which cannot tell RT on from off while `--glass-rt-bg` equals `--glass-bg` (`#fcfcfc` light,
  `#202025` dark; `src/design/tokens.css:105`, `:109`, `:401`, `:405`, `:480`, `:484`) and `--glass-backdrop` is already
  `none`, so a broken RT switch would still pass. Fix: also assert a property RT changes (for example
  `--glass-rt-border` on the island), or wait for the owner's decision on Q2's RT token proposal (`#F4F5F7` light,
  `#18181D` dark, `docs/notes/Q2.md:236-238`), which V1 left pending; V1's [A11Y-1] RT baselines
  (`e2e/v1-visual-baselines.spec.ts:799-860`) may catch a broken RT switch in their paper sheet and Zoom Box shots
  (unverified; not mutant-tested), but not on the capsule (D4c review, issue 13).
- (Q1, Engine) The Diagnostics HUD shows "Open page docs" in red above 13 (`alert: pageDocs > PAGE_DOC_WINDOW`,
  `src/app/editor/hud/DiagnosticsHud.tsx:178`; `PAGE_DOC_WINDOW = 2 * OPEN_PAGES + 1`,
  `src/app/editor/hud/limits.ts:11`), so 14 with two pages on screen looks like an alarm, though the P-MEM ruling
  (ADR-0002 §11, ARCHITECTURE §7.2) allows visible pages + 12; `docs/perf/ipad-protocol.md:73` tells the tester this is
  normal. Showing visible + 12 needs a visible-range API from the engine. The same API would show whether the 2 of 730
  moving samples with one doc over visible + 12 come from a one-frame lag between the camera and the page window
  (unverified; every at-rest sample was within the rule) (Q1 review, issue 2; Q1 note, deferred items 8 and 10, open
  issue 7). Q1 follow-up 2's queued run (train 12, load 16) reads the same maxima, 13 with one page visible and 14 with
  two, and no excess at rest; while moving, up to 2 docs were over visible + 12, in 4 of its 738 samples (Q1 note,
  follow-up 2).
- (Q1) HUD labels wrap: "Frame time p50 / p95 / max" (`hud.frameTime`, `src/ui/strings/editor.ts:806`) takes three lines
  at 320 and 507 pt and two at 1024 to 1366 pt (V1 left the label as is; a later strings pass may shorten it), and the
  Pen value can break between a name and its number ("azimuth" / "327°"), which no-break spaces in B12's catalog text
  would fix (Q1 review, nit 4; Q1 note, open issues 4 and 5).
- (B13, D4d) In dark Settings the Gesture Test Pad shows a white rectangle:
  `src/app/settings/GestureTestPad.module.css:33` sets `--bg-surface`, but the scratch `Engine`
  (`createScratchNotebook`, `src/app/keyboard/testPad.ts:266`) paints its default white paper over it, with clipped dark
  gutters at the sides (`.shots/Q1/perf-chromium-settings-q1-rows-dark.png`). Older than Q1. Fix: Night Slate paper
  (`#222129`) with light ink in the dark theme, or a border or inset around the sheet (Q1 review, nit 5; D4d per
  re-check 1).
- (Engine, Q1) Pinch settle misses its 250 ms budget on heavy pages: 1,140.8 ms p50 and 1,210.4 ms p95 on the
  3,000-stroke page and 624.2 / 805.5 ms on the pencil page in Q1's queued run (1.4 to 1.9 s and 565 to 795 ms in dev
  runs), at every load. Every visible tile is redrawn at the new scale (1,240 tile mutations over 7 pinches). Proposal:
  promote visible tiles first or progressively, or cache paths per zoom step; an engine design change for the
  coordinator. Q1's review ranks it second of the ten deferred items and a must-fix before the PWA ships (Q1 note,
  deferred item 2). Since HF2 (train 12), settled tiles render at the exact zoom, so there is no 1/64 zoom step for a
  per-step cache to use, and a 1-px width change at fit width re-renders the visible tiles once (HF2 review F9). Q1
  follow-up 2's queued runs (train 12, after HF2) still miss: 1,094.7 ms p50 and 1,235.3 ms p95 on the 3,000-stroke page
  and 675.4 / 740.9 ms on the pencil page at load 13 to 16 (p95 976.7 and 676.7 ms at load 3 to 5), with about the same
  tile work (1,176 and 1,316 tile mutations, against 1,240 and 1,320 in Q1's run; Q1 note, follow-up 2). HF2's fix round
  made the bench's settle check read the new tile layout (`coverage()`, `e2e/perf/drivers.ts:481`; HF2 review F2).
- (ZOOM-SMOOTH) Pinch settle after the old-scale tile fix: 830 to 837 ms p50 on the 3,000-stroke page and about
  610 ms on the pencil page at load 1 to 2, still over 250 ms, with long tasks up to about 120 ms (canvas raster).
  Design for the rest: `docs/notes/ZOOM-SMOOTH.md` section 2.
- (ZOOM-SMOOTH) The fast pinch-in Fit-Width snap counts almost any moving pinch as fast (it uses the momentum
  threshold, 0.05 pt/ms), so pinching out past fit width snaps back unless the fingers stop first. Owner decision;
  workaround: Settings → Gestures → Fast pinch-in fits width off.
- (ZOOM-SMOOTH) The camera clamps on every pinch step, so the focal point drifts when a pinch touches an edge (about
  1,160 px at the top of a notebook for out-and-back in one gesture).
- (ZOOM-SMOOTH) Ctrl+wheel or a trackpad pinch over the toolbar zooms the browser page, not the notebook (read from
  code only).
- (B2, Q1) `runBlobGc` (`src/storage/blobGc.ts:253`) takes 727 ms p50 and 738 ms p95 per sweep of 21 notebooks with no
  blobs (node, Q1's queued run): it sweeps every notebook and page each time, so the cost grows with the library. In
  follow-up 1, two runs a minute apart with the code unchanged gave 972 and 744 ms p50, and in follow-up 2 (train 12)
  two queued runs of the same code gave 559.25 ms (load 3.8 to 4) and 798.55 ms (load 9.6 to 10; p95 831.27 ms, the
  committed baseline): the row moves by a third or more between runs on this server, a spread, not a regression.
  Recorded only (no budget); Q1's review ranks it fifth and asks for a fix before large libraries; `src/storage/**`
  needs the coordinator (Q1 note, deferred item 6, follow-ups 1 and 2).
- (Q1, H1) Q1's server rows are regression baselines, not verdicts. P-PAN's frame rows follow the load on this GPU-less
  server (pans 58.6 to 60 fps and pinches 49.7 to 60 fps in follow-up 2's runs at load 3 to 16; 36.4 to 43.6 fps in Q1's
  run at load 22 to 28, before D4), so the iPad decides (`docs/perf/ipad-protocol.md`). Q1 follow-up 1 (train 11) re-ran
  P-COMMIT after Q3 (its budgeted rows still pass) and the node P-PDF rows after B7f: export-20 passes (p95 1,628 ms
  wall and 1,629 ms CPU; file 1,100.7 KB, 22.6 % smaller) and the size rows pass after B7g (463.13 and 328.94 KB per
  1,000 strokes against 520 and 360). Q1 follow-up 2 (train 12) re-ran the whole bench, queued, after the D4 glass
  chrome and HF2, and its run is now the committed baseline: P-WET (1.0 of moves) and P-MOVE pass; the pans pass 55 fps
  (58.6 and 60 fps at load 11 to 15), and the pinches pass at load 3 to 5 (59.4 and 60 fps) but miss at load 13 to 16
  (49.7 and 54.9 fps); pinch settle still misses (p95 1,235 and 741 ms); and pan settle now reads about 516 ms against
  250 ms, because at a steady 60 fps the bench's pan ends fast enough to start the camera's momentum glide, which the
  settle clock counts as camera movement (unchanged product code and no tile work; a bench finding, not a regression; Q1
  note, follow-up 2 and deferred item 11). The queued bench ran Chromium only; `--webkit` adds `perf-webkit`, whose
  browser rows are for the iPad (Q1 note, deferred item 1, open issues 1, 2 and 8, follow-up 1).
- (S1, B11w) Known limitation: since S1 fix round 1 the boot takes an OAuth redirect's fragment out of the address bar
  synchronously, before it awaits or renders anything (`scrubBootAuthFragment`, `src/app/sync/bootRedirect.ts:38-53`,
  called at `src/main.tsx:81`), and keeps it only in memory (`bootHash`) until local storage opens and boot step 2
  completes the sign-in (`openLocalStoreFn`, `src/main.tsx:96-102`). So if the boot fails or is blocked before then, a
  reload (the boot failure screen's only action, `src/app/services/BootFailureScreen.tsx:70-74`) finds no token and the
  user must sign in to Google again. In the same page the sign-in still completes: a blocked open goes ahead once the
  other tab lets go, and so would a second `openLocalStoreFn` call (`bootHash` is cleared only after the store opens).
  Accepted: a bearer token left in the URL and its history entry would be worse (`aa34efd`; ADR-0004 §13,
  `docs/adr/0004-drive-sync-and-auth.md:408-409`; S1 note, fix round 1, minor 1; S1 review, re-check 1).
- (S1, H1) Three S1 checks need the deployed origin and a real iPad. Headers: deploy `dist/_headers` (written by
  `npm run build` from `formatHeadersFile()` in `scripts/csp.ts`, verified byte-identical to `formatHeadersFile()` and
  `S1.md` in H1 Stage 1; the `<meta>` CSP lacks `frame-ancestors 'none'` and does not cover workers), then from a laptop
  terminal check `/` (and `/index.html` with `curl -sSIL` or PowerShell `curl.exe -sSIL`), `/sw.js`,
  `/manifest.webmanifest` and one `/assets/` file: the five security headers on every path byte for byte,
  `Cache-Control: no-cache` on `/`, `/sw.js` and `/manifest.webmanifest`, the immutable `Cache-Control` on `/assets/*`,
  and no second CSP. The real Google OAuth round trip on an iPad, in Safari and then the installed app: consent asks
  only for `drive.file` and the email address, the Safari address bar shows no `#access_token` from the first visible
  frame (the app replaces the fragment with `#/` before it opens local storage or draws anything) nor after Back, and
  sign-out revokes the app's access. Live Drive responses: `alt=media` downloads stay on `www.googleapis.com`, with no
  redirect to `*.googleusercontent.com` (the CSP's `connect-src` does not list it). Runbook and sign-off steps are in
  `docs/DEPLOY.md` §3.2 & §4.3 and `docs/IPAD_CHECKLIST.md` Session 7 (`S7-1`, `S7-2`, `S7-4`) (S1 note, open issues; S1
  review, unverified 1 to 3; H1 Stage 1).
- (S1, Q3) A Drive file id that is a bare dot segment (`.` or `..`) makes `src/sync/drive/client.ts` build a URL that
  climbs out of `/files/` (`encodeURIComponent` leaves dots alone). The request stays on the Drive origin with the
  Bearer header, and ids come only from Drive's own responses, so it needs a hostile Drive (unit test "D7
  (informational)" in `src/test/security/auth-and-sync.test.ts`). Optional follow-up for Q3, which owns `src/sync/**`:
  accept only ids matching `^[A-Za-z0-9_-]{1,512}$` in `client.ts` (S1 note, decision D7: recommended, not made; the S1
  review agrees to leave it to Q3).
- (B7f, Q1) B7f's centreline export costs CPU: on this server at loads 22 to 29 the 20-page export's median CPU time is
  4,449 and 4,696 ms against 4,078 and 4,144 ms before B7f (+9 to +13 %; the review measured 4,251 ms), under PRD §7.1's
  5.0 s desktop limit with little room, and one single export reached 5,361 ms at load 48 to 52.
  `src/features/export/pdfExport.bench.ts`, which asserts the limit, is not part of `npm run ci`. On Q1's P-PDF fixture
  the export's CPU p50 rose 3.6 % (1,548.4 against 1,494.1 ms, at a lower load). Follow-ups: profile the centreline fit,
  its parity check and `keepTrace`; a fast-path check for straight fineliner and highlighter segments that skips
  building a `PolygonRegion` (B7f review, 12(g)); time the export on an iPad, where §7.1 allows 8.0 s (Q1, H1) (B7f
  note, CPU and open issue 8; Q1 note, follow-up 1).
- (B7f, H1) B7f's stroked ink was checked only in pdf.js 6.5.438 on Chromium and WebKit, and so were B7g's refit
  outlines (the filled ink, written as closed cubic paths since B7g); Apple Preview and the iPad Files app (PDFKit) are
  unverified. In `docs/IPAD_CHECKLIST.md` Session 5 (`S5-6`), open an exported PDF at 800 % zoom in the iPad Files app
  (Quick Look / PDFKit) and, on iPadOS 26+, in Apple Preview on the iPad, and check that the stroked fineliner (round
  caps and joins) and the stroked highlighter (flat caps and round joins, in an isolated transparency group with
  Multiply on light pages and Screen on dark ones) look as they do on the canvas: sharp, the same weight as the filled
  outlines beside them, and with no double-darkening where highlights overlap; the filled outlines should keep the
  canvas shapes too (B7f review, unverified list; B7g review, section 8; H1 Stage 1).
- (B7f, tests) The export's parity check (`regionDistance`, `src/features/export/pdf/parity.ts`) measures how far a
  stroked centreline lies from the engine's outline on samples of both boundaries, so it cannot see a pocket: a
  winding-0 hole that the engine's outline leaves inside a loop tighter than the half-width, which the stroke paints
  over (`parity.ts:8-10` says so). A grid check over loops, a hook, words and swipes
  (`src/features/export/pdf/inkParity.test.ts:306-335`) and the review's probe of 80 tight loops and 32 cursive "e"
  loops found no such pocket, so it is not a practical defect (B7f review, 12(d)).
- (B7f, tests) The per-pen `PDF-2` guards in `src/features/export/pdf/budget.test.ts` are measurements: a deliberate
  change to the pens, the centreline fit or the PDF writer that moves a pen by more than 10 % fails them, so re-measure
  and update `measured` in `CASES` and say why in that task's note (as B7g did in train 12, and release 2 did after HF4a
  in `acf1600a`, merged by `3509c3dc`: `CASES` at `budget.test.ts:295-345`). Their margins are thin where a change
  touches only a few of a pen's strokes: B7f's M9a and centreline mutants failed the wavy highlighter swipes and the
  2 pt fineliner by only 2.3 to 3.2 % (B7f note, fix round 1, open issues 1 and 2; not re-run on B7g's values), and a
  revert of B7g's refit fails the fineliner 1.5 pt row by 0.7 B per stroke and no highlighter row (see the (B7g, tests)
  entry on a revert of the refit).
- (B7g, tests) The per-pen guards in `src/features/export/pdf/budget.test.ts` barely see a revert of the outline refit:
  the fineliner 1.5 pt row catches it by 0.7 B per stroke (135.7 against a guard of 135), and the highlighter rows
  cannot, because their strokes are mostly stroked centrelines (90 % for the fineliner 1.5 pt, 94–100 % for the
  highlighter). Q1's two mix rows, the word-corpus ratios in `refit.test.ts` and the dash tests catch it widely (mutants
  M0, M8) (B7g note, open issue 3; B7g review, 9(g)).
- (HF4a, B7g, tests) HF4a's outline change left little headroom in the PDF size guards. After release 2's re-measure
  (`acf1600a`, merged by `3509c3dc`) the variable mix measures 500.5 B against a guard of 520
  (`src/features/export/pdf/budget.test.ts:441`, `:469`, comment at `:425-429`) and the uniform mix 319.2 B against 360
  (`:450`; growth at `:276-281`). The refit's share of the B7f writer's bytes rose to 0.727 for ballpoint (was 0.646),
  0.697 for fountain (0.593) and 0.716 for the pencil body (0.652), with bounds now at 0.75, 0.72 and 0.74
  (`src/features/export/pdf/refit.test.ts:622-631`, re-measured in `8b5b50b0`). A few more changes of this size will
  fail these guards. Follow-ups: the B7 owner checks whether the refit can write HF4a's round caps at sharp reversals
  more cheaply, and Q1's P-PDF size-variable bench is re-run (not re-run since HF4a).
- (B7g, tests) Mutant M15 survives: removing the shared-point check from the neighbour-pair shortcut in the fitter's
  coverage check (`src/features/export/pdf/fit.ts:1073-1087`, check at `:1082`) changes no output on any shape tried.
  The check runs both ways, so a piece wrongly accepted in one direction is refused in the other unless another piece
  passes within ε. A direct test needs a hook into the private fitter; the review accepts the shortcut as a speed path
  (B7g note, sections 6 and 10, item 2; B7g review, 9(f)).
- (B7g) Contours the refit leaves to B7f's writer keep its 0.45 pt bound, not B7g's 0.4: a contour the fitter cannot
  write or whose written path fails `keepsArea`, and a contour under 14 pt across (box diagonal) that B7f writes in
  fewer bytes; contours of four vertices or fewer (pencil grain holes) stay exact
  (`src/features/export/pdf/paths.ts:9-12`). The small-contour rule took 0 of 5,440 outlines in `pdfExport.bench` and 1
  of 1,738 in `pdf.bench` (B7g note, open issue 6; B7g review, 9(b) and 9(c)).
- (B7g) Smaller limits, all within the bounds: dashes under 3 pt have no straight run and can still bow; away from runs
  a merged line may tilt within ε (0.3 pt) of the spine; on fountain tapers a line may sit up to about 0.22 pt from its
  points; the corners where the straight sides of 16 pt fallback strokes meet the caps were checked in shots only. The
  unused 0.3 pt reserve would save about 10 % more bytes at a deviation of at most 0.32 pt, and taking it means changing
  the tolerance pin in `refit.test.ts` (B7g note, open issues 4, 5 and 7 to 9).
- (HF1, HF4b, H1) Palm contact size is not yet calibrated on a device. The default is 88 pt (64–112,
  `src/engine/input/config.ts:29`): a touch is a palm if it lands above it, grows past 100 pt (+12) within 150 ms or
  past 109 pt (+21) later (`src/engine/input/config.ts:45-55`; `src/engine/palm/shield.ts:426-430`, `:458`, `:493-522`).
  The numbers come from WebKit's source and a model of about 10.42 pt steps (`docs/notes/HF4b.md:17-19`, `:81-84`), not
  from iPad measurements. Legacy pre-HF1 values (32–56 pt) are dropped on load, so the default applies
  (`src/app/services/device/store.ts:70-109`). Since HF4d these limits are strict only in Draw mode or within 1.5 s of a
  Pencil event; elsewhere a flat finger or hand up to 112 pt may scroll or zoom (see the (HF4d) resting-hand entry).
  Kavin's retest of release 2 (`4323cc3`, 2026-12-10) found scrolling and pinching smooth and the palm tests clean, and
  HF6's trace records each touch's width and height (`docs/notes/HF6.md:174`, `:179`). Next: read the HUD touch details
  on an iPad (finger, flat finger, palm, hand edge) and tune the default (H1).
- (HF1, B6) Crop handles ignore the Contact size setting: `isPalmContact`
  (`src/features/images/ui/CropOverlay.tsx:42-48`) compares a touch against the static default
  `INPUT_CONFIG.contactSizePt.value` (88 pt), while the palm shield (`src/engine/palm/shield.ts:428`, `:495`) and the
  Zoom Box (`src/app/editor/inkExtras/ZoomBoxPane.tsx:455`) follow the user's `palm.contactSizePt`. It matters only once
  the slider moves from 88. Fix: read `clampConfig('contactSizePt', services.device.get('palm.contactSizePt'))` there
  and add a `CropOverlay.test.tsx` case at iPad sizes (41.7 pt passes, 104.2 pt is rejected) (HF1 review, finding 1).
  HF4d's relaxed limits must not apply there: a relaxed touch may only move the page (`docs/notes/HF4d.md:5-23`).
- (T12b) Five progress and result strings are plural on `{total}` and rendered with `t()`, so a total of 1 reads wrong:
  `settings.backupImportPartial` (`src/ui/strings/en.ts:972-973`, rendered at `src/app/sync/versions/backupJobs.ts:353`
  and `:368`: "Imported 0 of 1 notebooks…"), `settings.hwrRecognizing` (`en.ts:331`,
  `src/features/recognition/ui/RecognitionCard.tsx:144`), `state.importProgress` (`src/ui/strings/editor.ts:220`,
  `src/features/pdf/ui/PdfHostUi.tsx:101`: "Importing PDF · 1 of 1 pages"), `export.backupProgress` (`editor.ts:274`,
  `src/features/export/ui/ExportHostUi.tsx:83`) and `export.backupPartial` (`editor.ts:278`, `ExportHostUi.tsx:100`:
  "0 of 1 PDF backups exported"). Fix: `tPlural` on `{total}` with a `…One` key for each, as T12b did for
  `library.notebookCountOne` (T12b note, section 4).
- (T12b) A keyboard-focused notebook card shows two focus rings: `.openTarget:focus-visible` drops its outline and draws
  the ring on `::after` (`src/app/library/Library.module.css:307-314`, used at `src/app/library/NotebookCard.tsx:116`
  and `:127`), but the global 5 px `--focus-halo` box-shadow of `src/design/global.css:63-68` still paints on the
  element. Seen in Chromium and WebKit with a T12b probe. Fix: `box-shadow: none` in that rule (T12b note).
- (T12b) Possible double focus rings, from reading the CSS only (unverified): each rule below replaces part of the
  global `:focus-visible` style of `src/design/global.css:63-68` but not all of it, so if the element matches the global
  selector, the outline or the 5 px halo still paints beside the rule's own ring.
  `src/features/text/text.module.css:173-181` (`.handle`: `outline: 0` and a ring on `::before`; the halo stays);
  `src/app/editor/inkExtras/ZoomBoxPane.module.css:18-22` (`.pane`: its own inset box-shadow; the 2.5 px outline stays);
  `src/app/editor/elements/ElementsPopover.module.css:102-105` (`.cardButton`),
  `src/features/audio/ui/Audio.module.css:836-839` (`.selectorMenuItem`) and
  `src/features/images/ui/Images.module.css:128-132` (`.handle`): each an outline at −2 px offset; the halo stays (T12b
  note).
- (H2) At 320 px, when the public pages' header nav wraps below the brand, "About" sits 12 px (0.75rem) right of the
  left edge: `.nav-links a` has `padding: 0.25rem 0.75rem` (`public/legal.css:187-199`), which the footer offsets with
  `margin-inline-start: -0.75rem` (`:383-385`) and the header does not. Fix: the same margin on
  `.site-header .nav-links` inside `@media (max-width: 30rem)` (`:392`), keeping the wrapped "Open NotEnoughNotes" pill
  aligned; not needed before release (H2 review, nit 1).
- (H2) Public pages (/about, /privacy, /terms) are static copies of the app's tokens (`public/legal.css`); update them
  when the tokens or the privacy-relevant behaviour change (sync scopes, storage, handwriting model).
- (H2) Installed apps show the previous version of the public pages until the new service worker activates
  (`registerType: 'prompt'`).
- (H2, H1) Unverified: whether Cloudflare serves `/about/` (with the trailing slash) when only `about.html` exists
  (`vite preview` falls back to the app there; nothing links to it), and how iPadOS removes a Home Screen app's site
  data, so the Privacy page's deletion advice stays generic (H2 note, open issues).
- (H2) The app has no in-app link to the privacy policy, which Google's verification asks for. H2 suggests a
  "Privacy policy" row under Settings → About (`src/app/settings/sections/About.tsx`) that opens `/privacy`; Kavin needs
  to OK the copy (H2 note, recommended follow-ups).
- (tests) Synthetic finger contacts default to 22 × 22 CSS px (`resolveContacts`, `e2e/support/fingers.ts:45-46`), well
  under a real iPad fingertip (about 41.7 to 62.5 pt; `IPAD_FINGERTIP_PT` at `:21`, step values unverified). Real sizes
  are used only where a test sets them: HF1's two guards (`e2e/b13/settings.spec.ts:357-358`,
  `e2e/gestures-touch.spec.ts:510-511`), HF4b's size cases (`e2e/gestures-touch.spec.ts:545-850`), the palm tap after a
  pen line (96 × 104.2, `:940`) and `e2e/hf4d-pen-window.spec.ts`. `palmContact` defaults to 115 × 125
  (`e2e/support/fingers.ts:487-488`), above the 112 pt relaxed cap. Proposed: make the real size the default in a later
  test task.
- (B3, H1) The caption "Velocity width active for USB-C Pencil" (`toolOptions.usbcPressure`,
  `src/app/editor/tools/ui/ToolOptionsPopover.tsx`) turns on, and stays on, once any coalesced pen sample on
  pointer-down or pointer-move reads `pressure === 0` (`checkUsbcPressure`, `src/engine/tools/pen.ts:232-240`, called at
  `:246` and `:332`; `markUsbcPressureSeen`, `src/engine/tools/settings.ts`, an in-memory flag that nothing resets). It
  changes the caption only: widths follow each stroke's `pressureSource`, which simulates pressure only when the first 3
  readings are all 0 with a button down (`src/ink/sample.ts:132-148`). Whether a Pencil 2 or Pro ever reports 0 there is
  unverified; if so, the caption shows wrongly.
- (B13, Q1, HF6) The editor has no Settings entry (toolbar, More menu `EXTRA_MORE` in `src/app/editor/toolbarItems.ts`,
  ⌘/ overlay). Since HF6 the More menu ends with Export ink trace while the HUD shows
  (`src/app/editor/hud/traceExportRow.ts:20-34`), but the HUD is switched on in Settings → Gestures → Advanced, which a
  note reaches only through the sync popover's "Sync settings" (`src/app/sync/ui/SyncPanel.tsx:198-212`; hidden while
  sync is off) or by typing `#/settings/gestures` in Safari's address bar, which the Home Screen app does not have.
  Opened from the library, Export ink trace saves an empty trace (`src/app/editor/hud/traceExport.ts:46-49`). An entry
  needs the owner's OK on the copy.
- (B8, HF2) The audio replay overlay is not snapped like the tiles: it redraws matched strokes at zoom × dpr from the
  unsnapped page origin (`camera.toClient`, `src/features/audio/replay.ts:555`; `setTransform`, `:622`), so it can sit
  up to 0.5 device px off the snapped tiles, and strokes can look doubled or soft during replay and shift when it ends.
  Older than HF2. Fix: add the page's snap offset (`pageSnapOffsetPx`, `src/engine/render/tiles.ts:27`) to the origin,
  as `toSnappedViewport` does (`src/engine/core/engine.ts:184-195`), or expose that helper (HF2 review, F6; HF2 note,
  open issues).
- (Engine, HF2) The highlighter on dark paper changes colour when the Pencil lifts: the wet layer applies `screen` at α
  0.42 on its own transparent canvas (`src/engine/wet/wetLayer.ts:139-144`; `HIGHLIGHTER_COMPOSITE`,
  `src/ink/color.ts:83-87`), where `screen` acts as plain alpha, while the tiles apply it against the paper
  (`src/engine/render/highlighterScratch.ts:46-57`). On Slate paper at 820×1180 only 12–14 % of highlighter pixels match
  within 8/255 (max 23/255), and the ruled line hidden under the wet stroke shows after the commit; on light paper
  (`multiply`) the gap is small (max 15–18/255, over the ruled line only). Older than HF2. Fix idea: a CSS
  `mix-blend-mode` on `canvas.wet` that matches the tone while a highlighter stroke is wet;
  `e2e/hf2-ink-sharpness.spec.ts:599` checks the highlighter on light paper only (HF2 review, O2).
- (D4) The Library drawer opens and closes without motion (`src/app/library/Library.module.css:572–592`, `.drawerScrim`
  and `.drawerScrim .sidebar`), although `docs/design/README.md:26` and `docs/design/components.md:189` describe a
  slide. Add one with a reduced-motion fallback, and sample it mid-move in the README §8 E2E (D4d review nit 6).
- (D4b, D4d) With the docked banner, the regular-width Settings sheet's lower nav rows sit partly under it at 150 and
  200 % text (at 1180×820 over the Library: About, then Help and About; over the editor: Help and About, then Sync &
  storage, Handwriting search, Help and About; at 820×1180 over the editor, Help and About at 200 %). No row is wholly
  hidden, so WCAG 2.4.11 is met; the nav could reserve the band as well (D4d re-check A, probe P4).
- (H1) Netlify's credit-based Free plan caps usage at 300 credits/month (`https://www.netlify.com/pricing/`, verified
  2026-12-09: 20 credits/GB bandwidth = at most 15 GB/month if all credits go to bandwidth, 15 credits per production
  deploy, 2 credits per 10k web requests). Because each opt-in download of the self-hosted English HWR bundle transfers
  ~83 MB (`public/models/` + `public/ort/1.31.1/`), ~180 model downloads in a month would exhaust a 15 GB credit pool.
  `docs/DEPLOY.md` §1.3 therefore selects Cloudflare Pages (Free) as primary host (free, unlimited static asset requests
  and no charges for egress or bandwidth: `https://developers.cloudflare.com/pages/functions/pricing/` and
  `https://developers.cloudflare.com/workers/platform/pricing/`) and keeps Netlify (Free) as secondary fallback.
- (T12b, tests) Two optional test gaps (T12b review, nits 1 and 2): the custom-default case in
  `src/app/library/NewNotebookSheet.test.tsx:201-220` does not pick Grid and then Custom again (the review's probe
  stored the default unchanged), and `e2e/t12b-fields.spec.ts:702-725` checks the long query's caret at End only, not
  Home and then End again (both engines passed that in the review's probe).
- (Q2b review) A `findTruncatedControls` probe (`e2e/support/geometry.ts:926`) at 200 % text finds truncated labels: the
  Settings nav labels "General & appearance" and "Handwriting search" at 744–1024 pt; the One-finger drag segments
  "Scroll (recommended)" and "Nothing" at 507 and 744 pt, and "Scroll (recommended)" at 834 pt; and the toolbar position
  segments at 507–1024 pt. Seen at Q2b's head and at its base `58055a3` alike (Q2b review, outside Q2b). The Q2b
  re-check adds the "System setting" selects and the pane titles ("Ges…") at 200 %. Since LEFTOVERS-15 the Settings section titles wrap instead of
  ending in an ellipsis, at every width and text size, and since TYPE-SCROLL the Settings nav labels wrap without
  overlapping; the other labels in this entry are as they were.
- (TYPE-SCROLL, seen in its pictures, both also before it) At 820 pt and 200 % text the "Appearance" row label runs
  under its segments. At 320 pt and 200 % text the chevrons of "General & appearance" and "Handwriting search" in the
  Settings section list are partly or wholly past the card's edge.
- (FOCUS-CLEAR, cause unknown) Two browser tests each failed once on webkit-landscape in runs of several specs with
  two workers, and did not fail again: `e2e/q2-a11y-audit.spec.ts:754` (once, error text lost; then 0 of 20 alone and 0
  of 20 with a second worker, on both `98418ec1`'s app code and `87cd1436`) and the keyboard-only onboarding run,
  `e2e/b13/onboarding.spec.ts:490` (once, no welcome overlay after "Reopen Welcome"; then 0 of 5 on each).
- (FOCUS-CLEAR) A control is moved clear of the bars only when Tab or Shift+Tab focuses it. A bar that appears or
  grows afterwards, a rotation or a resize, and focus moved by VoiceOver or Switch Control without a Tab key can still
  leave it covered. In Chromium, Shift+Tab back into a text box is checked only sometimes (it depends on timing). Where no place within reach is clear (a
  control taller than the space between the bars, or at the end of the note) it stays covered, wholly or in part. A
  finger drag does not hold the page: Tab during one can move it. Not tried on an iPad.
- (FOCUS-CLEAR check) The selection bar and the placed format bar are not counted also when they are held at the screen
  edge and no longer follow the page, so a control under one then stays covered. An element behind the canvas or hidden,
  with its centre under a bar, would be counted with its whole box (`src/engine/core/clearOfBars.ts`; none is known).
  Both found by reading.
- (PEN-STOP review) A click or pen tap that draws nothing (on a link with select or the text tool, or a pen in the page
  margin or on a page that is not open yet) stops a glide or a page jump (`src/engine/input/router.ts:684`), as a tap
  on a gliding list usually does.
- (PEN-STOP review) A held, over-scrolled page is still pulled inside its limits by a rotation, resize, keyboard inset,
  wheel scroll or zoom during a stroke begun past the end (`setViewport`, `panBy`, `setZoom`, `fitWidth` in
  `src/engine/camera/camera.ts`). Found by reading, not reproduced.
- (PEN-STOP review) A page key, or a page button pressed by a finger, after the Pencil is down still moves the page
  under the stroke (`scrollTo`, `camera.ts`). The same holds for a Find jump whose results arrive during a stroke. Found
  by reading, not reproduced. (Add page, Duplicate, Insert PDF and Move to page no longer do: LEFTOVERS-17.)
- (LEFTOVERS-17 fix 1) Pages of another width arriving while the Pencil is down do not change the zoom. Fit width is
  then off until the fit-width button is used again (`setExtent`, `src/engine/camera/camera.ts`).
- (LEFTOVERS-17 fix 1, older than it) If the page being written on is removed (another window or sync) while the Pencil
  is down, the stroke is not stored, and Undo of the removal does not bring it back (`pages.edit`,
  `src/engine/core/engine.ts`).
- (LEFTOVERS-17 fix 1) After a page above the written one is deleted or moved down, the view can be past the start or
  end of the note. It springs back when the Pencil lifts.
- (PEN-STOP review) The browser budget "text boxes add at most 50 ms before the first preview frame"
  (`e2e/c2b-text-canvas.spec.ts:1199`) is unreliable on this server: on webkit-landscape, 13 runs on each build went
  over it 3 times before PEN-STOP and 2 times after (up to 80 ms; `docs/notes/PEN-STOP-review.md`).
- (TRAIN-15 check) With two windows and a full disk, a refused template's rollback can remove a template the other
  window added (`src/features/templates/custom.ts:232-236`), and a re-read can put an older value over a newer one in
  memory (`src/app/services/device/store.ts:206`). Rare; `docs/notes/TEMPLATE-SAVE-review.md` 3,
  `docs/notes/SETTING-ORDER-review.md` 6.
- (Q2b review) The font family picker ("JetBrains Mono") overflows by 11 px at 320 pt and 200 % text. It is the
  `FaceRadio` radio group (`src/features/text/ui/FaceRadio.tsx`) of the Text tool options
  (`src/features/text/ui/TextToolOptions.tsx:48`), shown in the editor and in Settings → Toolbar & presets
  (`src/app/settings/sections/Toolbar.tsx:28`). Seen at Q2b's head and at its base `58055a3` alike (Q2b review, outside
  Q2b). The Q2b re-check saw it again.
- (Q2b review) At 1180×820 the install coach mark sits fixed at the top right (`src/app/pwa/installHint.module.css:2`)
  over the "Library backup" card in Settings → Sync & storage, so [SET-1]'s Sync & storage sweep at the wide sizes
  (`e2e/q2-a11y-audit.spec.ts:600`) checks the coach too, in axe and in geometry (see the (B13, B14) install coach mark
  entry). Seen at Q2b's head and at its base `58055a3` alike (Q2b review, outside Q2b).
- (Q2b review) In Settings → Sync & storage, the App updates card's "Check for updates" icon touches its label
  (`src/app/settings/sections/Sync.tsx:198-199`), and the card has an empty band at the bottom (probably the status row,
  `:202-211`, which stays empty until a check runs; unverified). Seen at Q2b's head and at its base `58055a3` alike (Q2b
  review, outside Q2b).
- (Q2b review, tests) Q2b's `pointer-events: none` scan (`e2e/support/geometry.ts:279-289`) looks only at nodes that are
  fixed or sticky and painted themselves, but `pointer-events` is inherited, so a painted static child of a transparent
  fixed wrapper is skipped (the review's mutant `mc4t` passes). Fix: also scan the painted descendants of fixed and
  sticky nodes, or set `pointer-events: auto` on them for the hit-test and restore it after. Q2b's fix round deferred it
  because `e2e/support/geometry.ts` was fenced (Q2b review, B7; Q2 note, Q2b fix round, follow-ups).
- (Q2b review, tests) Gaps in Q2b's focus-ring check (`e2e/support/geometry.ts`): an outline colour that `parseColor`
  (`:141-151`) cannot read, such as `oklch()` or `color()`, leaves the ratio at 0, which the gate at `:364` passes; only
  the first `box-shadow` colour is judged (`:339-341`); and with a shadow ring and no outline, a resting border of 1 px
  or more at 3:1 counts (`:355-362`), so a control can pass with no visible change on focus. Fix: fail on a colour it
  cannot read, parse every shadow colour, and require a change from the style after `blur()`. Q2b's fix round deferred
  it because `e2e/support/geometry.ts` was fenced (Q2b review, B8; Q2 note, Q2b fix round, follow-ups).
- (Q2b review, tests) The overlay focus walks from Q2b's fix round check less than the shared walk:
  `walkMenuFocusLightDark` and `walkContainerFocusLightDark` (`e2e/q2-a11y-audit.spec.ts:159-227`, `:229-298`) hit-test
  only the centre point (`:205`, `:279`) and count any outline of 2 px or more, or any `box-shadow`, as a ring
  (`:208-209`, `:282-283`), so a resting shadow passes and no contrast is checked; the container walk passes when it
  reaches its cap of 25; and the floors (`:371`, `:433`, `:459`, `:461`, `:505`) are far under the counts at 507 pt
  (new-notebook sheet 4 of 8, Pen popover 8 of 20, More menu 5 of 25, navigator sheet 4 of 16–19). Fix it with the two
  entries above (Q2b review, B7 and B8) once `e2e/support/geometry.ts` is open again: reuse its hit-test and ring check
  and set the floors per width class from measured counts (Q2b re-check, R4).
- (Q2b review) The install coach mark does not close on Escape: `InstallCoachMark` is a non-modal `<section>` with Close
  and "Remind later" buttons and no key handler (`src/app/pwa/installHint.tsx:88-147`). The Q2b review suggested closing
  it on Escape; Q2b's fix round capped the compact card's height and left Escape to a UX and accessibility follow-up
  (Q2b review, B4; Q2 note, Q2b fix round, follow-ups).
- (Q2b) In drawer mode (744 pt and wider) the Page Navigator is modal to the pointer but not to the keyboard: a
  transparent full-screen scrim closes it on any press outside the drawer
  (`src/features/templates/ui/PageNavigator.tsx:1474-1480`; `.drawerScrim`,
  `src/features/templates/ui/Pages.module.css:112-118`), but the drawer does not trap focus (`trapFocus: false`,
  `PageNavigator.tsx:721`), so Tab can move focus out of the open drawer. Decide between trapping focus and dropping the
  scrim (Q2 note, Q2b fix round, follow-ups).
- (Q2b review, tests) Q2b's fix round added focus walks inside the new-notebook sheet, the Pen popover, the editor More
  menu and the Page Navigator (Q2b review, B3), but not the optional ones inside the Elements popover, the Find bar, the
  canvas context menu and the selection More menu; a later audit pass can add them (Q2 note, Q2b fix round, follow-ups).
- (B10, H1) The Cloudflare Pages build of release `b2a3992` failed once (18:47 UTC, 82 s after the push; the log is only
  in Kavin's Cloudflare dashboard). The same build command (`fetch:models`, `build`, `check:dist`, `check:bundle`;
  `docs/DEPLOY.md` §3.2) passes on a clean copy of `b2a3992` with Node 26.14.0, with and without
  `VITE_GOOGLE_CLIENT_ID`, and the empty-commit retry `280d8d6` (same tree) deployed. Cause unknown, probably a
  transient install or download step: `fetch:models` fetches each of the six model files (about 68 MB) from
  huggingface.co once, with no retry (`download`, `scripts/fetch-models.ts:315-319`). Follow-up: make `fetch:models`
  retry; optionally read the failed log.
- (CI) E2E browsers abort when the owner's last login session on the server closes: the user's systemd manager and
  session D-Bus restart (`loginctl` reports `Linger=no`), Chromium logs "FATAL … D-Bus connection was disconnected.
  Aborting.", WebKit's MiniBrowser exits, and the running tests fail with "Target page, context or browser has been
  closed". The RC2 CI (release-hf2 `cbad769`) lost four tests this way (`e2e/u1-a11y-and-shell.spec.ts:71`,
  `e2e/t10a-notifications.spec.ts:118`, `e2e/b14p-present.spec.ts:174`, `e2e/b13/settings.spec.ts:412`); all passed on
  re-run. Mitigation: run E2E and CI on a private session bus by wrapping the command given to `scripts/ci-slot.sh`, as
  in `-c 'timeout 5400 dbus-run-session -- npm run ci'` (dbus 1.14.10); `b14p-present.spec.ts:174` on chromium-landscape
  and `t10a-notifications.spec.ts:118` on webkit-portrait passed that way, and train 12's full CI runs under it. The
  host-side fix, linger for the owner's account (`loginctl enable-linger`), needs the owner's OK and is not done.
- (Q1) P-PAN settle reads about 516 ms against 250 ms since Q1 follow-up 2 (train 12; p50 516.3 and 497.6 ms, p95 548.8
  and 532.8 ms on the 3,000-stroke and pencil pages, load 11 to 15), because at a steady 60 fps the bench's pan ends
  fast enough to start the camera's momentum glide (ADR-0006 §3 window and threshold, ADR-0002 §5 decay), which the
  settle clock counts (`check()` in `e2e/perf/drivers.ts:745-758` clears `coveredAt` whenever the camera moves); a bench
  finding, not a regression (unchanged product code, and no tile work in any measured pan). Coordinator decision:
  proposal 2 (start the settle clock when the camera stops and report the glide on its own), as a bench follow-up after
  train 12 (Q1 note, follow-up 2, deferred item 11).
- (Q2b) Opened from the Library, Settings → Toolbar & presets labels every radial slot as unavailable
  ("Highlighter (unavailable)", "Undo (unavailable)" and so on; `settings.radialUnavailable`,
  `src/ui/strings/en.ts:503`), because the editor's actions are not registered there and the label falls back when
  `services.actions.get()` finds no action (`labelForSlot`, `src/app/editor/tools/settings/index.tsx:230-238`; the slot
  menu's choices, `:217-219`), which reads as if the actions were broken. UX follow-up: show the plain label outside the
  editor; any copy change needs the owner's OK.
- (B14, tests) The keyboard-shortcut chunk (`appKeyboard-*.js`) can fail to load under heavy load (`vite:preloadError`):
  `e2e/d4d-contrast.spec.ts:541` failed with the `[keymap] load failed` error of the (tests) WebKit reload entry on
  `webkit-landscape` in train-12 CI #2 and on `webkit-portrait` in train 13's final CI, and passed on re-run both
  times. The traces are gone; probably the same cancelled load (unverified): the test opens `./#/` (`:565`), and
  `openNotebook`'s `page.goto('./')` (`e2e/support/editor.ts:30`) then replaces that document while its idle keymap load
  may still run. On a device the same error can follow an online fetch failure before the service worker has cached the
  chunk: the import resolves `undefined` (the (B14, U1) lazy chunk entry) and the false "updated in another tab" banner
  shows (P1d). The next key press loads the chunk again and is replayed if that works
  (`src/app/keyboard/lazyKeymap.ts:172-177`, `:205-213`); if the browser keeps the failed fetch instead (unverified),
  the keyboard shortcuts and the Gestures & shortcuts overlay (⌘/), which the chunk installs
  (`src/app/keyboard/appKeyboard.ts:1-5`), stay off until a reload. Follow-up: retry a failed import once in the loader,
  and offer a reload only if that fails and a new build is confirmed (the (T9a, B14) P1c and P1d entries); a
  `vite:preloadError` handler cannot do the retry, since the event carries only the error.
- (B12, HF5) Slow scribbles do not erase (Kavin's report). Scribble to erase needs three alternating sharp reversals
  within 700 ms (`scribbleWindowMs`, `src/engine/input/config.ts:104`; checked at `src/ink/scribble.ts:417`), which is
  two passes of about 350 ms, so a slower scribble over ink stays ink (shading). HF5 (`1862521`, merged in train 13 as
  `4fd97df3`) swept longer windows and held the change, as no window is safe: each longer one also lets zigzag
  handwriting such as `www`, `vvv` and `MMM` erase the ink it is written over at speeds that are safe today (in its
  corpus, 11 new erases at 750 ms and 94 at 1,500 ms; hatching inside an open circle from 900 ms), and a false erase
  loses writing, which is worse than a missed erase. The same corpus found false erases at today's 700 ms: narrow
  `www`/`vvvv` and joined `WWW`/`MMM` written straight over ink at normal speed or faster erase it (103 of 3,024 runs),
  and so does fast hatching inside an open circle (3 of 420); one Undo restores the ink, and ADR-0006 §4 asks for zero.
  Next: Kavin's two recordings from the HF6 trace export (three slow scribbles within one minute; `www vvv MMM` written
  over a word), then a re-run of the corpus with them. Workaround: the eraser tool, or a faster scribble (passes of
  about a quarter second). HF5's corpus is in the tree as a test (`src/test/ink/scribbleSpeedCorpus.ts`,
  `src/engine/gestures/scribbleSpeedCorpus.test.ts`, with an on-demand report at `:826`; `docs/notes/HF5.md:6-35`, open
  issues 1 and 2 at `:253-259`). It did not sweep a stabiliser above 0 or, for draw-and-hold, a zoom above 1, and short
  slow legs (12 pt at 500 ms per pass or slower) fail `MIN_LEG_STRAIGHTNESS` at any window (`:260-264`).
- (HF4d) A resting hand can leave a small scroll. Outside the 1.5 s pen window in Scroll mode, a hand contact up to
  112 pt can scroll or zoom the page (never ink, tap, hold, undo or move a selection). If it starts moving the page more
  than 0.75 s before Apple Pencil touches down or hovers, it becomes a palm when the Pencil arrives, but the page is not
  moved back. The 0.75 s (the Pen arrival setting) counts from when the hand landed, not from when the page started to
  move as HF4d review finding 4 said (`docs/notes/HF4d-review.md:68-69`), so a scroll that a hand starts after resting
  that long is not moved back however soon the Pencil follows (`src/engine/gestures/recognizer.ts:750`, `:779`;
  `src/engine/palm/shield.ts:387`; `src/engine/gestures/index.test.ts:717-746`). The contact may grow to 124 pt within
  150 ms and to 133 pt later (`src/engine/palm/shield.ts:493-498`); with One-finger drag set to Nothing the limits relax
  too, but a hand then moves the page only in a two-finger pan or pinch (`docs/notes/HF4d.md:13-17`, `:103-105`). In
  Draw mode, or within 1.5 s of a Pencil event, the strict limits apply (88 pt by default), so Draw mode avoids it. In
  release 2 (`4323cc3`) and train 13 (`src/engine/palm/shield.ts:332-340`, `:372-394`, `:426-430`, `:458`;
  `src/engine/input/config.ts:29`, `:32`, `:40`, `:45-55`; `docs/notes/HF4d.md:5-23`; ADR-0006 §2,
  `docs/adr/0006-input-gestures-platform-bridge.md:158-166`). Wording from HF4e (`docs/notes/HF4e.md:113-118`) after
  HF4d review finding 4 (`docs/notes/HF4d-review.md:64-74`). Kavin's release 2 retest (2026-12-10) found scrolling and
  pinching smooth and the palm tests clean. No test checks the 133 pt late cap.
- (B5, HF4d review, HF4e) A resting hand can place an armed text box. While a text box is being edited and a tap on its
  move grip or a resize pill has armed that handle, a quick single touch on the same page (lifted within 0.5 s, moved
  under 10 px), even a palm brushing the glass, moves the box there or sets its width; on another page it only disarms
  the handle. Armed placement listens to raw capture-phase pointer events and never asks the palm shield
  (`src/features/text/controller.ts:469-482`, `:519-526`, `consumeTap` at `:526`, listeners at `:549-551`;
  `src/features/text/handles.ts:292-303`); one Undo puts the box back (`:150-155`). Seen in the code, not yet on an iPad
  (unverified). Older than HF4d, which changed nothing here (HF4d review, finding 11,
  `docs/notes/HF4d-review.md:120-124`); in release 2 (`4323cc3`) and train 13. Proposed fix (HF4e hand-off 3,
  `docs/notes/HF4e.md:129-134`): route armed placement through the palm verdict and ignore touches the shield marks as
  palm or relaxed, so a resting hand cannot place the box.
- (HF4a, H1) What HF4a's outline fix leaves (release 2 and train 13): stem beads and Fountain blobs
  (`docs/notes/HF4a.md:511-515`), notches of 3 to 12 device px in 31 of 8,640 cases (`:488-501`), and 6 of 1,440
  Fountain cases that pinch to 36–48 % (HF4a review, findings 3 and 4, `docs/notes/HF4a-review.md:46-59`). Two earlier
  candidates are unchanged: the Pencil tool's grain (`capsuleRadius`, `src/ink/pencil.ts:377-383`) and broken contacts
  (`cancelShortMs`, 80 ms, `src/engine/input/config.ts:33`; `src/engine/input/router.ts:485-504`). Kavin's release 2
  retest saw no cuts. If dots come back: tune the grain constants (allowed under v1, `docs/IPAD_CHECKLIST.md:245-248`),
  stitch fragments, and keep the default stabiliser at 0. H1 checks S3-9.
- (HF4a) Cached thumbnails keep the old outline: library covers
  (`src/features/templates/ui/LibraryCoverThumbnail.tsx:30`, `:39`) and page navigator cards
  (`src/features/templates/ui/PageNavigator.tsx:138`) of pages not edited since release 2 (`4323cc3`) can still show the
  pre-HF4a cuts at 280 px (`src/features/templates/thumbnails.ts:35`). The cache key is `THUMB_RENDERER_VERSION`, still
  1 (`:34`), plus the page's inputs (`:154-170`), and a match keeps the stored image (`:971-992`), so HF4a's change does
  not reach them. `docs/notes/HF4a.md:328` says nothing cached survives a reload, which is wrong for these; ADR-0002
  notes it (`docs/adr/0002-app-architecture-and-ink-engine.md:234-235`). Workaround: edit the page (a new thumbnail
  follows after at least 1 s, `src/features/templates/thumbnails.ts:36`). Fix: bump the version to 2 (HF4a review,
  finding 6).
- (tests, HF4a review) HF4a's tests do not prove the fix: the E2E `e2e/hf4a-ink-necks.spec.ts` also passes on `68f6943`,
  so a fail-first check needs Kavin's trace, and mutants M2 (`src/ink/core.ts:744-747`) and M3
  (`src/ink/core.ts:464-496`) survive `src/test/ink/necks.test.ts` (HF4a review, findings 1 and 2,
  `docs/notes/HF4a-review.md:26-44`).
- (HF4b) Dropping a legacy Contact size value can lose another tab's save: the load deletes pre-HF1 `palm.contactSizePt`
  rows (32–56 pt) without reading them again in the same transaction (`src/app/services/device/store.ts:70`, `:96-109`),
  so a value another tab saved in between is deleted and the setting falls back to 88 pt. Very rare: it needs a second
  tab to save the setting at that moment. Fix: re-read the row in the read-write transaction before deleting it (HF4b
  re-check, R3, `docs/notes/HF4b-review.md:416`).
- (HF3) Since HF3 the hold snap ignores small shapes: a circle under about 60 px (11 mm) or a small checkbox stays as
  drawn (`src/engine/tools/holdGate.ts:17-57`; `docs/notes/HF3.md:303-305`, `:329-330`). Use the Shapes tool for them.
- (B13, HF3) Welcome exercise 4 does not match HF3's snap: the seeded text says "Draw a rough circle and pause briefly"
  (`src/app/onboarding/strings.ts:28`, frozen at `:20-31`), while the card says "big circle"
  (`src/ui/strings/en.ts:263-265`). The seeded text also runs to 352.9 pt against its frame of 292–340 pt
  (`src/app/onboarding/welcomeLayout.ts:48`), 6.9 pt into the drawing zone at 346 (`:49`; `docs/notes/HF3.md:418-425`;
  WebKit on Linux, iPad unverified). Fix: a Welcome v2 seed (`docs/notes/HF3.md:464-470`), and the mockup
  (`docs/design/mockups/onboarding.html:382`, `:387`), which still shows the v1 wording.
- (B13, HF3 review) At 200 % text the Welcome card's open panel runs past the bottom of the window (to 869 at 820 high,
  to 1229 at 1180 high), and at 320 pt it scrolls sideways (332 against 302 px) (`docs/notes/HF3.md:414-416`). Older
  than HF3 and measured before V1; V1's panel cap applies only below 600 px
  (`src/app/onboarding/WelcomeOverlay.module.css:169-171`).
- (HF6) Export ink trace has limits: at 1180×820 its row is the last item of a More menu that scrolls
  (`docs/notes/HF6.md:218-219`), and it shows no toast when done (`:223`); the trace keeps at most 60 s or 16,384
  events, which are lost on reload, on leaving the note or when the HUD is turned off (`:209-211`), and it records no
  router or palm decisions (`:220-222`).
- (V1 review) Reduce transparency does not change the floating glass: `--glass-rt-bg` equals `--glass-bg` (`#fcfcfc`
  light, `#202025` dark; `src/design/tokens.css:105`, `:109`, `:401`, `:405`, `:480`, `:484`) and `--glass-backdrop` is
  already `none`, so the RT rules (`:622-633`, `:635-642`) change only `--border-glass`, the inner highlight and the
  scrim, and the resting editor looks the same with RT on or off (0 px differ in the V1 review's probe). Q2's token
  proposal, RT glass of `#F4F5F7` light and `#18181D` dark (`docs/notes/Q2.md:236-238`, repeated with contrast ratios in
  V1's Phase B note), has the V1 review's support and waits for the owner's design approval. If it is adopted, the
  low-contrast preset ring (`lowContrastLight` in `src/app/editor/toolbarItems.ts`) must measure each ink against the
  capsule background of the active mode (default, RT or high contrast), and V1's RT baselines
  (`a11y-rt-{paper-sheet,zoom-box}-{light,dark}`, `e2e/v1-visual-baselines.spec.ts:799-860`) are shot again after it
  lands. The test side is the [TOOL-1] reduced-transparency check entry.
- (V1 review) On a focused text box, the two width pills (the side resize handles) cover the first and last letters:
  each pill is centred on the box edge (`.pillStart`, `.pillEnd`, `src/features/text/text.module.css:188-206`; a
  10×28 pt pill in a 44 pt target, both in screen points), and the text starts at the box edge (`.root` has no padding,
  `:2-13`), so in V1's `text-format-bar-light` baseline the pills sit over the "F" and the "s" of
  "Fourier Transform Notes". Pre-existing (V1 review, nit 5).
- (V1 review) The colour square in the custom colour panel takes pointer input only: it is a `div` with `role="group"`,
  pointer handlers and no `tabIndex` (`src/app/editor/tools/ui/ColorPicker.tsx:439-457`), so it cannot be focused, and
  the keyboard path to a custom colour is the hue slider (`:459-469`) and the hex field (`:472-490`). Pre-existing (V1
  review, nit 7).
- (V1 review) At 1180×820 the Pen options popover scrolls (V1's two `tool-options-pen` baselines): `.popover` caps its
  height at 60 % of the viewport (`min(60vh, …)`, `src/ui/overlays/Overlays.module.css:117`), 492 px at 820 px high, and
  the Pen panel is taller. Pre-existing (V1 review, nit 12).
- (V1) At 102–117 % text the pen-type segments in the Pen options sheet stack early at 320 pt: the stacking threshold (a
  13.75 em container query) grows with the text size, while `.section` stays 238 px wide
  (`src/app/editor/tools/ui/ToolsUi.module.css:127-128`). Accepted on purpose in V1's re-check (S1, `8e4b539f`); a
  `@media (max-width: 380px)` rule is the option if it matters.
- (V1, tests) Some of V1's visual baselines encode known defects: `text-format-bar-light` (the width pills), the slim
  `settings-general` shots (the cut-off title), the landscape `tool-options-pen` shots (the scrolling popover) and the
  `a11y-rt-*` shots (the RT glass); see the entries above. They mask the audio regions
  (`e2e/v1-visual-baselines.spec.ts:746-760`), exist for Linux WebKit only (`playwright.config.ts:80-81`) and must be
  shot again after a Playwright, WebKit or font update. Gaps: nothing asserts that the Pen swatches are above the fold
  at 320×800 with 100 % text (`docs/notes/V1-review.md:1335`), and the Highlighter and Shapes popovers are checked only
  at 100 % text and only where the toolbar shows their button (`e2e/v1-layout.spec.ts:332-369`).
- (C2, C2b) Drag start and Copy render the whole page: `renderSelection` (`src/engine/core/engine.ts:878`) draws the
  full page at 2x and encodes it synchronously, about 150 ms per drag start or Copy on WebKit (C2 review, minor 1,
  deferred; `docs/notes/C2b.md:299-300`). A side over 2,048 pt falls back to 1x (`src/features/export/session.ts:189`;
  `docs/notes/C2.md:694-699`); whether Copy's 2x render can fail silently is unverified. Follow-up: render only the
  selection's rectangle, and draw the drag preview without the PNG round trip (`docs/notes/C2b.md:321-324`).
- (B7, C2) In SVG and PDF output, typed text sits about 13 pt lower than on the page, from B7's `placeRun` and `drawRun`
  (`docs/notes/C2.md:706-711`; `docs/notes/C2b.md:166-168`, follow-up 3 at `:326`).
- (C2b) In flat renders (Copy, Share as image), checkbox outlines use `#767676` (`src/features/text/flat.ts:20`,
  `:136-146`), darker than WebKit-GTK's native box on screen (`docs/notes/C2b.md:291-292`). Follow-up: an app-drawn
  checkbox, so that screen and image match (`:327`).
- (tests, C2b review) Mutant M5 (`src/engine/render/renderPage.ts:86`) survives
  `src/engine/render/renderPage.test.ts:179-208`: its fake `dom` kind has no draw spy and no `itemEnv`. Test-only: live
  tiles draw no text (C2b review, minor 1, `docs/notes/C2b-review.md:21-24`).
- (B3s, C2b) A system `pointercancel` during a selection drag commits the move instead of cancelling it (older B3s
  behaviour; C2b open issue 10, `docs/notes/C2b.md:307-308`).
- (B6) Undoing an image insert announces "Undid image.insert": `src/features/images/ingest.ts:248` passes the history
  label `'image.insert'` into `'editor.undoAnnounce'` (`src/ui/strings/editor.ts:136`) through
  `src/engine/history/engineHistory.ts:157`. Found in C8's re-check 2 (R6, an aside; `docs/notes/C8-review.md:522` at
  `db9faddc`); older than C8. Fix: give each history entry a display label.
- (HF4c) If iPadOS cancels one touch while touches that landed with it are still in the grazing buffer (`grazingMs`,
  50 ms by default), the whole buffered group is dropped: a pinch begun with a third contact that iPadOS cancels does
  not zoom until the fingers lift and land again (HF4c review finding 6).
- (Engine, HF7) Left open by HF7 (release 3; `docs/notes/HF7.md:238-245`): an engine press on a canvas control shows no
  pressed state (`:active` does not apply after a prevented `touchstart`); a VoiceOver double-tap on the card should
  arrive as a click with no contact before it, which the click filter passes (unverified on a device; Kavin's retest
  step 9 at `:263`); and links and checkboxes inside a text box being edited were not tested. Any later button inside
  the canvas must carry `data-nen-canvas-control` (`src/engine/input/canvasControls.ts:18-19`), or a finger or Pencil
  tap will not press it; one placed over a page also needs a `controlAt` guard before the `claimTool` at
  `src/engine/gestures/recognizer.ts:570-579`, or, with One-finger drag set to Draw, a finger on it draws instead of
  pressing it (`docs/notes/HF7.md:269-271`; HF7 review finding 3).
- (C8) While a text box is being edited, a one-finger scroll (One-finger drag on canvas set to Scroll) or, with that
  setting on Draw, a pinch or two-finger pan ends the edit and closes the keyboard; the Text tool stays selected, locked
  or not (C8 fix rounds 3, 5 and 6: `d1a9ec66`, `64c68829`, `ec20ddf0`; `e2e/c8-tool-lock.spec.ts:342-354`, `:424-451`).
  With Scroll a pinch keeps the edit, and with Nothing so does a one-finger drag (`docs/notes/C8.md:182`, `:362-371`).
  Keeping the edit through a scroll needs a recognizer change (`src/engine/gestures/recognizer.ts:740-747`, `:570-574`),
  planned as a later task. In train 13 with C8's tool lock; not in a release yet.
- (B12, T14d) Two fingers that rest completely still for 0.6 s and then pinch still undo one step, and the pinch does
  not zoom until they lift and land again: up to that moment this is the two-finger hold (PRD gesture map). A creep
  slower than about 7 pt/s of finger distance reads as still too. While a text box is edited with One-finger drag on
  Draw, such a hold undoes the typing. Workaround: start the pinch moving, or use Redo; Settings, Gestures can turn the
  hold off or lengthen its delay.
- (C6) Until the dash code has loaded, dashed and dotted strokes draw solid and then redraw dashed. The load starts when
  the editor opens and is never awaited; how long it takes was not measured. If it cannot load, they stay solid with no
  message until the next editor open tries again. The line style itself is kept in the note either way; library
  thumbnails are not cached solid, and exports carry their own copy of the dash code (`src/ink/dashKit.ts:4-9`;
  `docs/notes/C6.md:78-82`, `:401-402`). In train 14; not in a release yet.
- (C6) Ballpoint and fineliner presets now carry a line style. A build from before C6 (release 3 and earlier, and
  train 13) that rewrites the presets, for example to reorder or rename one, drops it, and that preset draws solid
  again; presets are a preference, not note data (`docs/task-specs/C6.md:137`, `:297-298`; `docs/notes/C6.md:163`,
  `:399-400`). In train 14; not in a release yet.
- (T14u) Search: words with Thai or Lao marks or Khmer signs can be indexed as short fragments (`เครื่อง` →
  `เค`,`รอง`), so a query can also match a page holding the pieces in different words; a Khmer word inside a sentence
  may not be found when typed alone (`ខ្មែរ` in `ភាសាខ្មែរ`, also before T14u). `processText` is not idempotent for a
  lone U+3099 beside a non-decomposing number such as `৴` (without `Intl.Segmenter`) or U+19DA; no realistic text
  does this (`docs/notes/T14u-review.md`).

## Platform constraints to track (from early research; verify in Phase 1)
- No Mac/Xcode on the dev machine: native iOS builds can only be produced on cloud macOS CI (needs user OK).
- Web apps cannot block iPadOS system gestures (screen edges, 4/5-finger multitasking, Pencil corner swipes).
- Apple Pencil double-tap / squeeze are not exposed to web content (native shell needed).

## Resolved
- (PEN-STOP; fixed in FOCUS-CLEAR) `e2e/type-scroll.spec.ts` "ink begun during a page jump" expected the jump to go on
  after the pen landed, and failed since PEN-STOP. It and the glide test beside it now require the page to stand still
  from pen-down until the forced scroll.

- (TYPE-SCROLL, older than it; fixed in FOCUS-CLEAR) A control focused with Tab could rest under the page number,
  toolbar or a banner, as "Choose template…" did at 320×800 (WCAG 2.4.11). The page now pans until it is clear
  (`src/engine/core/clearOfBars.ts`, `e2e/focus-clear.spec.ts`). Not tried on an iPad. Not in a release yet.

- (TYPE-SCROLL, older than it) The pen did not stop a glide or an animated page jump, so the page moved under a stroke
  begun during one. Fixed by PEN-STOP: a Pencil or mouse contact that starts a tool action stops every camera
  animation before its first sample is mapped (`e2e/pen-stop.spec.ts`, `docs/notes/PEN-STOP.md`).

- (LEFTOVERS-15; fixed in TEMPLATE-SAVE) A storage failure while importing a picture as a page template showed no
  message. The paper sheet now says the picture could not be saved and lists no template. Not tried on an iPad. Not in
  a release yet.

- (LEFTOVERS-15; fixed in TYPE-SCROLL) WebKit scrolled the canvas box while typing and left it scrolled. A native
  scroll of the box is now made as a camera pan (`src/engine/core/engine.ts`, `panInsteadOfScroll`). Not tried on an
  iPad. Not in a release yet.

- (T12b; fixed in train 14) Search fields showed two clear buttons. `SearchField` now hides the native one
  (`src/ui/primitives/Forms.module.css`). Not in a release yet.
- (C3, C6; fixed by T14m in train 14) Dashed and dotted arrows drew their heads with the same dashes as the shaft. The
  heads are now solid (`src/ink/dashHeads.ts`). Not in a release yet.
- (C3, C6; fixed by T14o in train 14) The selection's More menu was capped at 60 % of the height with nothing to say it
  scrolled. It now uses the room on its side and shows a fade where it still does not fit. Not in a release yet.
- (B3s; fixed by T14p in train 14) At 320 pt the selection action bar's More button could sit partly off screen. Not
  in a release yet.
- (Q2b; fixed by T14j in train 14) At 320 pt the Settings radial "Slot 6" button ran past its card. Checked again in
  LEFTOVERS-15 at 100, 150 and 200 % text, Chromium and WebKit. Not in a release yet.

- (B12, C8 re-check 6; fixed by T14d) A pinch or pan that started slowly (under 8 pt in the first 0.6 s) fired the
  two-finger hold and undid instead of zooming. The hold now ends once the finger distance or midpoint has moved more
  than 4 pt (`docs/notes/T14d.md`). Not in a release yet.
- (B3, C6) Auto-Fill Closed Shapes was not built: codec v1 bit 7 `filled` existed since C6a (ADR-0003 §3 amendment), but
  nothing drew a fill or set one. Closed by C6 (`ca8a127b`; merged into train 14 as `1590bcc3`, 2026-12-10; not in a
  release yet): closed recognised shapes (triangle, rectangle, ellipse, polygon) drawn with the ballpoint, fountain pen,
  fineliner or pencil can carry a fill, a wash of the stroke's own ink at `SHAPE_FILL_ALPHA` (0.18,
  `src/ink/fill.ts:19`). Auto-fill closed shapes in the Shapes options (off by default) fills new closed shapes from the
  Shapes tool and the pen hold-snap, and More's Fill shape row toggles a selection's fill; a tap inside a fill selects
  the shape, and both erasers hit only its outline (`docs/notes/C6.md:14-20`). Kavin's iPad retest is
  `docs/IPAD_CHECKLIST.md` S3-16 to S3-18.
- (B3e, U1, Q2c) Action toasts covered the lower rows of menus inside sheets at 320 pt. The Elements card menu below
  507 pt and, since the T12 menu landmark fix (`a53ea70`, train 12; T12 menu landmark review, M1), Page
  Navigator → "Actions for page n" below 744 pt portal into the modal Sheet, whose `.scrim` is a stacking context at
  `--z-sheet` 60 (`src/ui/overlays/Overlays.module.css:1-7`), so a toast (`--z-toast` 70, `:388-402`;
  `src/design/tokens.css:223-224`) covered the card menu's last row (Delete) and the page menu's Clear page row and took
  the taps meant for them (Train-12 CI #2, `e2e/b3e-elements.spec.ts:730`). Resolved in Q2c (`ccd8dd0c`, tests
  `f6691d9c` and Q2d's `b70cf907`; merged into train 13 as `90cf2321`): while either menu is open inside a Sheet,
  `useSheetMenuOpen` sets `data-sheet-menu-open` on the root element (`src/ui/overlays/landmarks.ts:77-97`, ref-counted;
  called from `src/app/editor/elements/ElementsPopover.tsx:206` and `src/features/templates/ui/PageNavigator.tsx:323`),
  and the toast drops below the scrim and lets taps through (`src/ui/overlays/Overlays.module.css:421-424`). It stays in
  the Notifications landmark for VoiceOver and is back on top, its action usable, as soon as the menu closes
  (`docs/notes/Q2.md:672-673`). `e2e/b3e-elements.spec.ts:1139-1263` opens each menu at 320 pt with a toast up and
  checks that a hit test at the centre of every row finds the row, that the toast stays in the Notifications landmark,
  and that its action can be hit again after the menu closes; unit tests check the flag
  (`src/ui/overlays/overlays.a11y.test.tsx:287-316`, `src/app/editor/elements/elements.test.tsx:1488-1524`,
  `src/features/templates/ui/PageNavigator.a11y.test.tsx:292-368`). The RC3-1 E2E, whose comment cites this issue, still
  lets the toasts clear before its hit tests (`e2e/b3e-elements.spec.ts:748-750`, `89acd71`); that wait could now go
  (unverified). Q2c does not change save toasts over the Sheet's lower cards while no menu is open.
- (Q2b review, Q2c, Q2d) At 320 pt Q2b's wrap of the segmented controls (`flex-wrap: wrap` under a 400 px media query)
  left one segment alone on a row, stretched to the full 236 px track, in 7 of the 9 groups a 320 pt user can reach, at
  some text size; a lone full-width segment read like a separate button (Q2b re-check, R1). Resolved in Q2c (`ccd8dd0c`,
  tests `f6691d9c`; merged into train 13 as `90cf2321`): the media query is gone, and each group measures its one-row
  width with a hidden probe against its container (`src/ui/primitives/SegmentedControl.tsx:80-112`, `:116-135`), so it
  shows one row when it fits and otherwise one full-width column (`data-stacked`, `:170`; `.segmentedStacked`,
  `src/ui/primitives/Forms.module.css:56-70`; `docs/notes/Q2.md:664-668`). Q2d (`ab248a08`, in the same merge) clips the
  probe so it never widens a sheet's scroll area sideways (`src/ui/primitives/SegmentedControl.tsx:175-184`;
  `.segMeasureClip`, `src/ui/primitives/Forms.module.css:76-82`) and lets a long word break inside a stacked segment
  (`:72-74`; `docs/notes/Q2.md:726-727`; `e2e/q2-a11y-audit.spec.ts:1563-1744`). `e2e/q2-a11y-audit.spec.ts:1019-1160`
  checks all 9 groups at 100, 150 and 200 % text in light and dark: one row or one column, never a split, one selected
  pill, and every segment at least 44 pt tall, without label overflow and inside the 20 pt edge bands; the arrow keys
  move the selection in a stacked group. The Q2 note is corrected too: B6 now says Q2c superseded it
  (`docs/notes/Q2.md:598`, `:643`), and the V1 baseline notice names Settings → Pencil & touch at 100 % (`:645-647`).
- (Q2b review, tests, Q2c) The Settings stop floor in `e2e/q2-a11y-audit.spec.ts:627` used a redundant branch
  (`widthClass === 'compact' ? 6 : widthClass === 'medium' ? 10 : 10`) that suggested a medium value of its own (Q2b
  re-check, R3). Resolved in Q2c (tests `f6691d9c`; merged into train 13 as `90cf2321`): the line now reads
  `widthClass === 'compact' ? 6 : 10` (`docs/notes/Q2.md:671`).
- (tests, HF4d review, HF4e) The three HF4d test gaps (minors 2, 3 and 14, `docs/notes/HF4d-review.md:39-48`, `:50-62`,
  `:253-274`) are closed. A shieldEngine test taps 104.2 pt on an armed Move here outside the pen window and expects a
  size palm, no `selection.moveTo` and unchanged bounds, so the router's relaxed-claim guard
  (`src/engine/input/router.ts:681-687`) is pinned and mutant T1 is caught
  (`src/engine/palm/shieldEngine.test.ts:1769-1798`). HF4b's keep-a-finger tests open the pen window first
  (`src/engine/palm/shield.test.ts:268`, `:311`, `:367`; `src/engine/palm/shieldEngine.test.ts:597`, `:659`), so they
  catch B1 and B2 again. Case 9 of the real-size E2E sends its 104.2 pt move about 105 ms after down
  (`waitBeforeMs: 30`, `e2e/gestures-touch.spec.ts:833-847`). Nits 7, 12 and 13 are fixed too: the Draw-mode test uses
  95 pt (`src/engine/palm/shieldEngine.test.ts:1567`), and the Test Pad checks a 100 pt contact inside the pen window
  (`src/app/keyboard/testPad.test.ts:290-303`) and runs its live 112 pt check after the Draw-mode drag (`:389-395`).
  HF4e's fail-first runs on train 13 with HF4c catch T1, M3, M1, B1, B2 and dE; the review's other mutants were not
  re-run (`docs/notes/HF4e.md:59-76`) (`ed51d286`; HF4e, train 13).
- (B4, HF7) In the Home Screen app, tapping the "Add new page" card at the end of a note did nothing (no flash, no
  page), while it worked in Kavin's Safari tab (reported 2026-12-10 on release 2, `4323cc3`). The router prevents every
  `touchstart` in the viewport outside a focused text box (`src/engine/input/router.ts:1278-1293`), so a finger tap on
  the card's two buttons, which sit in `.column-footer` inside the viewport, got no click. Both buttons now carry
  `data-nen-canvas-control` (`src/features/templates/ui/AddPageEndCard.tsx:48-65`), and the engine presses such a
  control itself (`src/engine/input/canvasControls.ts`): a finger tap shorter than the long-press time (450 ms) in any
  One-finger drag mode (`src/engine/gestures/recognizer.ts:371-378`) and a Pencil tap
  (`src/engine/input/router.ts:783-801`) click it once, and a platform click that follows a touch or Pencil contact on
  it within 700 ms is dropped (`:1341-1349`), so each press adds one page. Drags and pinches from the card and palm
  rejection are unchanged; `e2e/hf7-add-page-card.spec.ts` checks these cases (9 tests; 7 fail on the pre-HF7 base
  `e66ba015`). Why the Safari tab worked is still unexplained (unverified; `docs/notes/HF7.md:51-55`). Kavin's retest on
  his iPad (Home Screen app and Safari tab) is pending (`:247-263`) (`f6046daf`, `c8624e23`; HF7, release 3).
- (B3, D4c, V1) The lasso showed no "tiny active dot" when a selection filter was off, and D4c or V1 had to decide
  whether the icon swap was enough (lasso E2E review nit 4). V1 kept the swap as the cue: the toolbar shows
  `lasso-select` while a filter is off (`src/engine/selection/extension.ts:97`; `icon = 'lasso-select'` in
  `src/app/editor/toolbarItems.ts`), and the spec asks only for that swap (`docs/design/screens/03-tool-options.md:50`;
  `docs/notes/V1.md:297`) (`8ad568e`; V1, train 13).
- (B6, V1) The crop Shrink and Expand steppers used `zoom-out`/`zoom-in`. They now use Lucide `minus` and `plus`
  (`src/features/images/ui/CropOverlay.tsx:489`, `:497`); `minus` is in the shared catalogue
  (`src/ui/icons/editorIcons.ts:107`) with a row in `docs/design/iconography.md:109`, and
  `src/features/images/ui/CropOverlay.test.tsx:142` pins the icons (follow-up 4; `0662eb4`, `f070be6`; V1, train 13).
- (B3x, G1, V1) The pen-type segments in the Pen options looked alike (B3x review nit 25). After Kavin approved the
  real-size sheet (`5bf7cc2`), Fineliner uses the `pen-tool` glyph (`icon: 'pen-tool'` in
  `src/app/editor/tools/ui/ToolOptionsPopover.tsx` and `src/engine/tools/index.ts`;
  `src/app/editor/tools/presets.ts:38`), pinned by `src/engine/tools/tools.test.ts:777` (`docs/notes/V1.md:302`)
  (`1490444`; V1, train 13).
- (B13, B4, V1) At 320 to about 466 pt the closed Welcome overlay covered B4's page indicator on the Welcome notebook
  (re-check m1). Below 600 px it now sits at the top (`src/app/onboarding/WelcomeOverlay.module.css:136-149`, the
  left-hand `.containerLeft` at `:145-149`), and [ONB-1] checks that the closed overlay misses the page indicator at
  1180×820, 820×1180, 375×820 and 320×820 (`e2e/b13/onboarding.spec.ts:124-163`), with a left-hand case at `:252-281`
  (m7) (`b720ad4`; V1, train 13).
- (B13, V1) At 320×820 the toolbar capsule covered the Welcome masthead title (m8), and the open overlay panel
  overlapped the toolbar until a canvas tap collapsed it (n4). Below 600 px the canvas now starts lower while the
  Welcome overlay shows (`src/app/editor/EditorScreen.module.css:26-37`, through `data-welcome-overlay` from
  `src/app/onboarding/WelcomeOverlay.tsx:157-163`), the open panel is capped
  (`src/app/onboarding/WelcomeOverlay.module.css:169-171`), and `e2e/b13/onboarding.spec.ts:204-246` checks both
  (`1295b57`, `8ad568e`, `b720ad4`; V1, train 13).
- (D4c, Q2, V1) A tap on the custom colour square picked colours the square did not show (#2C0100 from the near-black
  bottom row at hue 30, and #FFD0C7 at the top right, where the square showed a saturated colour). A tap now samples the
  same gradients the square draws (`src/app/editor/tools/ui/ColorPicker.tsx:102-128`, drawn at `:444`, handler
  `:256-266`), pinned at four points (`src/app/editor/tools/toolsUi.test.tsx:468`) (D4c review, issue 10; `bab9f78`,
  `169f1eb`, `77533de`; V1, train 13).
- (B3, HF2, HF3) The draw-and-hold shape snap could replace handwriting unnoticed: it fired after a 450 ms pause on any
  stroke with a box diagonal of 6 pt or more, and HF2's model turned most single letters into shapes. It now snaps only
  shapes bigger than handwriting: a line of at least 64 px, a polyline of up to 3 segments of at least 64 px each, a
  closed shape of at least 60×34 px, and for the highlighter a chord ratio of at least 0.9 with a deviation of at most
  4 px or 6 % (`src/engine/tools/holdGate.ts:17-57`, checked at `src/engine/tools/drawHold.ts:534-541`). Where there is
  no haptic, a ring pulses at the pen tip (`src/engine/overlay/tipPulse.ts:15-23`: 280 ms, 16 to 52 px, a fixed 36 px
  under reduced motion; `src/engine/core/engine.ts:587-591`). In HF3's corpus none of 3,792 held handwriting runs snaps
  (3,572 did before; `docs/notes/HF3.md:18-19`), the b3x snap race is closed (`e2e/b3x-ink-extras.spec.ts:344-347`,
  `:397-399`), and `e2e/hf3-hold-snap.spec.ts:480-559` tests the gate. Kavin's release 2 retest on his iPad (2026-12-10)
  found the snap OK (`f0353741`; HF3, release 1).
- (Engine, H1, HF4a) Kavin (2026-12-09, iPad Air 5, iPadOS 26.6.1, Pencil 2, Safari tab) saw dotted Apple Pencil
  strokes: thin paper-coloured cuts where tremor turned by less than 90° per sample and the outline's two edges crossed.
  HF4a corrected the v1 outline in place (Changes 9–13; `src/ink/freehand/outline.ts:53-70`, `:237-241`;
  `docs/notes/HF4a.md:49-60`; `docs/adr/0002-app-architecture-and-ink-engine.md:232-237`), so old strokes redraw without
  cuts, except in cached thumbnails (see the (HF4a) thumbnails entry). Kavin's retest of release 2 (`4323cc3`) on
  2026-12-10 found the cuts gone; what is left is in the (HF4a, H1) entry (`797c124`, `92dca9b`; HF4a, release 2).
- (B3s, B10, C2) Share as image and Convert to Text in the selection More menu waited for B7 and B10 to register their
  actions. Convert to Text works since B10 (`src/features/recognition/extension.ts:31-36`), and since C2 registered
  `selection.shareImage` (`src/features/pdf/extension.ts:364-369`), Share as image shares the selection as one PNG, SVG
  or PDF (`0a33fe78`; C2, train 13).
- (U1, Q2, H1) `OverlayHost` returns focus to `document.activeElement` as it was when the overlay opened, but iPadOS
  Safari does not focus a tapped `<button>`, so focus could land on `<body>` after an outside tap or Escape. An explicit
  `returnFocusTo` now comes first, `<body>` and elements inside the overlay are skipped, and the fallback is the last
  control outside any dialog or menu that got a `pointerdown` or `focusin` within 1 s
  (`src/ui/overlays/OverlayHost.tsx:45-100`; `f0e6d6d`, `893cdd8`, unit `overlays.a11y.test.tsx`; Q2, train 12). H1
  still checks it on a real iPad (`docs/IPAD_CHECKLIST.md` S2-4, S8-1).
- (U1, Q2) The anchored `Popover` did not trap focus while keyboard-navigating. It now traps focus (`trapFocus: true`,
  `src/ui/overlays/Popover.tsx:169`) and keeps `aria-modal="false"` (`:214`), as `components.md:107` says; Escape still
  returns focus to the trigger (`f0e6d6d`, unit `overlays.a11y.test.tsx`, E2E `e2e/q2-a11y-audit.spec.ts`; Q2,
  train 12).
- (B3, D4c, Q2) Toolbar tool buttons did not set `aria-expanded` while `ToolOptionsPopover` was open. `toolbarItems`
  (`src/app/editor/toolbarItems.ts:137`) now takes `openToolPopoverId` and sets `expanded` on the tool whose popover is
  open (`:150-152`, `:201`), as `components.md:68` asks (`79de1ec`, unit `src/app/editor/toolbarItems.a11y.test.ts`; Q2,
  train 12).
- (B14p, U1, Q2) The More menu's toggle rows (Presentation, Focus) were plain `menuitem`s. `ContextMenu` now renders an
  item with `checked` as `menuitemcheckbox` with `aria-checked` (`src/ui/overlays/ContextMenu.tsx:171-172`), and
  `MoreMenu` marks Present, Focus mode and Record audio (`TOGGLE_MORE_IDS`, `src/ui/toolbar/MoreMenu.tsx:58`, `:96`) and
  wires `aria-keyshortcuts` (`f0e6d6d`, `cc96f14`, unit `MoreMenu.a11y.test.tsx`; Q2, train 12).
- (B4, Q2) Page Navigator: drag auto-scroll keeps running after a drag that ends outside the list once the source card
  has been virtualised away, so the list keeps pulling to one edge until the navigator closes; `draggedPageId` is never
  cleared on `dragend` (`PageNavigator.tsx:570-649`, `:1044-1059`, `:1127-1181`; B4 re-check 2 C1, probe F). Resolved in
  Q2 round A/B (`0bdb3dd`, `35c23ab`): keep the dragged card mounted (pinned out of grid flow, `inert` and
  `tabIndex=-1`) while dragging so its own `dragend` always fires; stop the RAF loop on `dragleave` out of the body,
  `dragend`, and `drop` without a 150 ms stall timer (so holding the pointer still at an edge keeps auto-scrolling);
  clear `draggedPageId` in the card's `onDragEnd`, after drop handlers read it, and via `setTimeout(0)` in document
  capture `dragend`/`drop` listeners; prefer `dataTransfer` id, cancel foreign `dragover`/`drop` on cards without
  reordering or auto-scrolling, and accept page reorders only for page-drag types (`application/x-nen-page-id` or
  `text/plain`). Covered by `e2e/b4-pages.spec.ts` (R1, R12), `e2e/q2-navigator.spec.ts` ((b), (c)), and
  `src/features/templates/ui/PageNavigator.a11y.test.tsx`.
- (B4, Q2) Page Navigator: after the drawer/grid swap, focus went to the first visible card or out of the list rather
  than the card that had focus (`PageNavigator.tsx:425-453`, `:473-505`, `:1071-1087`; re-check 2 C4). Resolved in Q2
  Stage 1 + round A/B (`3776c1f`, `0bdb3dd`, `35c23ab`): track the focused card in `onFocus` and the layout tracking
  effect, clear both `focusedPageIdRef` and `lastViewRef.current.focusedPageId` when focus leaves the list (including
  when a focused card virtualises away), and restore focus to that card across `modeKey` swaps. Covered by
  `e2e/b4-pages.spec.ts` (R1) and `e2e/q2-navigator.spec.ts` ((a)).
- (B4, Q2; WCAG 2.5.3) The page indicator pill failed axe's `label-content-name-mismatch` whenever its zoom suffix
  showed: the visible text was "1 of 2 · 250%", the accessible name "1 of 2, page navigator". The name now starts with
  the visible text and includes the zoom (`editor.pageIndicatorZoomA11y`,
  `'{current} of {total} · {zoom}%, page navigator'`, `src/ui/strings/en.ts:1115`, used at
  `src/features/templates/ui/PageIndicatorPill.tsx:89`) (`3776c1f`, unit `PageIndicatorPill.a11y.test.tsx`, E2E
  `e2e/q2-a11y-audit.spec.ts`; Q2, train 12). The B3x axe exclude is still in place (see the (B4, B3x, tests) entry).
- (B6, Q2) Crop mode did not exit when `edit.selectAll` (⌘A) set a selection or the active page changed, so the
  selection bar could show next to the crop bar. `CropOverlay` now subscribes to the selection and the active page and
  cancels the crop when the selection becomes non-empty or the page changes
  (`src/features/images/ui/CropOverlay.tsx:567-583`) (`3776c1f`, `3511ca3`, unit `CropOverlay.a11y.test.tsx` and
  `CropOverlay.test.tsx`; Q2, train 12).
- (U1, Q2) `SegmentedControl` gave every segment the same width with a 44 px `min-width`, so at tablet widths
  "Touch & Pencil" ran into its 12 px inline padding (B12 fix round). Segments now size by their labels
  (`.segBtn { flex: 1 1 auto }`, `src/ui/primitives/Forms.module.css:15-16`), and the Q2 audit checks that
  "Touch & Pencil" fits its padding in the ⌘/ overlay (`79de1ec`, E2E `6cb2a79`; Q2, train 12).
- (P1, Q2) On a cold sheet open, `TextField autoFocus` focused the input before `Sheet` recorded
  `document.activeElement`, so Escape landed on `<body>` instead of the menu opener (P1 review M2, probe B-P3).
  `OverlayHost` now ignores an active element inside the overlay and falls back to the last outside trigger (see the
  (U1, Q2, H1) `OverlayHost` entry) (`f0e6d6d`, unit `overlays.a11y.test.tsx`, E2E `e2e/q2-a11y-audit.spec.ts`; Q2,
  train 12).
- (D4a, Q2) Dark `border.control` on `bg.pressed` is 2.70:1 inside pressed secondary buttons and steppers
  (`src/ui/primitives/Button.module.css:32–34`, `Forms.module.css:245`). Q2 and the coordinator ruled under WCAG 1.4.11:
  the outer boundary against the surfaces around it stays ≥ 3.23:1, and contrast against the control's own transient
  pressed fill is not required, so nothing changes (Q2 note, contrast readings, finding 3; train 12).
- (D4a, Q2) The dark idle preset ring (`--glass-rt-border`) was `#32323C` on `#202025`, 1.28:1. Idle swatches under 3:1
  against the toolbar surface in the active theme now get a `--border-control` ring (`#848A93` light, 3.39:1; `#747885`
  dark, 3.68:1) and the others keep the quiet ring; the add well uses `--border-control` too
  (`src/ui/toolbar/Toolbar.module.css:516-563`, `:370`; flags `data-low-contrast-light`/`-dark` from
  `src/app/editor/toolbarItems.ts:221-224`, set at `src/ui/toolbar/ToolbarCapsule.tsx:199-200`) (`79de1ec`, `6cb2a79`,
  `ede438f`, `a918b77`, E2E `e2e/q2-a11y-audit.spec.ts`; Q2, train 12).
- (D4a, Q2) Light `text.tertiary` on `bg.selected` was 4.43:1 on the active TagChip count.
  `.tagChipBtnActive .tagChipCount` now uses `--text-secondary`, 6.30:1 light and 8.28:1 dark
  (`src/ui/primitives/Indicators.module.css:98-99`) (`3776c1f`, unit `TagChip.a11y.test.tsx`; Q2, train 12).
- (D4c, Q2) In Chromium's forced colours the selected tool could not be told from the others, because `.toolSelected`
  had no `forced-colors` rule (D4c review, issue 9). A `@media (forced-colors: active)` rule now gives it
  `forced-color-adjust: none`, a `Highlight` fill, `HighlightText` and a 2 px `Highlight` border
  (`src/ui/primitives/Button.module.css:246-251`) (`79de1ec`, unit `Button.a11y.test.tsx`, E2E `6cb2a79` and `5e42c9c`
  in `e2e/q2-a11y-audit.spec.ts`; Q2, train 12).
- (B7, B7f, Q1, B7g; PRD §5.8 `PDF-2`) The `PDF-2` size budget missed on Q1's reference corpus (`generateStrokeData`,
  seed 0x5101): B7f's export measured 674.4 and 452.08 KB per 1,000 variable- and uniform-width strokes against 520
  and 360. B7g refits each filled outline contour as a closed cubic path (`fitCentreline` closed mode, tolerance 0.2 pt,
  within 0.37 pt of the engine's outline) and writes straight runs of 3 pt or more as lines
  (`src/features/export/pdf/paths.ts`, `fit.ts`): 463.13 and 328.94 KB (11 % and 9 % headroom), the pencil 286.19 KB
  (was 445.34), the 20-page export 0.51 of the budget (was 0.72), same speed (`9cf4d0b`, `2b91f3b`, tests `36a8c52`,
  `b29705b`, `25a2034`; PRD `e5c11fe`; B7g, train 12). Q1 follow-up 2's queued bench run (train 12, load 10.6) measured
  the same 463.13, 328.94 and 286.19 KB, so the bench's size rows pass (`1c2be6c`; Q1 note, follow-up 2).
- (Engine, Q1) Dark theme: 1-device-pixel seams showed on the white page on a grid of about 218 CSS px (Chromium,
  1180 pt), and the B8 UI check saw faint lines about every 256 pt in dark WebKit shots: tile seams. HF2 renders settled
  tiles at the exact zoom with each page's tile origin snapped to a whole device pixel, so at fit width every visible
  tile maps 1:1 to device pixels; the HF2 review saw seams in its `8f1a050` crops and none after the fix, in Chromium
  and WebKit, on light and dark paper (`f939233`, unit `src/engine/core/tileAlignment.test.ts`, E2E
  `e2e/hf2-ink-sharpness.spec.ts`; HF2, train 12). Dark theme on white paper was not shot again;
  `docs/IPAD_CHECKLIST.md` S2-5 keeps the device check.
- (U1, D4) Text under an open menu showed faintly through the glass material (B9 re-checks 2 and 3). D4a made the glass
  opaque at the token layer (`--glass-bg` `#fcfcfc` / `#202025`, `--glass-backdrop: none`; `e727525`, train 10), and
  D4d's contrast and axe passes over the menus confirm it (`e2e/d4d-contrast.spec.ts`; D4d, train 12).
- (B3, B5, B9b; D4a–D4d) Merged CSS used 19 custom property names that no token defines (a transparent format bar, a
  radial halo without blur, border and bloom, a square `.filterPill`, a borderless `.dateInput`). D4b and D4c fixed
  their files, and D4d emptied `KNOWN_UNDEFINED` (`src/design/cssVars.test.ts:27`, asserted empty at `:108`); the test
  also scans `index.html` and TS/TSX string literals, the latter from the TypeScript AST (`6589858`, `4e2a5eb`; D4d,
  train 12).
- (D4b) `src/app/pwa/installHint.module.css:18` put `var(--glass-inner-highlight)` in a shadow list that the
  reduced-transparency and high-contrast hooks voided. D4b dropped it (`box-shadow: var(--shadow-lg)`; `e1fb89f`,
  train 12).
- (B8, D4) While shown, every B8 banner in `editor.banner` (the S13/M6 resume SafetyBanner among them) covered the
  bottom-start page pill, so the page count disappeared while it showed (B8 UI check, n8; B8 fix round 3). D4d lifts
  `.banners` to `inset-block-end: calc(var(--size-bottom-safe-min) + var(--size-touch-min) + var(--space-2))`
  (`src/app/editor/EditorScreen.module.css:34`; 76 pt, 8 pt above the pill; `040ac90`), guarded at 320×800, 820×1180 and
  1180×820 in light and dark by `e2e/d4d-geometry.spec.ts:1148–1257` (D4d fix round A, train 12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:221–263` checked only the computed `font-family`. D4d asserts the Inter FontFace
  `status === 'loaded'` after `document.fonts.ready` (`e2e/d4d-contrast.spec.ts:541`, `:558–561`; `7c48412`, train 12).
- (D4a, D4d) `e2e/d4a-tokens.spec.ts:265–329` read only the first wordmark lockup. D4d checks the radii and colours of
  all three variants in light and dark (`e2e/d4d-contrast.spec.ts:573–674`; `7c48412`, train 12).
- (D4a, D4c or Q2) Dark `text.tertiary` on `bg.pressed` was 4.13:1 on `.menuShortcut` in a pressed menu item. D4b gives
  the pressed shortcut `--text-secondary`, as `.menuItemActive` has (`src/ui/overlays/Overlays.module.css:330–333`;
  `e1fb89f`, train 12).
- (D4a, D4d) `e2e/d4-shots.spec.ts:105–107` seeded cards that tied on "Last edited", so the card order changed between
  runs and shot sets. D4d seeds distinct timestamps (`e2e/d4-shots.spec.ts:211`; `7c48412`, train 12).
- (B3e, D4c, tests) No committed test checked the Elements rename field's focus ring at 320 pt. D4d's `[INK-10]` case
  renames the first and the last card at 320×800 and checks that the field's box, grown by its 3 px ring, stays inside
  the Sheet scroller (`e2e/d4d-geometry.spec.ts:1259–1321`, `:1307–1308`; D4d, train 12).
- (T9a, D4b) In portrait the status host (fixed at 84 px, centred) covered the library header's sync chip, Open sidebar
  and Library options while a banner showed, and the `anotherTab` banner has no dismiss. D4b docks banners at the bottom
  of the Library and reserves their band (`src/app/status/StatusHost.module.css:21–25`, `:40–59`; `e1fb89f`, `df819c3`);
  D4d sizes the band to the measured banner, and its band case walks Tab with a banner shown and checks that every
  focused control stays clear of it (`a1daf92`, `e2e/d4d-geometry.spec.ts:590`; D4b and D4d, train 12).
- (Q1) Q1 follow-up 1's re-runs were not queued runs, so `docs/perf/bench-baseline.json` kept the old P-COMMIT and node
  P-PDF figures, labelled "before Q3" and "before B7f", and the browser row P-PDF first page kept "before B7f". Q1
  follow-up 2's queued run wrote the follow-up 1 rows with their labels ("after Q3" on P-COMMIT, "B7g format" on the
  P-PDF export and size rows), and P-PDF first page now has no label (`LABEL`, `e2e/perf/app.ts:41-43`; `51b8773`,
  `1c2be6c`; Q1, train 12).
- (D4c, D4d) The toolbar gallery fixture (`#/__gallery/toolbar`, e2e builds only) gave its tools bare ids, and
  `ToolbarCapsule` gave the solid active tile only to ids that start with `tool.select:`, so the fixture's pressed Pen
  showed the tint. D4d keys the tile on the tool slots (`TOOL_TILE_SLOTS`, `src/ui/toolbar/ToolbarCapsule.tsx:39-46`,
  `:230`), and a unit case checks that pressed tool slots get the solid tile and pressed non-tool slots do not
  (`src/ui/toolbar/toolbar.test.tsx:1088`; `9f461fd`; D4d, train 12).
- (U1, Q2) `StatusHost` mounted `ToastPill` outside any landmark, so axe reported `region` on the toast and `checkTip`
  in `e2e/gestures-touch.spec.ts` turned `region` off with a TODO(Q2) (B12 open issue 1). `StatusHost` (toasts and the
  safety banner), `PdfHostUi` and `ExportHostUi` now share one `<section aria-label="Notifications">` landmark
  (`NotificationsRegion` / `NotificationsPortal`, `src/ui/overlays/NotificationsRegion.tsx`), mounted only while a
  notification shows, and `checkTip` runs the `region` rule again (`c621504`, unit `c92e080`, E2E `57f7d4d`; T10a, train
  11).
- (B7, U1) The interrupted-import notice sat outside a landmark, like every toast. It is a `StatusHost` toast, so it now
  shows inside the shared "Notifications" landmark (`c621504`; T10a, train 11).
- (B3e) The tap that closed the Elements card menu also did what it landed on: a tap on another card stamped that
  element and closed the popover or Sheet, and Close, the colour switch and Save selection acted the same way (T10b
  review, issue 1). An outside `pointerdown` inside the dialog that closes the menu now arms a one-shot capture-phase
  listener that swallows the next `click` (and cancels a paired `mousedown`); it clears on that click, `pointercancel`,
  the next `pointerdown`, a key press, unmount, or 1 s after the arming pointer's `pointerup`
  (`CLICK_SUPPRESS_AFTER_UP_MS`). The E2E taps another card at 320, 506 and 1024 pt and checks that nothing is stamped,
  the dialog stays open and focus returns to the menu's "…" button (`acdb282`, `24ac66b`, `31564d0`, unit `79d9558` and
  `311be29`, E2E `4fdb07e` and `19e4a3f`; T11a, train 11).
- (B3e, tests) The RC4-1 E2E passed on WebKit without the `scrollIntoView` call it guards (T10b review, issue 2). It now
  seeds three elements, opens Elements at 320x800, renames the first and the last card, and checks the field against the
  scroller and the dialog with `elementFromPoint`; it fails on `webkit-landscape` without `scrollIntoView` (E2E
  `4fdb07e`; T11a, train 11).
- (B3e, tests) T10b test gaps (T10b review, issues 4 and 6): T11a drops the redundant `trigger.focus()`, a unit test
  asserts the outside `pointerdown`'s `defaultPrevented`, the outside tap runs at 320, 506 and 1024 pt, a save toast is
  shown before Rename… and must be gone within 2 s, the E2E is split into four tests, and the Escape owner's release on
  unmount is covered (`acdb282`, E2E `4fdb07e` and `b1fa048`; T11a, train 11).
- (U1) `Popover`'s measured-width path duplicated the `width` prop that Elements passes, was untested, and read
  `getBoundingClientRect()` on every render of an open non-compact popover (T10b review, issue 5). T11a drops the
  measurement and keeps the `width` prop (Elements passes `width={340}`), with a 507 pt unit test (`055df41`; T11a,
  train 11).
- (B13, U1) The shortcuts tip fired on the first hardware keypress even when that key was ⌘/, so "Tip: Press ⌘/ anytime
  for keyboard shortcuts" showed over the shortcut overlay it advertises (found by the train 9 pre-flight). Opening
  Gestures & shortcuts by any route now records the shortcuts tip as learned (`recordShortcutOverlayOpened` in
  `src/app/onboarding/tips.ts`, wired in `install.ts`), so the tip never shows over the overlay; the [GEST-4] overlay
  tests run with tips on and check that it never speaks or shows (`cb47ee8`, E2E `f8b2e52`; T11c, train 11).
- (B13, U1) A tip's announcement could replace the announcement of the action that triggered it: the first hardware
  shortcut (say ⌘Z) queued the shortcuts tip, whose toast announced through the same single polite live region, so a
  VoiceOver user might hear only the tip (found by the train 10 triage). A tip now shows only after the live region has
  been quiet for `TIP_QUIET_MS` (1.5 s) on an idle gate, and every announcement restarts the wait, so the action's own
  message is spoken first; the [GEST-4] ⌘Z test runs with tips on again (the line from `39c21b5` is gone) and checks the
  order and the gap. Not yet heard with VoiceOver on an iPad (`cb47ee8`, unit `dbba1cc` and `057deb8`, E2E `f8b2e52` and
  `47c26f0`; T11c, train 11).
- (U1, D4c) A hovered selected `SegmentedControl` segment showed primary text, not accent, because
  `.segBtn:hover:not(:disabled)` outranked `.segBtnActive`. D4c scopes the hover rule to
  `.segBtn:not(.segBtnActive):hover:not(:disabled)` (`src/ui/primitives/Forms.module.css:39`), with an @desktop E2E
  guard on `chromium-desktop` (`5ffab00`, E2E `84badf8`; D4c, train 11).
- (B3, D4c) `.hexInput` used `--border-subtle` as the field boundary, below 3:1 (WCAG 1.4.11). D4c moves it to
  `--border-control` (3.39:1 light, 3.68:1 dark), with an E2E guard (`a523b57`, E2E `84badf8`; D4c, train 11).
- (B3, D4c) The custom colour square in the pen colour picker showed no gradient: its inline background
  (`src/app/editor/tools/ui/ColorPicker.tsx:321`) read `var(--surface-canvas)`, which no token defines, and the same
  name left the stroke preview without its background. D4c builds the gradient from the hue and gives the preview
  `--bg-surface`, with an E2E guard (`a523b57`, E2E `84badf8`; D4c, train 11). What a tap picks still differs from what
  the square shows (see the (D4c, Q2) colour-square entry).
- (B3e, D4c) At 320 pt the Elements rename field ended flush with the scroller, so the bottom of its focus ring was cut
  off (T10b review, issue 3). D4c adds `scroll-margin-block: 4px` to `.renameInput`
  (`src/app/editor/elements/ElementsPopover.module.css:194`); on the tree merged with T11a, a probe at 320x800 found the
  field and its 3 px ring inside the scroller for the first and the last card in Chromium and WebKit (`aabac68`; D4c,
  train 11).
- (B7f, tests) The `[PDF-2]` E2E size check (`e2e/b7-pdf.spec.ts:1134-1140`) leaves kilobytes of headroom over its seven
  strokes (budget 10,294 B against 4,977 B counted), so no test caught a writer that wrote every filled outline twice
  (the review's mutant M9a) or the pre-B7f writer (B7f review, issue 1). Fixed by per-pen guards in
  `src/features/export/pdf/budget.test.ts`: 100 seeded strokes per pen go through `buildPdf`, and each pen's bytes and
  decoded content bytes per stroke must stay within 110 % of the measured values and, except for the pencil (B7 R9),
  within `PDF-2`; the test fails on M9a and on the pre-B7f writer for every pen they change. The E2E check is unchanged
  (`719d649`; B7f, train 11).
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
