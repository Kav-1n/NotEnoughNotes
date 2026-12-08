VERDICT: PASS (re-check)

# B13 review: Settings, onboarding, Welcome notebook and themes

Reviewer: Antigravity (Claude Opus 5.5). Builder: gemini-4-neon. Date: 2026-12-08, 13:31 to about 14:15 UTC.
Worktree `b13-review`, branch `Kav-1n/b13-review` at `af5853e`, port 5924.
Scope: `git diff 89a46ad b4fe41c`, `git show af5853e`, and the remerge diffs of `49905d8 46c858f 785c30d 7afa115`.

**Summary.** The data-safety core is sound. The seed can only be applied on a clean first run, it carries the
seed origin with `local: false, userEdit: false` (B2w hard-codes both), and the R7 paths never re-create
`WELCOME_NOTEBOOK_ID`. Production never ships the E2E opt-out. The theme hint script works, and so do the base path
and the precache. Settings renders at every width I tried, and every E2E test passes on chromium-landscape and on
webkit-portrait.

The student's first ten minutes are another matter:
- 17 undefined design tokens flatten the type hierarchy and make the dark progress pill unreadable.
- The overlay sits on top of the Welcome page it explains.
- The exercise zones draw as lopsided solid curves.
- Exercise 5 ticks itself off when the iPad rotates.
- The "Snap circle" parity button does nothing and still checks the exercise off.
- Three of the six ONB-2 tips can never fire.

Reopen Welcome is not single-flight, and a double tap leaves an untracked extra notebook. Several tests named after
safety properties are vacuous or missing; the clearest case is that the R6 no-flash E2E still passes with the hint
script blanked. None of this is hard to fix, but it needs a fix round.

Severity counts: **0 blocker, 8 major, 12 minor, 6 nit.**

## Probe table

| # | Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|---|
| 1 | Unit and component tests pass | `npx vitest run --maxWorkers=2` on `src/app/settings src/app/onboarding src/app/theme scripts/gen-licenses.test.ts src/app/services/device/device.test.ts` | all pass | 34/34 tests in 9 files pass. 28 of them are B13's own tests, in 8 files; the note claims "46/46" (nit 26) | OK |
| 2 | E2E on chromium-landscape | `E2E_PORT=5924 E2E_WORKERS=2 npx playwright test e2e/b13/<spec> --project chromium-landscape` | pass | `settings.spec.ts` 6/6 (51 s), `onboarding.spec.ts` 2/2 | OK |
| 3 | E2E on webkit-portrait | same, `--project webkit-portrait`, `nice -n 10` | pass | `settings.spec.ts` 6/6 (1.3 min), `onboarding.spec.ts` 2/2 (27.6 s) | OK |
| 4 | R6: hint paints dark before JS | probe spec: stored Dark, OS light, reload, read `data-theme` and the `<html>` background in the first `requestAnimationFrame` | dark on the first frame | `data-theme="dark"`, `rgb(25, 24, 32)` (#191820) | OK |
| 5 | R6: the no-flash E2E catches a missing hint | same probe with `theme-hint.js` blanked through `context.route` (route hit once) | the shipped assertion fails | first frame `data-theme=null` with `rgb(248, 247, 252)` (#F8F7FC, a light flash), yet `seenThemes` has no `'light'`, so the shipped assertion passes | **DEFECT** (major 8) |
| 6 | The E2E opt-out never ships | `npm run build`, then `grep -rl __nenSkipFirstRun dist/` | absent | absent (exit 1). `isE2eFirstRunSkipped` compiles to `function r(){return!1}` in `firstRun-*.js`. `check:dist` passes and fails on any `__nen` identifier (`scripts/check-dist.ts:84`). The fixture option name `firstRun` is not in `dist/` (the only matches are B2w's `firstRun:` boot field and the chunk name) | OK |
| 7 | Base path and precache | `NEN_BASE=/nen-probe/ npx vite build --outDir dist-base-probe` | `/nen-probe/theme-hint.js` before the splash `<style>`, precached | `<script src="/nen-probe/theme-hint.js">` on line 22, splash style on line 23; `theme-hint.js` listed in both `sw.js` files | OK |
| 8 | About icon under a base path | grep the built JS in `dist-base-probe/assets` | prefixed | `src:"/icons/icon-192.png"`, not prefixed | **DEFECT** (minor 13) |
| 9 | Licences (R8) | manifest static closure; size; mutations of `licenses.json`: bump `@cantoo/pdf-lib` to 2.11.2, then drop `@fontsource-variable/newsreader` | lazy, under 200 KB, the freshness test fails with "run npm run gen:licenses" | not in the initial closure; 108.8 KB, chunk 17.0 KB gzip; both mutations fail `licenses.test.ts` with that message; `scripts/ci.ts` and `scripts/check-deps.ts` unchanged | OK |
| 10 | Bundle | `node scripts/bundle-report.ts --base 89a46ad` (head = this worktree, `af5853e`; its only source change on top of `b4fe41c` is 4 lines in the lazy `Sync.tsx` chunk, so the initial JS is the same) | at most +1.0 KB initial JS | 197.8 → 198.8 KB (+1.01 KB real; 1.2 KB left under 200 KB). B13's own initial modules add about +1.2 KB (estimated), partly offset by dependency changes | **DEFECT** (minor 19) |
| 11 | Ex5 needs a pinch in the zone | probe E2E: open Welcome at 1180×820, rotate to 820×1180, no pinch | 0 of 5 | "1 of 5 done" | **DEFECT** (major 4) |
| 12 | Ex4 parity does the same thing | tap "Snap circle" | Shapes tool selected, exercise done | the pressed tool stays `["Pen"]`, yet the pill moves to "1 of 5" | **DEFECT** (major 5) |
| 13 | Ex3 parity does the same thing | tap "Erase typo" | typo erased (or keyboard hints, §11.3) | only selects the eraser (`["Eraser"]`); the typo stays | **DEFECT** (major 5) |
| 14 | Overlay contrast in dark | dark theme, hover the progress pill | readable | background `rgba(0,0,0,0)`, text `rgb(245,243,250)` over white paper (`welcome-dark-pill-hover.png`) | **DEFECT** (major 1) |
| 15 | Overlay clear of content, iPad portrait | screenshot at 820×1180 | no overlap with the seed text or zones | the pill covers "Kav1n" in the masthead (`welcome-820-portrait.png`) | **DEFECT** (major 2) |
| 16 | Overlay at 320 pt | measure pill and Skip | fits, 44 pt targets | pill at x=20, 174×44; Skip wraps to its own 44 pt row; the closed overlay sits on the ex1 zone (`welcome-320.png`, `welcome-320-open.png`) | OK for fit, see major 2 |
| 17 | Overlay reachable by keyboard | Tab from load | reachable | pill after 10 Tabs, then Skip | OK |
| 18 | Settings widths | `#/settings/general` at 320, 507 and 744 | stack below 744, sheet at 744 and up | compact list at 320 and 507, split sheet at 744; no horizontal scroll | OK |
| 19 | Settings keyboard at 1180×820 | probe: 16 Tabs, then Escape | list, then pane; the Library behind not reachable; Escape closes | list → Done → pane → skip link → list; the Library is not reachable; Escape leaves `#/settings/general` open | **DEFECT** (minor 15) |
| 20 | Reopen is single-flight | Vitest probe: purge Welcome, then call `reopenWelcome` twice at once | one copy, tracked | 2 notebooks (`l0CSRoUUlNdU7OoC`, `IafkUBH7XAEU7pr9`); `welcomeCopies` = `["IafkUBH7XAEU7pr9"]` only | **DEFECT** (major 7) |
| 21 | The path-4 copy syncs | same probe, read the copy's ops | `local: true, userEdit: true`, origin local | all copy ops `local: true, userEdit: true` | OK, but untested (M3) |
| 22 | Mutation probes | `scratch/mutate.py`, one at a time, each restored with `git restore` | each safety mutation fails a test | 6 killed, 7 survived (M7 and M8 only in Vitest; the CI dist guard catches them), and M10 shows a test that encodes a bug (table below) | **DEFECT** (major 8) |
| 23 | Merge with T1 (train 3) | `git merge-tree --write-tree --name-only Kav1n/train-3 HEAD` | no bad conflicts | exit 0, no conflicts; the merged `e2e/support/test.ts` keeps the B13 regions | OK |
| 24 | Dependency merges kept both sides | `git show --remerge-diff 49905d8 46c858f 785c30d 7afa115` | both sides kept | `46c858f`: one conflict in the `compose.ts` imports, both B13's `hydrateTheme` and B4's `./library/coverThumbnail` kept; the other three are empty | OK |
| 25 | Design tokens exist | scan every `var(--x)` in `src/app/settings/**/*.css` and `src/app/onboarding/**/*.css` against every definition in `src` | 0 undefined | 17 names, 56 uses | **DEFECT** (major 1) |
| 26 | Strings | duplicate-key scan of both lazy catalogues against `en.ts` and `editor.ts`; count of `// src:` notes | no duplicates, a note per key | no duplicates; 35/35 and 11/11 keys have a `// src:` note | OK |
| 27 | Settings in WebKit, portrait and landscape, light and dark | probe on webkit-portrait: `#/settings/general` at 320×800, 507×1180, 744×1133, 820×1180, 1024×1366 and 1366×1024, OS light and dark; `scrollWidth`, which layout shows, any control outside the viewport | no horizontal scroll, nothing clipped, stack below 744, sheet from 744 | all 12 runs: `scrollWidth` = `clientWidth`, no control outside the viewport, stack at 320 and 507, sheet from 744 (`wk-settings-*.png`) | OK |
| 28 | Welcome overlay in WebKit portrait | same probe, `firstRun: true`, 820×1180, open the panel, then OS dark | clear of the zones, readable | the open panel is 360×786 pt at (440, 112) and hides the right half of the ex1 and ex2 zones; in dark the tapped pill keeps its hover style, transparent with near-white text over white paper (`wk-welcome-light-open-820x1180.png`, `wk-welcome-dark-open-820x1180.png`) | **DEFECT** (majors 1, 2) |

### Mutation results

| ID | Mutation | Result | Test that kills it |
|---|---|---|---|
| M1 | Path 4 reuses `WELCOME_NOTEBOOK_ID` | killed | `welcomeSeed.test.ts` "R7 reopenWelcome covers all 4 paths…" |
| M2 | Skip the trashed check (path 2) | killed | same test |
| M3 | Path-4 copy uses `SEED_ORIGIN` instead of local | **survived** | none: a copy that never syncs goes unnoticed |
| M4 | Auto-open ignores `firstRun` | killed | "production clean-first-run path always seeds…" |
| M5 | Auto-open ignores the start hash (deep link) | **survived** | none (the route-kind check still blocks most deep links, but the hash rule is untested) |
| M6 | Auto-open when the seed is missing or failed | killed | production-path test |
| M7 | `boot.tsx` honours `__nenSkipFirstRun` in every mode | survived in Vitest | caught in CI by `check:dist` (`__nen` is forbidden in `dist/`) |
| M8 | `firstRun.ts` reads the global in every mode | survived in Vitest | same CI guard |
| M9 | Edit the seed content | **survived** | none: there is no checksum constant (§10.3) |
| M10 | Fix ex4 to the real id `tool.select:shape` | the test **fails** | "supports WCAG 2.1.1 parity buttons…" fails: the test encodes the bug (major 5) |
| M11 | Tips ignore `tips.enabled` at show time | **survived** | none |
| M12 | Keep the hint for `system` | killed | `themePersistence.test.ts` "…system removes hint" |
| M13 | Ex5 counts zoom-in only | **survived** | none: no test separates pinch, zoom out and rotation |
| M14 | Ex1 never completes | killed | "detects all 5 exercises live…" |

Mutating "seed marked `userEdit: true` or `local: true`" is not possible from B13 code: `src/storage/boot.ts` (B2w)
writes seed ops with both flags false, and `welcomeSeed.test.ts` "ARCH §5 step 4 / D9…" asserts it.

## Findings

### Blockers

None.

### Major

**1. Seventeen undefined design tokens break the type hierarchy, the success states and dark-mode contrast.**
`Settings.module.css`, `WelcomeOverlay.module.css` and `GestureTestPad.module.css` use 17 custom properties that no
file defines (56 uses):
- `--weight-medium/semibold/bold` (`Settings.module.css:43,71,83,422`…);
- `--text-title-size/line` (`Settings.module.css:41-42,420-421`), `--text-section-size/line` (134-135),
  `--text-body-line`, `--text-caption-line`;
- `--accent-soft` (81, 87), `--accent-text` (82, 98, 199);
- `--bg-surface-hover` (`Settings.module.css:77,207,532`; `WelcomeOverlay.module.css:47`);
- `--status-success-border` (`WelcomeOverlay.module.css:86`; `GestureTestPad.module.css:70`);
- `--status-success-text` (`WelcomeOverlay.module.css:99,121,129`; `GestureTestPad.module.css:72`);
- `--status-danger-text` (`Settings.module.css:368`), `--border-default`, `--font-mono`.

The real names in `src/design/tokens.css` are `--font-weight-*`, `--text-title1-size`, `--text-body-lh`,
`--text-caption-lh`, `--accent-subtle`, `--status-success` and so on. Measured effects:
- Every weight renders at 400. The "Settings" title renders at body size (builder shots `settings-w1024`,
  `settings-toolbar`, `settings-about-licenses`).
- The active nav row has no tint.
- A done exercise row gets a `currentColor` border, and its icon is not green.
- The dark progress pill on hover is transparent with near-white text over white paper (probe 14). In WebKit the pill
  keeps that style after it is clicked open (probe 28).

Axe cannot see this because it cannot compute the hover background over the canvas. iPad sticky hover after a tap
would keep the pill unreadable in the same way **(unverified on a device)**.

Fix: map each one to the real token. Add a Vitest guard that every `var(--x)` in `src/app/**/*.module.css` is
defined in `tokens.css` (or locally).

**2. The Welcome overlay covers the page it explains.**
`WelcomeOverlay.module.css:3` sets `top: calc(var(--size-window-controls-h) + 68px)`. `10-onboarding.md` puts the pill
at top 20 / right 20 pt, and the note does not declare the change.
- At 820×1180 (iPad portrait) the pill covers "Kav1n" in the masthead "NotEnoughNotes · Made by Kav1n"
  (`welcome-820-portrait.png`).
- In landscape the open panel covers the end of the subtitle and the right of the zones (builder shots
  `welcome-overlay-light/dark`). In WebKit portrait the open panel (360×786 pt) hides the right half of the ex1 and
  ex2 zones (probe 28).
- At 320 pt the closed pill and Skip sit on the ex1 zone, where the student is asked to write their name
  (`welcome-320.png`).

Brief item 9 asks that the overlay never cover the writing area a student needs. Fix: lay the seed out to leave a
reserved band for the overlay at every width, or anchor the overlay to a band the seed keeps empty (the page margin),
and add an E2E check that the overlay's box does not intersect the zone boxes at 320, 820×1180 and 1180×820.

**3. The exercise zones draw as lopsided solid curves, not subtle dashed zones.**
`welcomeContent.ts:71-79` (`makeZoneBorderStroke`) writes the 5 corner points as a freehand ballpoint stroke. The
renderer smooths it into one square corner and one huge curve (`welcome-820-portrait.png`, builder shots), where
`10-onboarding.md` asks for a subtle dashed zone. The "typooo" strokes (`welcomeContent.ts:101-145`) are a 12-point
zigzag that does not read as a word, so "scratch over a mistake" has no mistake to scratch. This is the first page a
student sees.

Fix: build the zones as shape items (a rectangle with a dash style), or densify the edges and use a dashed style the
renderer supports. Write the typo with real handwriting points (a short recorded word).

**4. Exercise 5 completes on rotation, without a pinch.**
`WelcomeOverlay.tsx:162-168` marks ex5 done on any viewport zoom change of at least 25 % from the zoom at mount. There
is no zone check, and zooming out also counts. Rotating the iPad re-fits the page and ticks it off (probe 11: "0 of 5"
→ "1 of 5"). §11.2 asks for scale ≥ 25 % inside the zoom zone.

Fix: subscribe to the pinch gesture event (or a viewport change whose source is a pinch) whose centroid lies in
`WELCOME_LAYOUT.ex5Zone`. Ignore fit changes caused by resize. Add unit cases for rotate (no), zoom out (decide and
test) and pinch in the zone (yes).

**5. The parity buttons do not "do the same thing" (WCAG 2.1.1), and the test encodes the bug.**
- `WelcomeOverlay.tsx:199` invokes `'tool.select:shapes'`, but the real id is `'tool.select:shape'`
  (`src/engine/tools/index.ts:340`). `registry.invoke` returns false, nothing happens, and line 200 still marks ex4
  done (probe 12).
- `WelcomeOverlay.test.tsx:171,207` registers the same misspelled id on a fake registry, so fixing the id fails the
  test (M10).
- Ex3 "Erase typo" (line 196) only selects the eraser; the typo stays (probe 13).
- The `[ONB-1]` E2E's "4 of 5 done" therefore proves only that the buttons call `markComplete`.

§11.3 says: where no equivalent action exists, show the keyboard hint instead of pretending. Fix:
- ex4 invokes `tool.select:shape` and marks done only when `invoke` returns true;
- ex3 deletes the seeded typo strokes through an undoable command (or shows the hint);
- the unit test uses the real action ids (import the constants) and asserts the effect, not the checkmark.

**6. ONB-2: three of the six tips can never fire.**
`install.ts:62-75` wires only `recordHardwareKeypress` (keydown) and `recordNotebookOpened` (session).
`recordUndoTap` and `recordToolSwitch` (`tips.ts:197,210`) are called only from `tips.test.ts`, so `tipUndo`,
`tipRadial` and `tipPreviousTool` (§11.4) never show in the app. `tips.test.ts` "triggers tipPreviousTool on A-B-A-B
switch…" calls the method directly, so it cannot see this.

Fix: subscribe to the history undo action (toolbar source) and to the tool snapshot in `installOnboarding`. Add a test
that drives the real action registry and engine.

**7. Reopen Welcome is not single-flight: a double tap leaves an untracked "Welcome" notebook.**
`Help.tsx:22` calls `void reopenWelcome(services, router)` with no in-flight guard, and `reopen.ts:117` overwrites
the list with `[newNotebookId]`. Two quick taps after a purge created 2 notebooks, and `welcomeCopies` tracks only the
second (probe 20). The first copy is a live "Welcome" notebook with no overlay, and Reopen will never find it again.

Also, `reopen.ts:94-115` creates and fills the copy before recording it, so a throw in the middle leaves an untracked
partial notebook.

No data is lost, but R7 says path 4 records the copy, and duplicate notebooks erode trust. Fix:
- keep one in-flight promise in `reopenWelcome` (module level), and disable the button while it runs;
- append to the list (`[...live, newId]`) instead of replacing it;
- record the id before populating, or populate in one transaction;
- add a concurrency unit test.

**8. Several safety-property tests are missing or vacuous.**
- **R6 no-flash E2E is vacuous.** `settings.spec.ts:72-97` only asserts that no `data-theme="light"` was observed.
  With the hint script blanked, the first frame is light (no attribute, #F8F7FC) and the test still passes (probe 5).
  Fix: assert that the first observed `data-theme` is `"dark"` and that the first-frame background is #191820.
- **No checksum constant.** §10.3 and the Tests section ask for one. "builds byte-identically twice" compares two
  builds made by the same code, so any content edit passes (M9). Fix: pin a SHA-256 of the bundle bytes in the test,
  with a comment telling the editor to bump `WELCOME_SEED_ID` when it changes.
- **The path-4 origin is untested (M3).** Fix: assert that every op of the copy is `local: true, userEdit: true` with
  origin local, and that the outbox would push it.
- **The deep-link rule is untested (M5).** Fix: a production-path case with `startHash = '#/settings'` (and
  `'#/n/x'`) asserts no navigation.
- **`tips.enabled` at show time is untested (M11).** Fix: queue a tip, turn tips off, then go idle; assert nothing
  shows.
- **`[ONB-2]` E2E** (`onboarding.spec.ts:58-78`) never checks "once" (no second keypress), "not mid-stroke" or "not
  with the switch off". After turning the switch off it only asserts the switch state.
- **`[ONB-1]` E2E** checks the exercises through the parity buttons only (see major 5). It has no synthetic-pointer
  run of any exercise and no keyboard-only run.
- **`[SET-1]` defaults E2E** (`settings.spec.ts:102`) never creates a notebook, so "used by a new notebook" is unproven.

### Minor

**9. `settings.lastSection` restore is dead code.** `resolveSettingsSection` (`SettingsScreen.tsx:44-58`) restores the
last section only when the route has none. But the router maps `#/settings` to `section: 'general'`
(`src/app/router/routes.ts:203-211`), and the sidebar gear navigates to `general` (`src/app/library/Sidebar.tsx:243`),
so the branch never runs. B13.md:138 is unmet. Fix: propose a U1 change so that `#/settings` carries no section, or
amend the spec.

**10. The first-run hook blocks boot and can fail it.** `compose.ts:292` runs `await import('./onboarding/firstRun')`
inside compose:
- On a first run (no service worker yet) that is a network round trip before compose resolves.
- A rejected import propagates to `boot.tsx:235` and shows `BootFailureScreen` with reason `storageUnavailable`. That
  is the wrong message, on the very first launch.
- `void import('./onboarding/install').then(…)` has no `.catch`.
- Of the roughly 35 lines B13 adds to `compose.ts`, only 3 carry `// B13`.

B2w's own `loadSeed` failure is caught (`src/storage/boot.ts:167-175`), so a failed seed chunk is handled. With no
seed, `maybeAutoOpenWelcome` does not navigate (M6 killed). The smallest change the ONB-1 ruling needs is one marked
statement: `void import('./onboarding/firstRun').then((m) => m.maybeAutoOpenWelcome(…)).catch(() => {})` after
`router.start()`. It costs nothing at boot and never fails boot.

**11. Skip.** `WelcomeOverlay.tsx:187` sets `window.location.hash = '#/'` instead of calling
`router.navigate({ kind: 'library' })`. `onboarding.completed` is read only by `firstRun.ts:50`, which runs only on
the first boot, so "Skip persists" has no visible effect: reopening the Welcome notebook from the Library shows the
overlay again, and the E2E asserts only the device key. After 5/5 the CTA still reads "Skip & start writing".

Fix: navigate through the router. Hide the overlay on Welcome notebooks once `onboarding.completed` is true (Reopen
can clear it). Relabel the CTA "Start writing" when all five are done.

**12. Ex1 is not detected as §11.2 describes.** `WelcomeOverlay.tsx:144-150` marks ex1 on the first `canUndo`
false→true edge, so any first undoable action counts (a lasso move, a toolbar shape). `pressureSeen` (lines 137-142)
comes from any pen `pointerdown` on `window`, including the toolbar. Fix: use the stroke-commit event with the stroke's
bounds inside `ex1Zone`.

**13. About.**
- `About.tsx:56` uses `src="/icons/icon-192.png"`, which 404s under a sub-path base (probe 8). Use
  `` `${import.meta.env.BASE_URL}icons/icon-192.png` `` or import the asset.
- The licences `import()` (`About.tsx:33`) has no `.catch`, so it stays on "Loading…" forever when the chunk cannot
  load. Show the error text and a Retry button.
- The licence search shows two clear buttons: the native `type="search"` cancel button and the custom ×
  (`settings-about-licenses.png`). Hide the native one.

**14. Sync section robustness.**
- `handleRequestProtection` and `handleCheckUpdates` (`Sync.tsx:74-104`) have no `try/catch`, so a rejection is
  unhandled and the busy state can stick.
- `Sync.tsx:87` casts the toast key `as unknown as 'brand.name'`, which hides a key-type mismatch from the compiler.
- The Sync settings link is registered twice: `install.ts:58-60` sets `win.location.hash`, and `SettingsScreen.tsx`
  uses a module flag plus `router.navigate`.

Fix: catch and announce the error; type the toast through `tSettings`; keep one registration that uses the router.

**15. Escape does not close the Settings sheet.** Probe 19: Escape at 1180×820 leaves `#/settings/general` open, and
nothing tests focus return after Done. Brief item 4 asks for "Escape or Back closes, focus returns where it was". The
sheet is a route rather than a dialog, so this is not an APG violation, but a hardware-keyboard user expects it. Fix:
Escape runs the Done action at sheet widths; add an E2E check that focus returns to the gear.

**16. Gesture Test Pad.**
- The surface has an `aria-label` but no role, and the label repeats the chip list's.
- "Reset gestures to defaults" changes settings with no confirmation or Undo toast.
- `Gestures.tsx:41-55` creates the session in `useMemo` and destroys it in an effect cleanup, so React StrictMode in
  dev re-runs the effect on a destroyed session.

Fix: `role="application"` (or `group`) with a distinct label; an Undo toast after Reset; create the session in the
effect.

**17. The tips queue.** A head tip blocked by Focus mode stalls the FIFO (`tips.ts:148-151`): later tips wait even
when they would be allowed. `tipShortcuts` fires on any `key.length === 1` keydown; whether the iPad software keyboard
delivers such events outside text fields is **(unverified)**. Fix: skip a blocked head tip, or re-check per tip;
ignore keydown events with `isComposing` or with an editable target.

**18. The lazy catalogues have no guard.** `scripts/catalogue-guards.test.ts` covers the P1 editor catalogues only,
and `registerStrings` is a plain `Object.assign`, so a duplicate or overriding key from another lazy catalogue would
pass silently. Every key I checked is registered before first render (`SettingsScreen` and the overlay import their
catalogue at module top), so nothing renders raw today. Fix: extend the guard to `registerStrings()` callers, and make
`registerStrings` throw in dev on a key collision.

**19. The bundle is at the cap.** The initial JS goes 197.8 → 198.8 KB (+1.01 KB against `89a46ad`; the cap is
+1.0 KB). Only 1.2 KB is left under the 200 KB limit for every future feature. B13's own bytes in the initial chunk,
estimated gzip, with how to move each out:
- `src/app/settings/themePersistence.ts` (+0.29): only `hydrateTheme` is needed at boot, because the hint covers first
  paint. Move `persistTheme` and the device mirror into the lazy `install` chunk.
- `src/model/seed.ts` (+0.28): the three Welcome constants plus `WELCOME_SEED_CLIENT_ID` in the reserved list.
  `WELCOME_NOTEBOOK_ID` and `WELCOME_SEED_ID` can live in the onboarding chunk; only the reserved client id must stay.
- `src/app/compose.ts` (+0.23): the first-run block and the install glue; see minor 10.
- `src/app/theme/applyTheme.ts` (+0.21): the `data-theme-switching` suppression; can be trimmed to one
  rAF-pair helper.
- `src/app/services/device/keys.ts` (+0.13) and `boot.tsx` (+0.07): needed.

Lazy chunks (gzip): Settings screen 5.9 KB, then General 1.6, Gestures 3.6, SettingsRows 2.7, Sync 1.4, Help 1.1,
About 1.1. Onboarding: WelcomeOverlay 2.0, install 1.7, firstRun 0.4, welcomeSeed 0.5, welcomeContent 1.6,
welcomeLayout 0.7. Licences 17.0. The editor chunk set is 153.9 KB (budget 250). No Lucide icon was added; the
initial set went from 63 to 61.

**20. Seed details.** `welcomeLayout.ts:55` freezes `createdAt` at 2025-12-08, so the Welcome notebook sorts as a
year old under date sorting and in Recent. Determinism does not need a past date: a fixed HLC for the ops is enough,
and the library row's display date could come from install time. The masthead is a single string in a single style,
where the spec asks for the brand lockup with a muted "Made by Kav1n".

### Nit

21. General shows the section header "APPEARANCE" directly above a row named "Appearance" (`settings-w1024.png`).
22. Toolbar: "Focus puck corner" uses chip buttons, while "Default dock" just above it uses a segmented control
    (`settings-toolbar.png`). Use one control for single choice.
23. `WelcomeOverlay.tsx:218`: `aria-controls="welcome-exercises-panel"` points to an element that does not exist while
    the panel is collapsed. Render the panel hidden instead, or drop the attribute while collapsed.
24. `SettingsScreen.tsx:168` casts `'a11y.loading' as StringKeyWithoutParams` for no reason.
25. `e2e/support/test.ts:64` (the `errorGuard` signature) is edited outside the `// region B13 first run` markers, and
    the file carries three region pairs rather than one block. The merge with train 3 is still clean (probe 23).
26. The note claims "46/46" unit tests and "WebKit 2/2". I count 28 B13 tests in 8 files (34 with `device.test.ts`),
    and WebKit runs 8/8 when both specs run. The note has no Deviations section (see below).

## Missing deliverables

- The seed checksum constant and its test (§10.3; Tests: "checksum").
- `[ONB-1]`: exercises checked off with synthetic pointer events (only the parity buttons are used), and the
  keyboard-only run.
- `[ONB-2]`: "not mid-stroke" and "not with the switch off".
- `[SET-1]`: "defaults used by a new notebook".
- axe on the opened licences viewer, and at compact widths (the axe loop runs at 1180×820 only,
  `settings.spec.ts:256-262`).
- `@layout` in portrait: every width runs at height 820 (`settings.spec.ts:236`).
- Wiring of the `tipUndo`, `tipRadial` and `tipPreviousTool` triggers (major 6).
- A "never within 150 ms of a contact" unit case (`tips.test.ts` covers "not idle" in general).
- Coverage numbers in the note.

## Deviations (the note declares none; my view on each)

| Deviation | Where | View |
|---|---|---|
| Overlay at `window-controls + 68px`, not top 20 / right 20 pt | `WelcomeOverlay.module.css:3` | Reject in its current form: it collides with the seed (major 2). |
| Ex1 detected from the history edge, not stroke-commit in the zone | `WelcomeOverlay.tsx:144-150` | Reject (minor 12). |
| Ex3 and Ex4 parity buttons that do not perform the action | `WelcomeOverlay.tsx:196-200` | Reject (major 5); §11.3 asks for keyboard hints instead. |
| Ex5 on any zoom change | `WelcomeOverlay.tsx:162-168` | Reject (major 4). |
| `settings.lastSection` not restored from `#/settings` | `SettingsScreen.tsx:44-58` | Needs a U1 change or a spec amendment (minor 9). |
| Strings in lazy catalogues through `registerStrings()`, empty `en.ts` region | `src/app/settings/strings.ts`, `src/app/onboarding/strings.ts` | Accept (coordinator exception); add the guard (minor 18). |
| `compose.ts` blocks rather than single lines, mostly unmarked | `compose.ts` (about 35 lines) | Accept the R4 blocks, but mark them and make the first-run hook non-blocking (minor 10). |
| `src/test/services.ts` (+41) and `device.test.ts` (+12) edited, not listed in the spec | both | Accept: `services.ts` adds two `// region B13` blocks for the new device keys, and `device.test.ts` adds `B13` to `FILLED_OWNER_BLOCKS` and its 8 keys to the expected list, which the new keys require. |

## Checked and fine

- **Seed safety.** The seed is applied only on a clean first run (M4 killed; M6 killed for a missing seed). Seed ops
  are `local: false, userEdit: false` with the seed origin (B2w hard-codes them; asserted in `welcomeSeed.test.ts`).
  The seed is idempotent, R15 trash-after-seed wins the merge (test "R15…"), and the ids are 16 characters.
- **No onboarding path touches a returning user's notebooks.** With `firstRun` false nothing is seeded. Reopen paths
  1 to 3 only navigate or restore Welcome or an existing copy. Path 4 creates a new notebook with new ids and never
  re-creates `WELCOME_NOTEBOOK_ID` (M1 and M2 killed), and dead ids are dropped from `welcomeCopies`
  (`reopen.ts:49-58`).
- **A failed seed chunk** (offline, quota) is caught by B2w; boot continues to an empty Library with no
  auto-navigation, and Reopen later builds a copy.
- **The E2E opt-out.** The global is read only inside `import.meta.env.MODE === 'e2e'` branches (`boot.tsx:93`,
  `firstRun.ts:18-21`), is absent from `dist/` and is guarded by `check:dist`. The fixture defaults to opting out, and
  `[ONB-1]` opts in with `test.use({ firstRun: true })`.
- **Theme.**
  - `public/theme-hint.js` is a classic same-origin IIFE with try/catch that accepts only `light` and `dark`, and
    sets `data-theme` and both `theme-color` metas.
  - `index.html` loads it before the splash style, with no inline script, so CSP `script-src 'self'` holds.
  - `persistTheme` mirrors the device value and removes it for `system` (M12 killed); `hydrateTheme` re-syncs.
  - The `data-theme-switching` suppression is always removed two frames later, and a second switch within two frames
    extends it (unit test "sets data-theme-switching…"); `theme.css` gains only the 8-line rule.
- **Settings.**
  - Eight sections in the `11-settings` order. Recognition is hidden when empty, its route falls back to General, it
    appears with a fill, and a throwing fill is isolated (`SettingsScreen.test.tsx:129,151-152,156`).
  - `aria-current="page"` on the active row (`SettingsScreen.tsx:194,263`). Segmented controls use the U1 primitive
    with arrow keys.
  - Defaults are written through `prefs.set('defaults', …, LOCAL_ORIGIN)` and round-trip through B9's parser
    (`defaults.test.ts`).
  - The Sync meter uses `role="meter"`.
  - In WebKit, portrait and landscape, light and dark, from 320 to 1366 pt: no horizontal scroll and no control outside
    the viewport (probe 27).
  - The note's `primitives.tsx` rule (only `src/app/**` may import it) matches the lint table: `FEATURE_ALLOWED_SRC`
    (`scripts/eslint-plugin-nen/index.js:39`) has no `app`.
  - The `[GEST-3]` Test Pad E2E counts zero readwrite IndexedDB transactions while the pad is used.
- **Licences.** 115 packages and 47 texts in 108.8 KB, loaded by a literal `import()`, outside the initial JS; the
  freshness test fails as required (probe 9).
- **Strings.** No duplicate keys; every proposed key has a `// src:` note; no raw key seen at any width.
- **Regions.** `seed.ts` (4 lines), `SlotMap`, `index.html` (1 line), `package.json` (1 line), the `boot.tsx` spread
  and the `keys.ts` block are all within their stated lines.
- **Merges.** The merge with train 3 is clean, and the four remerge diffs kept both sides.
- **Visuals.** The Settings sheet and compact list are calm and use the lavender accent. No custom glyph or new icon
  was added.

## Unverified

- Theme boot in a real iPad standalone (home-screen) web app, including the status-bar colour from the `theme-color`
  metas.
- Apple Pencil on the Gesture Test Pad and in the Welcome exercises (pressure, hover, squeeze).
- VoiceOver names and reading order for the overlay, the Test Pad and the Settings rows (axe passes in Chromium).
- iPad sticky hover after tapping the dark progress pill (major 1).
- Whether the iPad software keyboard triggers `tipShortcuts` (minor 17).

## Test-to-spec map

| Spec line | Test | Would it fail if broken? |
|---|---|---|
| Unit: themePersistence round-trip, invalid → default, hint mirror | `themePersistence.test.ts:58,87,108` | Yes (M12 killed) |
| Unit: `data-theme` and metas before first paint | `themePersistence.test.ts:218` (script unit); E2E `settings.spec.ts:35` | Unit yes; the E2E flash part is **vacuous** (probe 5) |
| Unit: `theme-hint.js` light, dark, absent, throwing | `themePersistence.test.ts:218` | Yes |
| Unit: `defaults` parser | `defaults.test.ts:12,32` | Yes |
| Unit: tips idle gate, Focus, `tips.enabled`, once, FIFO | `tips.test.ts:7,39,67` | Partly: `tips.enabled` at show time is not tested (M11) |
| Unit: tips never within 150 ms of contact | none specific | **Missing** |
| Unit: B12 fallback replaced | `tips.test.ts:104` | Yes |
| Unit: exercise detectors fed fake gesture events | `WelcomeOverlay.test.tsx:110` | Partly: no rotation or zone cases (M13); parity test encodes the wrong id (M10) |
| Unit: licences freshness | `licenses.test.ts:14`, `gen-licenses.test.ts:28` | Yes (probe 9) |
| Unit: seed byte-identical twice | `welcomeSeed.test.ts:35` | Only against non-determinism |
| Unit: seed checksum | none | **Missing** (M9) |
| Unit: `isReservedClientId`, idempotent apply, never `userEdit` | `welcomeSeed.test.ts:35,59` | Yes |
| Unit: `reopenWelcome` four paths (R7) | `welcomeSeed.test.ts:125` | Yes for ids and paths (M1, M2); no for the copy's origin (M3) or concurrency (major 7) |
| Unit: settings slots, section order, route fallback | `SettingsScreen.test.tsx:129,156` | Yes |
| Unit: production first-run path (coordinator ruling) | `welcomeSeed.test.ts:180` | Yes for `firstRun` and a missing seed (M4, M6); no for the deep-link hash (M5) |
| Component: every section against fakes | `SettingsScreen.test.tsx:194,224,284,326` | Yes |
| Component: Local storage card, update check four results | `SettingsScreen.test.tsx:224` | Yes |
| Component: Test Pad chips and equivalents | `SettingsScreen.test.tsx:326` | Yes |
| E2E `[ONB-1]` first run opens Welcome editable | `onboarding.spec.ts:9` | Yes |
| E2E `[ONB-1]` five exercises with synthetic pointer events | `onboarding.spec.ts:9` (parity buttons only) | **Vacuous** (major 5) |
| E2E `[ONB-1]` Skip persists and survives reload | `onboarding.spec.ts:9` | Only the device key (minor 11) |
| E2E `[ONB-1]` Reopen from Help | `onboarding.spec.ts:9` | Yes, single tap only |
| E2E `[SET-1]` System/Light/Dark, theme-color | `settings.spec.ts:35` | Yes |
| E2E `[SET-1]` no flash across reload (R6) | `settings.spec.ts:72-97` | **Vacuous** (probe 5) |
| E2E `[SET-1]` Reduce transparency | `settings.spec.ts:66-67,99` | Yes |
| E2E `[SET-1]` defaults used by a new notebook | `settings.spec.ts:102` | **No**: never creates a notebook |
| E2E `[SET-2]` About and licence viewer | `settings.spec.ts:209` | Yes |
| E2E `[ONB-2]` once after trigger, not mid-stroke, not with the switch off | `onboarding.spec.ts:58` | Shows once only; the other three are **missing** |
| E2E `[TOOL-2]` and `[GEST-3]` routes | `settings.spec.ts:123,146` | Yes |
| E2E `[GEST-3]` Test Pad touch, zero readwrite IndexedDB, live rows, Reset | `settings.spec.ts:146` | Yes (passes on webkit-portrait too) |
| E2E `@layout` 320–1366, portrait and landscape | `settings.spec.ts:230` | Landscape height only; portrait **missing** |
| E2E axe light and dark on every section, overlay, Test Pad, licences viewer | `settings.spec.ts:256-262`, `onboarding.spec.ts:26,29` | Sections, overlay and Test Pad yes; licences viewer and compact widths **missing** |
| E2E keyboard-only run of all exercises except freehand | none | **Missing** |
| Coverage `src/app/**` 60/50 | targeted run, heavy-queue ticket 141 (14:07 UTC) | Yes: every directory passes (see below) |
| Acceptance: eight sections, Recognition only when filled, invalid → General | `SettingsScreen.test.tsx:129,156` | Yes |
| Acceptance: Appearance persists, theme-color, AA, Reduce transparency, no flash | `settings.spec.ts:35`, axe | No flash is vacuous; dark pill contrast fails (major 1) |
| Acceptance: defaults written and used by B9's sheet and Quick note | `defaults.test.ts:32` (written) | "Used" is unproven |
| Acceptance: seeded on clean first run only; five exercises live with parity; Skip persistent | `welcomeSeed.test.ts:180`, `WelcomeOverlay.test.tsx` | Seed yes; exercises and parity defective (majors 4, 5); Skip weak (minor 11) |
| Acceptance: Reopen live, trashed, existing-copy, missing (R7) | `welcomeSeed.test.ts:125` | Yes, except concurrency and origin (major 7, M3) |
| Acceptance: tips obey idle, Focus and the switch; B12 defers | `tips.test.ts` | Partly (M11); three triggers unwired (major 6) |
| Acceptance: About name, credit, version; licences list | `settings.spec.ts:209`, `licenses.test.ts` | Yes |
| Acceptance: no unmerged import; strings via catalog; no lorem; 44 pt targets | review, axe, probe 16 | Yes; the lazy-catalogue guard is missing (minor 18) |
| Acceptance: WCAG 2.2 AA, `@layout`, coverage gate, note complete | as above | Partly: token contrast, no portrait run in the shipped `@layout` E2E, wrong counts and no coverage numbers in the note. Coverage itself passes (82.7 % lines, 69.1 % branches) |

## Coverage

Targeted run through the heavy queue (ticket 141, queued 13:32, ran 14:07 UTC): `vitest --coverage` (v8) on
`src/app/settings`, `src/app/onboarding` and `src/app/theme`, with include globs for the same three directories.
All 26 tests in the 7 files pass. The gate is 60 % lines and 50 % branches (ARCHITECTURE §11).

| Directory | Lines | Branches | Statements | Functions | Gate |
|---|---|---|---|---|---|
| `src/app/onboarding` | 85.43 % | 70.37 % | 82.64 % | 82.10 % | pass |
| `src/app/settings` (top level) | 85.20 % | 70.76 % | 81.57 % | 75.67 % | pass |
| `src/app/settings/sections` | 69.23 % | 58.69 % | 65.95 % | 67.69 % | pass |
| `src/app/theme` | 94.02 % | 78.94 % | 92.75 % | 100 % | pass |
| All three | 82.71 % | 69.05 % | 79.66 % | 77.60 % | pass |

What the unit tests miss:
- No unit coverage at all: `onboarding/install.ts` (lines 12-86, the module that wires the tips and the overlay; see
  major 6), `sections/Gestures.tsx` (lines 23-57), and the small `Pencil.tsx` and `Toolbar.tsx` slot hosts. The E2E
  covers the Gestures and Toolbar routes.
- `Help.tsx:22`, the Reopen call (major 7), has no unit test.
- `General.tsx` has 18 % branch coverage.
- `firstRun.ts` has 60 % lines; its e2e-mode branch (lines 19-20) is uncovered by design.

`src/app/theme` has no test files of its own; `themePersistence.test.ts` covers `applyTheme.ts` (93 % lines).

## Commands run (all from the worktree, after `. scripts/env.sh`)

- `npx vitest run --maxWorkers=2 src/app/settings src/app/onboarding src/app/theme scripts/gen-licenses.test.ts src/app/services/device/device.test.ts`: 34 passed.
- `npm run build:e2e`; then `E2E_PORT=5924 E2E_WORKERS=2 [nice -n 10] timeout 900 npx playwright test e2e/b13/settings.spec.ts|onboarding.spec.ts --project chromium-landscape|webkit-portrait`: all pass (probes 2, 3).
- Temporary probes, all deleted before this commit: `e2e/b13/__probe__b13.spec.ts` (probes 11-18, 20 shots),
  `e2e/b13/__probe__flash.spec.ts` (probes 4, 5), `e2e/b13/__probe__kbd.spec.ts` (probe 19),
  `e2e/b13/__probe__webkit.spec.ts` (probes 27, 28, run on webkit-portrait under `nice -n 10`),
  `src/app/onboarding/__probe__reopen.test.ts` (probes 20, 21).
- Mutation batch (M1-M14), each followed by `git restore`; `licenses.json` mutations, each restored (probe 9).
- `npm run build`, `node scripts/check-dist.ts` (pass), `node scripts/check-bundle.ts` (198.8 / 153.9 KB, pass),
  `NEN_BASE=/nen-probe/ npx vite build --outDir dist-base-probe`, `node scripts/bundle-report.ts --base 89a46ad`.
- `git merge-tree --write-tree --name-only Kav1n/train-3 HEAD`; `git show --remerge-diff` of the four merges.
- Coverage through the queue: `ci-slot.sh -p 5924 -r "$PWD" -c 'timeout 900 npx vitest run --maxWorkers=2 --coverage
  --coverage.include="src/app/settings/**" --coverage.include="src/app/onboarding/**"
  --coverage.include="src/app/theme/**" --coverage.reporter=text --coverage.reporter=json-summary src/app/settings
  src/app/onboarding src/app/theme'` (one line).

Screenshots for this review are in the reviewer's scratch directory
(`~/.gemini/antigravity-cli/brain/fe598ad1-779d-401c-9522-fe24b92fea84/scratch/shots/`): `welcome-820-portrait.png`,
`welcome-dark-pill-hover.png`, `welcome-320.png`, `welcome-320-open.png`, `settings-320.png`, `settings-507.png`,
`settings-744.png`, and from WebKit `wk-settings-{light,dark}-{320x800,507x1180,744x1133,820x1180,1024x1366,1366x1024}.png`,
`wk-welcome-light-820x1180.png`, `wk-welcome-light-open-820x1180.png` and `wk-welcome-dark-open-820x1180.png`.

## Re-check (2026-12-08)

Re-checker: Antigravity, claude-opus-5-5 (the original reviewer). Fixer: gemini-4-neon. Head `066f22d` on
`Kav-1n/b13-settings`; `Kav-1n/b13-review` was fast-forwarded to it. The fix round is
`git log --first-parent 86718b6..066f22d`. Bundle base D is `bce4abe` (train 6 plus B11w `a0c4ece`, without B13); the
merge base is `4447ad2`. Worktree `b13-review`, port 5924, 18:26 to 19:15 UTC, server load 34 to 45. Rulings checked:
`docs/task-specs/reviews/B13-fix.md`, against the "Fix round (2026-12-08)" section of `docs/notes/B13.md`.

**Verdict: PASS (re-check).** 0 blockers, 0 majors, 11 minors, 6 nits.

- Merge first 1 to 5, rulings 1 to 21 and the coordinator decisions are met. Each has a test that catches a
  regression. Two test gaps remain and are listed as minors: the parity buttons' negative paths (m6) and a left-hand
  box check (m7).
- Ruling 19: every lever the ruling lists is applied. B13's own share is still over the cap: +2,357 B gz against D,
  or about +1.6 to +1.7 KB once the barrel hoist is taken out. The brief makes that a coordinator decision.
- The fixer's hoist attribution is right in kind but too large: I measured 654 B, not 0.88 KB, for the pwa and model
  barrels (m4).
- I found no new way to lose or duplicate a notebook.
- B13's own UI meets WCAG 2.2 AA. The closest call is the closed overlay at 320 pt, which leaves only a sliver of
  B4's focused page indicator visible (m1).

### Fix-round commits

| Kind | Commits (first parent, in order) |
|---|---|
| Merges | `86718b6` first, then `437f232` (`0c13940`), `14a9688` (B4 `c194fff`), `3e8415b` (B12 `e68f6fb`), `d8909da` (B11w `a0c4ece`), `c05c6cf` (train 6 `47f36c1`), `5dcafed` (integration `4447ad2`) |
| Fixes | `743ff02` ruling 1; `56ed29d` rulings 2, 3, 20 and the checksum; `5914b30` rulings 4 to 7, 10 to 12, 14 and 17; `6f65428` ruling 7 (Help), 9, 13 to 16, 18 and the nits; `9271f3d` the E2E safety tests; `c51ef61` the P1 slice B repoints; `d4316a4` the ruling 19 levers; `d2e6a36` the WebKit pinch grace |
| Note | `066f22d` |

### Merge first

| Item | What I checked | Result |
|---|---|---|
| 1 | No full CI was queued. The only ticket is the coverage run that done-means asks for (ticket 163 at `d2e6a36`, per the note). | Met. The ticket itself is unverified. |
| 2 | The first-parent order is as above, one merge commit each. `src/ui/strings/editor.ts` has the B14p, B4, B6 and B12 regions once each, no duplicate keys, and is identical to `bce4abe`. | Met |
| 3 | `src/app/settings/index.tsx:1-2` has the comment, then `import '@/ui/strings/registerEditor'`. No key moved back to core and no section imports it. Guard 5 passes (22/22). | Met. The negative half of the proof does not reproduce (n1). |
| 4 | Typecheck and the guards after each merge. At the head, typecheck, `scripts/catalogue-guards.test.ts` and `src/ui/strings` pass. | Met at the head. The per-merge runs are the note's claim (unverified). |
| 5 | Trains 5 and 6 and the integration head are merged. `src/app/editor/installs.ts:3` is the single `showToast` import, and B6's `ImagesOverlayFill` is at `:28` and `:159`. `device.test.ts` has `FILLED_OWNER_BLOCKS = ['B1b','B3','B3s','B4','B9','B12','B13','B14']`. `git diff bce4abe 066f22d -- src/app/library/index.tsx src/app/status/StatusHost.tsx src/app/sync/compose.ts src/sync/engine/purge.ts` is empty: B13 has no lines of its own there, so the repoints match D. B13 imports none of `purge.ts`, `blobGc.ts` and `exportNotebook.ts`; the library-entry guard is at `scripts/catalogue-guards.test.ts:634`. B11w `a0c4ece` is merged. | Met |

### Rulings

| Ruling | Result | Evidence: the test that catches a regression, and the proof where I ran one |
|---|---|---|
| 1 Tokens | Met | Guard `src/app/settings/tokens.guard.test.ts:55`. Computed-style E2E: `settings.spec.ts:54-119` (title, section heading, active nav row), `onboarding.spec.ts:167-205` (dark pill hovered and tapped: alpha 1, contrast at least 4.5:1) and `:231-244` (done row border and icon). `tokens.css` is unchanged against `86718b6` and `bce4abe`, so no token was added. Proof 1 below. |
| 2 Overlay | Met | Compact placement `WelcomeOverlay.module.css:20-34`; `.containerLeft` at `:14-18` and `:29-33`. Collapse on an outside pointerdown, on Escape (focus to the pill) and on a pill tap: `WelcomeOverlay.tsx:177-200`. Unit `WelcomeOverlay.test.tsx:589` and `:594`. E2E boxes at 320×820, 820×1180 and 1180×820: `onboarding.spec.ts:110-158`. A pen stroke collapses the panel and draws: `:212`. The deviation is declared. Proofs 9 and 10 below. Gaps: m7 (no left-hand E2E box check) and m1 (a side effect at 320 to about 466 pt). |
| 3 Zones, typo | Met | Zone borders and the ex4 guide come from `shapeSamples`: `welcomeContent.ts:113`. `WELCOME_TYPO_STROKES` is at `welcomeContent.ts:165`. Unit `welcomeSeed.test.ts:264` and `:343-365`. The recorded typo word and the dashed zones wait (coordinator decision). |
| 4 Ex5 | Met | Unit `WelcomeOverlay.test.tsx:360` and `:384` (rotation and re-fit no-op, pinch in zone). E2E resize no-op `onboarding.spec.ts:160-165`, plus `fingerPinch`. Proof 2 below. The 400 ms post-lift grace from `d2e6a36` is m11. |
| 5 Parity | Met | `WelcomeOverlay.test.tsx:439` (real registry and engine; the keyboard order completes four of five) and `:573` (ex4 id). The mutant on `:573` is caught; the mutant on ex2 survives (m6). |
| 6 Tips | Met | `install.test.tsx:81`, `:96`, `:104`, `:138` and `:173`; `tips.test.ts:247`. Proofs 3 and 4 below. |
| 7 Reopen | Met | Single flight: `reopen.ts:23-49`. The id is recorded before populate (`reopen.ts:119-121`), and the docs are released in `finally` (`:139-144`). Help is `aria-disabled` while it runs. Unit `welcomeSeed.test.ts:428` (two concurrent calls, one copy), `:447` (after a purge), `:461` (a throw mid-populate leaves the copy tracked) and `SettingsScreen.test.tsx:385` (second tap). Proofs 5 and 6 and mutant 3 below. |
| 8 Safety tests | Met | Spec R6 first-rAF no-flash: `settings.spec.ts:149-172`. Checksum `welcomeSeed.test.ts:42-63`. M3 `welcomeSeed.test.ts:396`; M5 `:188`; M11 `tips.test.ts:168` and `:194`. ONB-2 `onboarding.spec.ts:399` and `:417`; ONB-1 `:96`, with the keyboard run at `:356`. SET-1 defaults `settings.spec.ts:175`. axe light and dark at compact and regular widths: `settings.spec.ts:336` and `:365`, with portrait heights. Proofs 7 and 8 below. |
| 9 Last section | Met | `lastSection` is gone from `src/`. `SettingsScreen.test.tsx:133` (opens on the route's section). |
| 10 First-run hook | Met | `compose.ts:97` starts `import('./onboarding/firstRun').catch(() => null)` early. The awaited hook is at `:295-318`, inside the `// region B13 first run`. The install import has a rejection handler at `:276-281`. Tests: `firstRunCompose.test.tsx:32` (a rejected import resolves on the Library), `:78` (a rejected install import leaves no unhandled rejection), and a returning device never loads `firstRun`. Mutant 4 below. Gap: m2 (in the real app a failed chunk resolves `undefined` instead of rejecting). |
| 11 Skip | Met | `WelcomeOverlay.tsx:376-380` navigates to the library. The "Start writing" CTA string is at `strings.ts:37` and is used at `WelcomeOverlay.tsx:449`. E2E `onboarding.spec.ts:356` (Skip hides the overlay across a reload; Reopen restores it). |
| 12 Ex1 | Met | `WelcomeOverlay.test.tsx:243` (a new stroke from a writing tool only). |
| 13 About | Met | `About.tsx:66` uses `BASE_URL`. `SettingsScreen.test.tsx:396` (`stubEnv`), `About.test.tsx:13`, `Settings.module.css:451`. |
| 14 Sync | Met | `SettingsScreen.test.tsx:319`. The Sync link uses the router: `install.ts:40`, `:144` and `:159-160`. `install.test.tsx:173`. No module-level flag remains. |
| 15 Escape | Met | `SettingsScreen.tsx:107-111`. `SettingsScreen.test.tsx:160`. E2E `settings.spec.ts:220`: Escape and Done each return focus to the gear, on Chromium and on WebKit. |
| 16 Test Pad | Met | `GestureTestPad.tsx:97-103`. `SettingsScreen.test.tsx:419`. |
| 17 Tips queue | Met | `tips.ts:145`; `install.ts:23-30` and `:84`. `tips.test.ts:247`. |
| 18 Lazy catalogues | Met | `catalogues.guard.test.ts:33` and `:54`. The bundle report finds no B13 key in `en.ts`. |
| 19 Initial JS | Levers applied; over the cap (coordinator decision) | See "Ruling 19" below. |
| 20 Seed details | Met | `welcomeLayout.ts:58` is `1_796_688_000_000`. The two masthead items, with the subtitle in `#565169`, are tested at `welcomeSeed.test.ts:372-386`. |
| 21 Nits | Met | 21: no "APPEARANCE" header. 22: a `SegmentedControl` at `src/app/editor/tools/settings/index.tsx:259`. 23: `aria-controls` only while the panel renders (`WelcomeOverlay.test.tsx:539`). 24: the `as StringKeyWithoutParams` cast is gone. 25: `e2e/support/test.ts` lines are inside B13 regions. 26: counts corrected and Deviations added (`B13.md:64`). Small leftovers: n3 and n5. |

Coordinator decisions, all met:

- Existing tokens only: `tokens.css`, `src/ui/icons`, `en.ts` and `docs/design/ia.md` are unchanged against D.
- No drawn glyphs or new icons.
- The ONB-1 opt-out is read only in `MODE === 'e2e'` branches (`boot.tsx:93`, `firstRun.ts:21`), and
  `__nenSkipFirstRun` does not appear in `dist/`.
- D is `bce4abe`, and B13 carries `a0c4ece`.

The `KNOWN_ISSUES.md` items are the coordinator's to record at the merge.

### Failure proofs (each restored with `git restore`; the tree was clean before every build)

| # | Check | Mutation | Failing assertion |
|---|---|---|---|
| 1 | Token guard (ruling 1) | The CSS of `src/app/settings/**` and `src/app/onboarding/**` from `743ff02^` | `tokens.guard.test.ts`: "expected [ …(53) ] to deeply equal []", e.g. "Settings.module.css:41 uses undefined --text-title-size" |
| 2 | Rotation (ruling 4) | `WelcomeOverlay.tsx` from `5914b30^` | `WelcomeOverlay.test.tsx:384`, after `setZoom(1.6)` from a re-fit: "expected 'true' to be 'false'". The other three ex5 tests fail too. |
| 3 | Undo tip (ruling 6) | Remove `tips.recordUndoTap()` at `install.ts:70`. A whole-file restore no longer compiles against later API changes, so I used targeted mutants for this ruling. | `install.test.tsx:96`: "expected undefined to be 'Tip: 2-finger tap anywhere to Undo'" |
| 4 | Previous-tool tip (ruling 6) | Make the condition at `install.ts:109` always true | `install.test.tsx:138`: "expected 'Tip: Press R or open More for the rad…' to be 'Tip: Tap Switch back to previous tool…'" |
| 5 | Double tap (ruling 7) | `reopen.ts` from `5914b30^` | `welcomeSeed.test.ts:428`: "expected 'ghzDnpgzTMvqLFIF' to be 'STb4DhuxJzuqTgYw'". `:447`: "expected [] to include '9z05JNGDAeNLZM_c'" |
| 6 | Help second tap (ruling 7) | `Help.tsx` from `6f65428^` | `SettingsScreen.test.tsx:385`: "expected null to be 'true'" (`aria-disabled`) |
| 7 | Checksum (ruling 8) | `ex1Zone` h 160 → 161 | `welcomeSeed.test.ts:63`: "expected 'ac15d7d9…' to be '5cb56f5c…'" |
| 8 | Spec R6, blanked hint (ruling 8) | The real spec. `settings.spec.ts` test `:54` got `page.context().route('**/theme-hint.js', …)` fulfilled with an empty body before its reload, plus `serviceWorkers: 'block'` so that the route sees the request. Run on chromium-landscape, then restored. | `settings.spec.ts:169`: "Expected: "dark" Received: null" |
| 9 | Collapse (issue 2, ruling 2) | Disable the collapse effect at `WelcomeOverlay.tsx:177-200` by making its guard always return. `86718b6` had neither the Escape nor the outside-pointerdown collapse, so this is the pre-fix behaviour. | `WelcomeOverlay.test.tsx:591`, after Escape: "AssertionError: expected <section …(4)>…(1)</section> to be null". The ruling 4 test fails too, at `:432`, because its open panel no longer collapses on the outside pointerdown. |
| 10 | Compact placement (issue 2, ruling 2) | The real spec. Test `onboarding.spec.ts:96` got a `page.addStyleTag` that puts back the `56ed29d^` values under `@media (max-width: 599px)`, which cancels the compact rule `56ed29d` added. This avoids a second `build:e2e`. Run on chromium-landscape, then restored. | `onboarding.spec.ts:138`: "Error: closed overlay intersects page 1 protected rect at 320x820 … Expected: false Received: true". The 1180×820 and 820×1180 checks passed before it. |

My scratch probe of proof 8 gives the same result on Chromium and WebKit. Blanked (1 hit), the first frame
is `{"theme":null,"bg":"rgb(248, 247, 252)"}` and the test fails with "Expected: "dark" Received: null". The
pass-through control (1 hit) gives `{"theme":"dark","bg":"rgb(25, 24, 32)"}` and passes.

Issue 2 has no whole-file restore. The collapse came in `5914b30` together with rulings 4 to 7, and a source restore of
the CSS would need a second `build:e2e`, which the brief does not allow. Proofs 9 and 10 revert exactly the two halves
of the fix instead.

Own mutants, one each for rulings 5, 7 and 10:

| # | Mutant | Result |
|---|---|---|
| 1 | Ruling 5, ex2: `if (ok)` → `if (true)` at `WelcomeOverlay.tsx:387` | **Survives**. No test drives a failed `history.undo` (m6). |
| 2 | Ruling 5, ex4 id `'tool.select:shape'` → `'tool.select:shapes'` | Caught at `WelcomeOverlay.test.tsx:573`: "expected 'ballpoint' to be 'shape'" |
| 3 | Ruling 7: record the copy id after populate instead of before | Caught at `welcomeSeed.test.ts:461`: "expected [] to include 'sUjA7NknKBbFnt_L'" |
| 4 | Ruling 10: drop `.catch(() => null)` at `compose.ts:97` | Caught at `firstRunCompose.test.tsx:34` ("offline chunk failure"), plus an unhandled rejection |

### Data safety (no new way to lose or duplicate a notebook)

| Scenario | Finding |
|---|---|
| Two concurrent Reopens | Single flight at module level (`reopen.ts:23-49`). Test `welcomeSeed.test.ts:428`. |
| Reopen after a purge | Path 4 makes a new id. It never re-creates `WELCOME_NOTEBOOK_ID`, for which Drive may hold a purge marker. Test `:447`. |
| A throw mid-populate | The id is recorded first (`reopen.ts:121`) and the docs are released in `finally`. The copy stays tracked (`:461`). |
| Dead copies | `reopen.ts:76-84` drops trashed or purged copies from the tracking key only; the notebooks stay in the Trash. |
| A rejected `firstRun` import | `catch → null`, so compose lands on the Library and `BootFailureScreen` is never reached (`firstRunCompose.test.tsx:32`). I also probed the real app. Because B14's `vite:preloadError` listener calls `preventDefault()` (`src/main.tsx:24-27`), an aborted `firstRun-*.js` makes the import resolve `undefined` rather than reject. The call at `compose.ts:299-315` then throws inside its `try` and is caught. Result: URL `#/` (the Library), no page error. |
| A rejected `install` import | The unit test passes. In the real app the failed chunk resolves `undefined` and the `.then` callback throws an unhandled `TypeError`. No data is lost, but the theme choice of that session is not saved (m2). |
| Skip, then reload | Skip sets `onboarding.completed` and navigates to the library. E2E `onboarding.spec.ts:356` reloads and the overlay stays hidden. |
| A returning device | `firstRun` never loads (`firstRunCompose.test.tsx`). |
| Two tabs | The device store syncs through the `nen-device` BroadcastChannel. The seed is byte-identical (fixed ids, client id and timestamp), so two first-run tabs merge into one notebook. A truly simultaneous Reopen in two tabs is m10. |
| Settings over stored values | The SET-1 defaults E2E (`settings.spec.ts:175`) and the M3 and M5 unit cases pass. No code path writes defaults over stored values. |

### Ruling 19 (initial JS)

Measured with `node scripts/bundle-report.ts --head 066f22d --base bce4abe`. The rule matches `check:bundle`.

| Measure | Value |
|---|---|
| Library initial JS, D → head | 185.3 → 187.6 KB gz (189,786 → 192,143 B): **+2,357 B** (2.30 KB). The fixer reports +2.31 KB. |
| Editor route | 161.6 → 167.9 KB gz |
| B13 keys in `en.ts` | None (lever 1) |
| Experiment x1 | Drop the `installHint` re-export from `pwa/index.ts` and the `buildSeedBundle` re-export from `model/index.ts`, in a temporary copy: **−654 B**. The storage barrel cannot be dropped, because `createAppServices.ts:6` takes `requestPersistence` from it. |
| Experiment x2 | Move `writeThemeHint` out of the boot `hydrateTheme`: **−64 B** |
| B13's own share | 2,357 − 654 = **about 1,703 B**, or about 1,610 B if the fixer's 0.09 KB estimate for the storage hoist is also taken out. That is over the 1,024 B cap: a coordinator decision. |
| Merge-base delta (information) | Against `4447ad2`: 184.6 → 187.6 KB gz (**+3.08 KB**); editor 160.6 → 167.9 KB. The top modules are `installHint` +0.62, glue +0.61, compose +0.30, `sync/bootRedirect` +0.30, `sync/lazy` +0.27 (B11w's, carried by `a0c4ece`), seed +0.27, `applyTheme` +0.23 and `hydrateTheme` +0.20 KB. |

The levers, in the ruling's order:

1. Editor-only keys: done. No B13 key is in `en.ts`.
2. `persistTheme` and the device mirror into the `install` chunk: done (`install.ts:53`). Boot keeps `hydrateTheme`,
   as the ruling says. `hydrateTheme` already wrote the hint at `86718b6`. Moving that write too would save another
   64 B (n6).
3. `WELCOME_SEED_ID` into the onboarding chunk: done (`welcomeLayout.ts`). `seed.ts` keeps only
   `WELCOME_NOTEBOOK_ID` and the seed client id.
4. The compose glue: trimmed.
5. One rAF-pair helper (`afterTwoFrames`) in `applyTheme.ts`: done.

No feature was cut, and P1 slice B's saving is not counted.

The attribution is right in kind. B14's `installHint` is hoisted into the entry once the lazy `Sync.tsx` mounts
`InstallCoachMark` through the `pwa` barrel, and `buildSeedBundle` comes in the same way through the `model` barrel.
The size is too large, though. The fixer's 0.61 + 0.27 KB comes to 0.88 KB for these two (0.97 KB with storage),
but removing them saves 654 B. The per-module figures are "alone-gzip scaled to the chunk", and they overstate.
`storage/persistence` (+0.09 KB) is module granularity: `createAppServices` already takes `requestPersistence` from
that module. A deep import of `InstallCoachMark` from the lazy section might avoid most of the hoist, if the
import-boundary rules allow it; the ruling does not list that lever.

Not needed for first paint, and able to load later:

- The `install` chunk (2,328 B gz) loads on every boot (`compose.ts:276`). It statically imports
  `@/ui/strings/registerEditor` (`install.ts:5`), so the editor catalogue chunk (9.3 KB gz) is fetched after first
  paint even in a Library-only session (m3). In the Library-boot probe it sits beside `toolsState`,
  `fingerDrawTip`, `themePersistence` and `extensions`. The catalogue could load with the first tip instead.
- The hint write in the boot `hydrateTheme` (64 B, n6).
- The `data-theme-switching` suppression in `applyTheme.ts`, which runs only when the theme changes.

### WCAG 2.2 AA in B13's own UI

All computed from the token values and confirmed in the E2E where one exists.

- **Dark pill.** At rest and tapped it uses `--bg-surface` `#222129`. There is no `:active` rule, and the tap
  highlight is transparent (`global.css:35`, `theme.css:16`). On hover, inside `@media (hover: hover)`, it uses
  `--bg-hover` `#332e45` (`WelcomeOverlay.module.css:66-70`). Both are opaque. E2E `onboarding.spec.ts:167-205`
  checks alpha 1 and a contrast of at least 4.5:1.

  | Pill text contrast | At rest | Hovered |
  |---|---|---|
  | Dark | 14.48:1 | 11.80:1 |
  | Light | 17.60:1 | 15.93:1 |

- **Input borders (1.4.11).** `--border-control` at `Settings.module.css:319` and `:359`:

  | Theme | Border | Contrast against the three backgrounds |
  |---|---|---|
  | Light | `#8c85a3` | 3.50, 3.40, 3.28 |
  | Dark | `#7a748f` | 3.58, 3.21, 3.96 |

- **Other text.** Success text is 7.46:1 dark and 5.23:1 light. Secondary text is 7.43:1 and 7.56:1.
- **Targets.** The pill, Skip, the nav rows, the icon buttons and the inputs are all 44 pt.
- **Focus order and return.** Escape and Done each return focus to the gear (`settings.spec.ts:220`, Chromium and
  WebKit). Escape on the open panel returns focus to the pill (`WelcomeOverlay.tsx:187-192`). The keyboard-only run
  passes on both engines (`onboarding.spec.ts:356`).
- **Overlay at 320 pt.** The overlay's own controls are fully visible and 44 pt, and Settings is overflow-free and
  axe-clean at 320 (`settings.spec.ts:365`). My probe, on Chromium and WebKit with identical numbers, measured the
  closed overlay against the editor's focusable controls:

  | Viewport | Overlay | Page indicator ("1 of 3, page navigator") |
  |---|---|---|
  | 320×820 | {x8, y716, w304, h96}: two rows | {x20, y752, w89, h44}. **0 of 3,916** hit points reachable, focused or not; they are covered by the pill, the overlay bar between the rows (`pointer-events: auto`) and Skip. The screenshot still shows an 8 pt sliver of the indicator and its focus ring through the gap between the rows. |
  | 375×820 | One row | 1,219 of 3,916 (31 %) reachable on WebKit; 1,182 (30 %) on Chromium |
  | 507×1180 | No intersection | |

  This passes the AA criteria, narrowly:
  - 2.4.11 (AA) is met because the indicator is not entirely hidden. 2.4.12 (AAA) would fail.
  - 2.5.8 does not apply while a target is obscured by content shown by script, per W3C's Understanding 2.5.8
    (checked through a search summary).

  Touch users at those widths cannot reach the page navigator on the Welcome notebook until they skip or finish.
  Scrolling still works. That is m1.

### Commands and results (all after `. scripts/env.sh`, each with `timeout`)

| Command | Result |
|---|---|
| `git merge --ff-only 066f22d` | Fast-forward from `86718b6` |
| `npm run typecheck` | Pass |
| `npm run lint` | Exit 1, but only from my own untracked `dist-base-probe/` (the original review's `NEN_BASE` build): 2,675 errors in its 26 minified files and none in tracked files. Left in place, as the brief says. |
| `npx vitest run src/app/settings src/app/onboarding src/app/theme src/app/services/device/device.test.ts scripts/gen-licenses.test.ts scripts/catalogue-guards.test.ts src/ui/strings --maxWorkers=2` | 18 files, 87 tests passed. `src/app/theme` has no test files of its own. |
| `npm run build` | OK |
| `npm run check:dist` | Pass: 298 files, CSP OK |
| `npm run check:bundle` | Pass: initial 187.6 KB (limit 200), editor 167.9 KB (limit 250), precache 5.89 MB in 294 files |
| `npm run build:e2e` | Once, on the clean tree, after every source probe was restored |
| `settings.spec.ts`, chromium-landscape | **7/7 passed** (34.1 s) |
| `settings.spec.ts`, webkit-portrait (`nice -n 10`) | 6 passed, 1 failed. `settings.spec.ts:365` (`@layout`) hit "Test timeout of 120000ms exceeded" at `page.goto('#/settings/toolbar')` under load 43. Re-run alone: **1 passed (1.4 m)**. A lone load timeout, not a failure (m9). |
| `onboarding.spec.ts`, chromium-landscape | **4/4 passed** (25.1 s) |
| `onboarding.spec.ts`, webkit-portrait (`nice -n 10`) | **4/4 passed** (1.0 m) |
| `node scripts/bundle-report.ts --head 066f22d --base bce4abe` (and `--base 4447ad2`) | The numbers above. The "package.json differs" warnings are harmless. |
| x1 and x2 bundle experiments | In temporary copies under `/tmp`, never in the worktree |
| Vitest mutation proofs 1 to 7 and 9, and mutants 1 to 4 | As quoted, each restored with `git restore` |
| Spec R6 mutation (proof 8) | `settings.spec.ts:54`, chromium-landscape: failed as quoted, then restored |
| Spec placement mutation (proof 10) | `onboarding.spec.ts:96` (`-g "overlay clears masthead"`), chromium-landscape, against the same clean `dist-e2e`: failed as quoted, then restored |
| Scratch Playwright probes (`--config` outside the repo, `--workers=2`, WebKit under `nice -n 10`) | R6 blanked and control; 320, 375 and 507 overlay coverage; Library boot chunks; first run with the `firstRun` and `install` chunks aborted. All on Chromium; the R6 and coverage probes on WebKit too. |

The fixer's screenshots in `b13-settings/.shots/B13/` were inspected. My own probe screenshots (Chromium and WebKit,
320, 375 and 507, closed and focused) are in this re-check's scratch directory
(`~/.gemini/antigravity-cli/brain/c0ec6ac9-9004-4874-b8ed-ffa19e688590/scratch/shots/`). The fixer's coverage
(87.25 % lines, 69.42 % branches, ticket 163 at `d2e6a36`) is cited, not re-run.

### Findings by severity

Blockers: none. Majors: none.

Minors:

- **m1. The closed overlay covers B4's page indicator at 320 to about 466 pt.** Location:
  `src/app/onboarding/WelcomeOverlay.module.css:20-28`, the compact rule `bottom: 8px`.
  - The page navigator cannot be tapped on the Welcome notebook until Skip or completion: 0 % at 320, 30 % at 375.
  - 2.4.11 is met only by an 8 pt sliver.
  - Fix: offset the compact overlay above the indicator row, or move it to the top at compact widths. Ruling 2's
    boxes do not cover other chrome, so add the indicator to the E2E box check.
- **m2. A failed `install` chunk ends in an unhandled `TypeError`, and the theme choice of that session is not saved.**
  - Cause: B14's `vite:preloadError` listener calls `preventDefault()` (`src/main.tsx:24-27`), so a failed
    `import('./onboarding/install')` resolves `undefined`. `compose.ts:276-281` uses
    `.then(({ installOnboarding }) => …, () => undefined)`, and that rejection handler does not catch a throw inside
    the success callback.
  - Probe, with the chunk aborted: "TypeError: Cannot destructure property 'installOnboarding' of 'undefined' as it
    is undefined."
  - `persistTheme` is subscribed in the install chunk (`install.ts:53`), and `General.tsx:49-50` only sets the store.
    So a theme change made in that session applies but is not saved. B14's outdated banner shows. No notebook data
    is involved.
  - Fix: `.then((m) => { if (!disposed && m) stop = m.installOnboarding(…); }).catch(() => undefined)`, plus a test
    with an import that resolves `undefined`. The ruling 10 test only mocks a rejection (`firstRunCompose.test.tsx:78`).
    The `firstRun` path is safe in the same case.
- **m3. The editor catalogue (9.3 KB gz) is fetched on every boot after first paint, Library-only sessions
  included.** The cause is the static import at `src/app/onboarding/install.ts:5`. Load it with the first tip, or
  where the tip renders.
- **m4. The ruling 19 attribution overstates the barrel hoist.** I measured 654 B against the 0.88 KB claimed for the
  pwa and model barrels. B13's own share is about 1.6 to 1.7 KB, which is over the cap: a coordinator decision.
  Location: `docs/notes/B13.md:176-177`.
- **m5. A rejected Help Reopen is unhandled and unannounced.** `src/app/settings/sections/Help.tsx:25` uses
  `void reopenWelcome(…).finally(…)`. Add a `catch` that announces it, as the Sync handlers do.
- **m6. The parity buttons' negative paths are untested.** Own mutant 1 survives (`WelcomeOverlay.tsx:387`). The ex3
  and ex4 negative paths and "ex5 done only if the zoom rose" have no failing case either.
- **m7. There is no left-hand (`.containerLeft`) E2E box check.** Location: `e2e/b13/onboarding.spec.ts:110-158`.
  The unit tests cover the class only.
- **m8. At 320×820 the toolbar capsule covers the Welcome masthead title.** The seed's top reserve
  (`welcomeLayout.ts`) does not scale with the fit zoom. Ruling 2 covers only the overlay.
- **m9. The WebKit `@layout` test runs close to its timeout.** `e2e/b13/settings.spec.ts:365` takes 1.4 min alone
  against a 120 s limit and timed out once under load. Split it, or mark it `test.slow()`.
- **m10. A truly simultaneous Reopen in two tabs can create two Welcome copies.** The single flight is per tab, as
  ruling 7 asks, and the tracking key is last-writer-wins, so one copy goes untracked. Nothing is lost. This is from
  code reading; I did not reproduce it.
- **m11. The ex5 grace window deviates from ruling 4.** `WelcomeOverlay.tsx:335-343` (`d2e6a36`) keeps the pinch
  start for 400 ms after both fingers lift. Ruling 4 says "before both fingers lift". A re-fit that raises the zoom
  inside that window, such as a rotation right after a small in-zone pinch, could tick ex5. The fix round section
  describes the change but the Deviations section does not list it.

Nits:

- **n1.** The negative half of merge-first item 3's proof does not reproduce. `src/app/settings/defaults.ts:13` imports
  `@/features/templates`, which reaches `thumbnails` and then `registerEditor`. So removing
  `settings/index.tsx:1-2` still passes guard 5 (22/22). The import is redundant today but harmless.
- **n2.** A stray `// B4` comment on the `showToast` import at `src/app/editor/installs.ts:3`.
- **n3.** `type PuckCornerSetting` is declared between imports at `src/app/editor/tools/settings/index.tsx:25`.
- **n4.** At 320 the open panel overlaps the toolbar. The user opened it, and it collapses on a canvas tap.
- **n5.** `docs/notes/B13.md` keeps the original "Bundle numbers" block (198.8 KB) beside the fix-round numbers.
- **n6.** `hydrateTheme.ts:39` still writes the hint at boot, 64 B that could move to the install chunk. Lever 2 is
  applied as worded.

### Follow-ups for KNOWN_ISSUES

All of m1 to m11 and n1 to n6 above, with m1, m2 and m3 first. Also:

- the undefined tokens outside B13 and a repo-wide token guard (D4);
- the typo recording and the dashed zones;
- the last-section restore (U1, B9);
- a Welcome display date from install time (B9);
- the shared `registerStrings()` collision guard (P1);
- B13's initial-JS share over the cap, if the coordinator accepts it.

### Unverified

- On an iPad (no device here):
  - theme boot in a standalone web app, with the `theme-color` status bar;
  - Apple Pencil on the Test Pad and in the exercises;
  - VoiceOver names and order;
  - sticky hover on the dark pill;
  - the software keyboard and `tipShortcuts`.
- The two-tab Reopen race (m10, from code reading).
- Whether the R6 route also sees the hint without `serviceWorkers: 'block'` (I blocked the SW so that the route sees
  the request).
- The per-merge typecheck and guard runs, and the coverage numbers (both the note's claims).
- The W3C 2.5.8 wording on obscured targets (read through a search summary, not the page itself).
