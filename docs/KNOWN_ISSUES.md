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
- (B2) A page doc of a purged notebook whose `nb:` doc never reached this device stays stored: hidden, not lost,
  because the purge sweep skips tombstones with no stored `nb:` doc (B2-fix ruling 3). Q3 decides if Repair clears it.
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
- (B2w) Device settings remove the row when the user selects the current default. That choice follows any later default change (V1).
- (B2w) Explicit exports and exports from the current route can include trashed notebooks. The last-opened fallback skips them (V1).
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
- (B8) With finger drawing on, a finger tap draws, so it cannot seek to a recorded stroke; seeking there uses the
  player's scrubber (A6). Tap-to-seek on ink needs finger drawing off.
- (B8) A recording keeps the format the recording browser chose (ADR-0005 §8), so WebM/Opus recorded in Chromium
  may not play on another device, such as iPadOS Safari (unverified). H1 checks WebM recorded on Chromium played on
  iPadOS, and MP4 played on Chromium (A2).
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
- (B1b-fix, B11) Sync must await `docStore.recovered()` (and treat `false` as "not yet") before it uploads or
  purges, as `createAppServices` does for purge and blob GC. The B11 fix round adds it before B11 merges.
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
- (B14p, B12) Four B14p E2E cases are `test.fixme` until B12 merges: `K`, ⌘., Escape and the 4-finger tap.
  Whichever of B12 and B14p merges second lifts them (B14p ruling 3) and may switch to B12's `keymapMod`.
- (B14p, H1) Unverified without an iPad: Pencil hover for the laser, `navigator.wakeLock` keeping the screen awake,
  VoiceOver in presentation, and the trail's look and frame time at 120 Hz.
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

## Platform constraints to track (from early research; verify in Phase 1)
- No Mac/Xcode on the dev machine: native iOS builds can only be produced on cloud macOS CI (needs user OK).
- Web apps cannot block iPadOS system gestures (screen edges, 4/5-finger multitasking, Pencil corner swipes).
- Apple Pencil double-tap / squeeze are not exposed to web content (native shell needed).

## Resolved
- (B3, B3s) The lasso-options E2E from B3's toolbar: `e2e/b3s-lasso-options.spec.ts` (`02bb8bb`, confirmed by
  gemini-4-carbon), merged by merge trains 2 and 3 (`a626251`).
- (B3) The disabled stub Pen before the engine mounts: fixed by B3-fix3 (`1bb9298`); B3-fix4 (`ff7a144`) tightened the
  cap tests and named the defaults; both merged by merge trains 2 and 3 (`a626251`).
- (B5) `e2e/support/text.ts` picked *Text box* in the More menu by keyboard because the canvas took the tap before B3
  ruling 14; B3 restored the pointer tap (`7a4d00e`, merged by merge train 1 `1b34f28`).
