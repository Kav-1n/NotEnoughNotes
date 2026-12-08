# B13-fix — coordinator rulings on the B13 review (2026-12-08)

Review: `docs/notes/B13-review.md` (`86718b6` on `Kav-1n/b13-review`), by claude-opus-5-5, of B13 at `af5853e` and
its remerges. Verdict FIX NEEDED: 0 blockers, 8 majors (issues 1 to 8), 12 minors (9 to 20) and 6 nits (21 to 26).
The coordinator accepts every issue, with the rulings below. Aim to make this the only round: after the re-check,
findings below major go to `docs/KNOWN_ISSUES.md`.

The fixer is gemini-4-neon, the B13 builder, in its worktree on `Kav-1n/b13-settings` (port 5892); claude-opus-5-5
re-checks in `b13-review` (port 5924). Paths: B13's allowed paths (`docs/task-specs/B13.md`), the deviations the
review accepts (`src/test/services.ts` and `device.test.ts` for B13's keys, the `compose.ts` blocks), the B13 regions
of `e2e/support/test.ts`, and `editor.ts` and `editorIcons.ts` for B13's own keys and icons only. Order: merge first,
ruling 1, the seed changes (2, 3, 20) before the checksum (8), the rest, and ruling 19 last.

## Merge first

1. Queue no full CI: the merge train that takes B13 is its merge CI.
2. Merge these commits, not the branches, in this order, one merge commit each:
   1. `86718b6` (`Kav-1n/b13-review`, the review note): clean.
   2. `0c13940`, the integration head (merge trains 2 to 4: P1 stage 1 and slice A with `src/ui/strings/editor.ts`,
      `src/ui/icons/editorIcons.ts` and `scripts/catalogue-guards.test.ts`; B3-fix3 and -fix4; T1's E2E hardening;
      the 15 s expect timeout; B14p). Only `editor.ts` conflicts (B4's region against B14p's): keep both.
   3. B4 `c194fff` (`Kav-1n/b4-pages`, re-check 2 PASS; the commit train 5 carries): clean.
   4. B12 `e68f6fb` (its fix round; the commit train 6 carries): only `editor.ts` conflicts, since B12 moved its
      `shortcuts.*`, `hud.*` and `editor.*` keys into a `// region B12` block. Keep every region exactly once.
   5. B11w `a0c4ece` (`Kav-1n/b11w-review`, re-check PASS): clean.
3. The Test Pad needs no new import. Step 2.4 moves `editor.scribbleEraseLabel` (`src/app/keyboard/testPad.ts:279`)
   and the `hud.*` keys of `GestureTestPad.tsx` into `editor.ts`. The Gestures chunk loads only through the Settings
   screen chunk, whose entry already imports `registerEditor` (`src/app/settings/index.tsx:1`), and guard 5 counts
   that for its children. Keep the import first in `index.tsx`, with a one-line comment that the sections' editor-only
   keys need it (the Test Pad, B3's dock settings). Move no key back to core and the import into no section. Proof:
   guard 5 passes after step 2.4 and flags the Gestures chunk without that import.
4. After each merge: `npm run typecheck`, and Vitest on `scripts/catalogue-guards.test.ts` and `src/ui/strings`.
5. Before the final checks, merge what the coordinator names, keeping both sides' behaviour in every conflict:
   - Trains 5 (B4, B6) and 6 (P1 slice B, B12) once they land: the integration branch. A dry run against train 6
     (`8e0b9ed`) conflicts in `src/app/editor/installs.ts` (keep one `showToast` import and B6's
     `ImagesOverlayFill`), `device.test.ts` (the train's `FILLED_OWNER_BLOCKS` plus `'B13'`) and `editor.ts` (each
     region once; a plain union duplicates B14p's). Slice B's guard keeps `purge.ts`, `blobGc.ts` and
     `exportNotebook.ts` out of the library entry; B13 imports none of them; keep it so.
   - A later B12 commit if the coordinator names one (the branch is at `988ecac` now: an integration merge and
     B14p's lifted E2E cases), and B11w's final commit.

## Rulings

1. **Issue 1 major, 17 undefined tokens.** Map each to an existing token in `src/design/tokens.css`; add none (D4
   restyles later). `--weight-*` → `--font-weight-*`; `--text-title-size/line` → `--text-title1-size/-lh`;
   `--text-section-size/line` → `--text-title2-size/-lh`; `--text-body-line` and `--text-caption-line` →
   `--text-body-lh` and `--text-caption-lh`; `--accent-soft` → `--accent-subtle`; `--accent-text` → `--text-accent`;
   `--bg-surface-hover` → `--bg-hover` (opaque in both themes); `--status-success-border` and `-text` →
   `--status-success`; `--status-danger-text` → `--status-danger`; `--border-default` → `--border-control` on inputs
   (WCAG 1.4.11) and `--border-subtle` on the Test Pad surface; `--font-mono` → `--font-note-mono`.
   - A Vitest guard (`src/app/settings/tokens.guard.test.ts`): every `var(--x)` in the CSS of `src/app/settings/**`
     and `src/app/onboarding/**` is defined in `tokens.css` or in the same file.
   - Computed-style E2E, each value equal to the token read on `:root`: the Settings title and a section heading
     (size, weight), the active nav row (background, text), a done exercise row (border, icon). In dark, the
     progress pill hovered (`@media (hover: hover)`) and after a tap on webkit-portrait: background alpha 1, text
     contrast at least 4.5:1.
2. **Issue 2 major, the overlay covers the page.** Keep the offset below the editor chrome (top 20 pt sits on the
   toolbar) and declare it in the note's Deviations.
   - At initial fit the closed overlay (pill and Skip) intersects neither the masthead nor any zone at 320×820,
     820×1180 and 1180×820, for both hands (`.containerLeft`): adjust the seed layout (`welcomeLayout.ts`) and, at
     compact widths, the overlay's own placement; move no other feature's chrome.
   - The open panel collapses on the first canvas pointerdown outside it (that stroke still draws), on Escape (focus
     to the pill) and on a pill tap.
   - E2E: the box checks at the three sizes; with the panel open, a pen stroke on the visible part of the ex1 zone
     collapses the panel and draws.
3. **Issue 3 major, the zones and the typo.** Build each zone border, and the ex4 circle guide from its ellipse fit,
   with `shapeSamples(fit, raw)` from `@/ink` (`src/ink/shapes/index.ts:981`), e.g. a zone's rectangle fit
   `{ kind: SHAPE_KIND.rectangle, params: [cx, cy, w, h, 0] }`: exact corners, samples at most 2 pt apart, `shape`
   set. Keep `#BCA5F2FF`, width 1.5 and `dashed: true`. The renderer draws neither dashes nor fits yet, so the zones
   stay solid until it does; draw no fake per-dash strokes. Unit: each fit equals its `WELCOME_LAYOUT` rectangle and
   every sample lies on its edges within 0.01 pt. The typo: write no letterforms (owner glyph rule); keep its strokes
   behind one exported constant so the word Kavin records drops in with no code change.
4. **Issue 4 major, ex5 on rotation.** Ex5 completes only on a two-finger pinch whose centroid at the second
   finger-down lies in page 3's `ex5Zone` and that raises the zoom to at least 1.25 times the zoom of that moment
   before both fingers lift, or on its parity button (ruling 5). B12 emits no pinch event: watch the pointers with
   passive capture-phase listeners on the canvas host. A rotation or resize re-fit, ⌘0, zooming out and a pinch
   outside the zone never count. Unit cases for each. E2E: open Welcome at 1180×820 and resize to 820×1180: still
   "0 of 5"; `fingerPinch` (`e2e/support/fingers.ts`) in the zone ticks ex5.
5. **Issue 5 major, parity buttons that pretend.** Each button does the real thing and ticks only on its effect:
   ex2 invokes `history.undo`, done only if `invoke` returns true, else it announces `onboarding.ex2Hint`; ex3
   deletes the seeded typo strokes as one undoable step (select them, then `edit.delete`,
   `src/engine/selection/extension.ts:103`), done when they are gone, else it announces `onboarding.ex3Hint`; ex4
   invokes `tool.select:shape` (`src/engine/tools/index.ts:341`), done only if true; ex5 invokes `view.zoomIn`, done
   only if true and the zoom rose. Tests use the real registry and engine extensions, so a wrong id fails, replacing
   the fake registry of `WelcomeOverlay.test.tsx:171,207`; the keyboard order ex3, ex2 (its Undo restores the typo;
   ex3 stays done), ex4, ex5 completes four of five.
6. **Issue 6 major, three tips never fire.** In `installOnboarding`: a tap on the toolbar's Undo button
   (`[data-item-id="undo"]`, `src/ui/toolbar/ToolbarCapsule.tsx:131`) calls `recordUndoTap`; a tool the user picks
   on the toolbar, in the radial menu or by shortcut calls `recordToolSwitch` (a change on the engine's `tool` topic
   that follows such an input). Transient tools (`isTransientToolId`), the eraser's auto-return, the Welcome parity
   buttons and the tool restored on notebook open never count. Listeners go on dispose. Tests drive the real
   toolbar, registry and engine: three Undo taps show `tipUndo` once; picks A, B, A, B show `tipPreviousTool`; three
   distinct picks show `tipRadial`; an auto-return or a laser hold counts nothing.
7. **Issue 7 major, Reopen double tap.** One module-level in-flight promise in `reopenWelcome`; the Help button is
   `aria-disabled` and ignores taps while it runs (`Help.tsx:22`). Record the copy's id before populating it (or
   create and record in one transaction) and append (`[...live, newId]`, `reopen.ts:117`). Tests: two concurrent
   calls after a purge leave one tracked notebook; a throw mid-populate leaves the copy tracked or absent; a second
   tap on Help does nothing.
8. **Issue 8 major, the safety tests.**
   - R6: an init script records `data-theme` and the `<html>` background in the first `requestAnimationFrame`;
     assert `"dark"` and `rgb(25, 24, 32)` (stored Dark, OS light, reload) on chromium-landscape and webkit-portrait.
     It must fail with `theme-hint.js` blanked through `context.route`.
   - Checksum: pin a SHA-256 of the seed bundle bytes in `welcomeSeed.test.ts`, taken after rulings 2, 3 and 20,
     with the comment "if this changes, bump `WELCOME_SEED_ID`". The seed never shipped, so no bump now.
   - M3: every op of the path-4 copy is `local: true, userEdit: true` with the local origin, and the outbox would
     push it. M5: production-path cases with `startHash` `'#/settings'` and `'#/n/x'` navigate nowhere. M11: a tip
     queued, tips turned off, then idle shows nothing; a contact 150 ms before idle shows nothing either.
   - `[ONB-2]`: a second trigger shows nothing; no tip while a pen contact is held; none with the switch off.
   - `[ONB-1]`: all five exercises by synthetic input (`drawPenStroke` from `e2e/support/pen.ts` for ex1, ex3 and
     ex4; a two-finger `fingerTap` and `fingerPinch` for ex2 and ex5), and a keyboard-only run of ex2 to ex5.
   - `[SET-1]`: defaults set in Settings are used by a notebook from B9's create sheet and by a Quick note.
   - axe, light and dark, on the opened licences viewer and at 320 and 507; `@layout` at every width in portrait as
     well (`settings.spec.ts:236` runs all at height 820).
9. **Minor 9, `settings.lastSection`.** The coordinator amends B13.md:138 and :353: Settings opens on the route's
   section, the gear on General. Delete the restore (`SettingsScreen.tsx:44-58`), its writes and the key (`keys.ts`,
   `src/test/services.ts`, `device.test.ts`). Test: `#/settings` opens General.
10. **Minor 10, the first-run hook.** Keep it in compose and awaited: it runs after `router.start()` and before
    compose resolves, so a first run's first frame is Welcome; the review's fire-and-forget would paint the Library
    and then jump. Start `import('./onboarding/firstRun')` as soon as `loadDevice` reports a first run
    (`compose.ts:90`), with its `.catch` there, so it loads beside the awaited sync chunk (`compose.ts:219`), and
    await it at the hook. A failed import or a throwing `maybeAutoOpenWelcome` stays on the Library and never
    reaches `BootFailureScreen` (`boot.tsx:235`); the `install` import (`compose.ts:226`) gets a `.catch`. One
    `// region B13 first run` around the hook, `// B13` on the other B13 lines. Tests in `src/app/onboarding/`,
    composing as `src/app/services/services.test.tsx` does: the import rejects → compose resolves on the Library;
    the install import rejects → no unhandled rejection; a returning device never loads `firstRun`.
11. **Minor 11, Skip.** `router.navigate({ kind: 'library' })` (`WelcomeOverlay.tsx:187`). The overlay shows only
    while `onboarding.completed` is false; Reopen clears it. At 5 of 5 the CTA reads "Start writing" (a new
    onboarding catalogue key with its `// src:` line). E2E: Skip, reload, open Welcome from the Library: no overlay;
    Reopen from Help: overlay.
12. **Minor 12, ex1.** Ex1 is done by a new stroke from a writing tool (not the eraser, lasso or Shapes, not seed)
    that intersects `ex1Zone`, found after a history change with `hit.strokesInRect` (there is no stroke-commit
    event). `pressureSeen` comes from that stroke's pen samples. Unit: a lasso move, a toolbar shape and a pen tap on
    the toolbar do not count; a finger stroke completes ex1 with `pressureSeen` false; a pen stroke sets it.
13. **Minor 13, About.** The icon `src` is `` `${import.meta.env.BASE_URL}icons/icon-192.png` `` (`About.tsx:56`,
    unit with `vi.stubEnv`); a rejected licences `import()` (`About.tsx:33`) shows an error and Retry (unit: reject,
    then Retry loads); hide `::-webkit-search-cancel-button`, so one clear button shows.
14. **Minor 14, Sync.** Both handlers (`Sync.tsx:74-104`) already clear busy in `finally`; add a `catch` that
    announces the error. Type the toast through `tSettings` without the cast (`Sync.tsx:87`). One Sync-link
    registration, through the router: move the `install` import below the router's creation, pass the router in
    (replacing `src/app/onboarding/install.ts:58-60`) and delete the module-flag one (`SettingsScreen.tsx:118-125`).
    Tests: each rejection is announced; the popover link opens `#/settings/sync` before Settings has ever mounted.
15. **Minor 15, Escape.** Escape runs Done at every width unless the event is `defaultPrevented` or an overlay is
    open (`getOverlayStack()`, `src/ui/overlays/overlayStack.ts:52`). E2E at 1180×820: Escape and Done each close
    Settings and focus returns to the gear.
16. **Minor 16, Test Pad.** `role="group"` with a label distinct from the chip list's; an Undo toast after "Reset
    gestures to defaults" that restores the previous values; create the session in the effect
    (`Gestures.tsx:41-55`). Tests: Undo restores; the pad works under `<StrictMode>`.
17. **Minor 17, the tips queue.** A head tip blocked by Focus mode no longer holds back allowed tips
    (`tips.ts:148-151`); keydown from an editable target is ignored (`isComposing` already is). Unit cases for both.
18. **Minor 18, lazy catalogues.** A B13-local test: the settings and onboarding catalogues share no key with `en.ts`,
    `editor.ts` or each other, and every key has its `// src:` line.
19. **Minor 19, initial JS.** The cap is B13's own share: +1.0 KB (1,024 B) gz with `check:bundle`'s rule, from
    `node scripts/bundle-report.ts --base <D>`. While B4, B12 and B11w are off integration, the merge base would
    charge their bytes to B13 (about +6 KB by their notes), so D is a dependency-only merge (the integration commit
    you merged last with the same B4, B12 and B11w commits, without B13), built and named by the coordinator as
    `85f045e` was for B4; ask for it, do not build one. Once all three are on integration, D is the merge base
    (`_feature-common.md:44`).
    - Levers, in order: B13's editor-only keys and icons to the editor catalogues (B13 adds none to `en.ts` today;
      confirm with the report); then lazy loading of what first paint does not need: `persistTheme` and the device
      mirror into the `install` chunk (boot keeps `hydrateTheme`), `WELCOME_SEED_ID` into the onboarding chunk (R2
      keeps `WELCOME_NOTEBOOK_ID` and the seed client id in `seed.ts`), the compose glue, and one rAF-pair helper in
      `applyTheme.ts`. Cut no feature for bytes; if still over, stop and give the attribution. P1 slice B's saving
      never counts.
    - In the note: head, D, delta and attribution, and the merge-base delta for information.
20. **Minor 20, seed details.** `WELCOME_SEED_CREATED_AT.ms` (`welcomeLayout.ts:55`) becomes `1_796_688_000_000`
    (2026-12-08T00:00Z). The seed stays byte-identical, so install time cannot enter it. The masthead
    (`welcomeContent.ts:222-234`) becomes two items: `brand.name` at title size, and `brand.subtitle` smaller in
    `#565169` (light `--text-secondary`; seed content has no theme). Unit: both items and their styles.
21. **Nits 21 to 26.** 21: drop the "APPEARANCE" header over the "Appearance" row. 22: "Focus puck corner" uses the
    segmented control, as "Default dock" does. 23: `aria-controls` only while the panel is rendered
    (`WelcomeOverlay.tsx:218`). 24: drop the cast at `SettingsScreen.tsx:168`. 25: bring `e2e/support/test.ts:64`
    inside a B13 region; the three region pairs may stay. 26: correct the note's counts and add Deviations (overlay
    offset, lazy catalogues, the R4 compose blocks, `services.ts`, `device.test.ts`, the `registerEditor` import in
    `settings/index.tsx`, the removed last-section restore).

## Coordinator decisions

- Existing tokens only; D4 restyles. Undefined tokens outside B13 (B3 `src/app/editor/tools/ui/ToolsUi.module.css`,
  B9 `src/app/library/smartViews/SmartViews.module.css`, B5 `src/features/text/text.module.css` and
  `ui/FormatBar.module.css`) and a repo-wide token guard go to `KNOWN_ISSUES.md` for D4.
- No drawn glyphs or new icons without Kavin's real-size sheet. The typo word waits for Kavin's recording, and dashed
  zones for renderer support (an engine follow-up); both go to `KNOWN_ISSUES.md`.
- The ONB-1 E2E opt-out stays: every spec except `[ONB-1]` starts as a returning device. It is read only in
  `MODE === 'e2e'` branches and is absent from `dist/`.
- To `KNOWN_ISSUES.md`: the last-section restore (a U1 and B9 change), a Welcome display date from install time
  (B9), and a shared guard for every `registerStrings()` caller with a dev-mode collision throw in
  `src/ui/strings/t.ts` (P1).
- Bundle base D (ruling 19): once train 6 is on integration, the coordinator names that integration head for step 5
  and builds D from it plus `a0c4ece`. B13.md:138 and :353 are amended for ruling 9.
- B13 already carries 51 B11w commits (`a0c4ece` after step 2.5), so B13 lands in the sync train (B11 and B11w) or a
  later one. B12's `988ecac` (B14p's lifted E2E cases and B12's note) is not a change B13 needs; train 7 brings it.
- Owners: dashed zones go to the engine (B1b's owner) after feature-complete; the typo word waits for Kavin's
  recording (asked with the next owner batch), then B13's owner wires it.
- At the B13 merge the coordinator records in `KNOWN_ISSUES.md` the review's unverified device checks (theme boot in
  a standalone iPad web app with the `theme-color` status bar; Apple Pencil on the Test Pad and in the exercises;
  VoiceOver names and order; sticky hover on the dark pill; the software keyboard and `tipShortcuts`) and anything
  below major from the re-check.

## Done means

- Merge first and rulings 1 to 21 are done, each with its test. The note shows the new checks failing without their
  fixes: the token guard and the pill contrast, the overlay boxes, the zone fit, rotation, the `shapes` id, the tip
  wiring, the double tap, R6 with the blanked hint, the checksum, M3, M5 and M11.
- While building, `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`; `npm run build:e2e`
  after source changes, before a single-spec run.
- Green before worker_done:
  - `npm run typecheck` and `npm run lint`;
  - Vitest at `--maxWorkers=2` on `src/app/settings`, `src/app/onboarding`, `src/app/theme`,
    `src/app/services/device/device.test.ts`, `scripts/gen-licenses.test.ts`, `scripts/catalogue-guards.test.ts`,
    `src/ui/strings` (with `docs/design/ia.md` §8 parity if `en.ts` changes) and any other test the round touches;
  - `npm run build`, `check:bundle` (ruling 19) and `check:dist`;
  - single-spec Playwright at `--workers=2`: `e2e/b13/settings.spec.ts`, then `e2e/b13/onboarding.spec.ts`, each on
    `chromium-landscape` and `webkit-portrait` (WebKit under `nice -n 10`).
- Coverage: commit, then one ticket, and edit nothing while it waits or runs:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5892 -r "$PWD" -c 'timeout 900 npx vitest
  run --maxWorkers=2 --coverage --coverage.include="src/app/settings/**" --coverage.include="src/app/onboarding/**"
  --coverage.include="src/app/theme/**" src/app/settings src/app/onboarding src/app/theme'` (one line). Each row
  (onboarding, settings, settings/sections, theme) meets the `src/app/**` gate, 60 % lines and 50 % branches; add
  unit coverage for `onboarding/install.ts`, `sections/Gestures.tsx` and Help's Reopen. Record the numbers and head.
- Shots in `.shots/B13/` (`NEN_TASK=B13`), light and dark: General, Toolbar, and About with licences at 1024; the
  overlay closed and open at 320×820, 820×1180 and 1180×820; the dark pill hovered and tapped (WebKit); the zones
  and the typo; the Test Pad. Inspect them and list them in the note. Do not commit them.
- A "Fix round (2026-12-08)" section in `docs/notes/B13.md`: the merges and rulings with commits, the commands with
  results, the failure proofs, and the bundle and coverage numbers beside the review's. Commit with clear messages on
  `Kav-1n/b13-settings`, do not push, then send worker_done with the head.
