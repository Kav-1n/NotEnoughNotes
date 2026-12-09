VERDICT: FIX NEEDED (0 blocker, 1 major, 2 minor, 2 nit)

# Review: T12 Elements card menu landmark fix (`d4d-contrast:427`)

- **Reviewer:** claude-opus-5-5 (Claude Opus 5.5), Orca task `task_36747866e82a`
- **Builder:** Neon. **Date:** 2026-12-09 (UTC), 23:02–23:20.
- **Change range:** `bb9e71b..0ef6cc4` on `Kav-1n/t12-menu-landmark` (`a53ea70` fix, `01e98ee` test, `0ef6cc4` note).
- **Contract:** the brief's six checks (fix, audit, behaviour unchanged, tests, runs, scope and merge).
- **Scope of this review:** docs only. Probes, mutants and base builds ran in `/tmp/t12r-*` copies (deleted).

## Summary

The Elements card menu fix works and changes nothing else. At 320, 375 and 506 pt (Sheet) and at 507 and
1024 pt (Popover) the menu sits inside the named `region "Additional options"`, its name is announced once, axe is
clean, and placement, focus, keyboard, outside tap, containing blocks, stacking and screenshots are identical to
base `bb9e71b`. The new unit test fails at base and passes at head, and undoing the fix is caught by the unit test
and by `d4d-contrast.spec.ts:427`.

The second change, in `PageNavigator.tsx`, fixes a real axe `region` violation (base fails it at 1024, 506 and
320 pt). But at Sheet widths (< 744 pt) it moves the page menu into the modal Sheet, so the menu now paints
**under** toasts (M1). No test covers the PageNavigator change (m1).

## Findings

### Major

**M1. At Sheet widths the PageNavigator page menu now paints under toasts, so a toast hides a menu row.**

- **File:line:** `src/features/templates/ui/PageNavigator.tsx:763–766` (`aria-modal` branch picks the Sheet
  dialog) and `:1364` (portal). The stacking comes from `src/ui/overlays/Overlays.module.css:1–7`: `.scrim` is
  `position: fixed; z-index: var(--z-sheet)` (60), which makes it a stacking context. Also involved:
  `src/features/templates/ui/Pages.module.css:396–398` (`.inlineMenuPopover` z-index `--z-modal`, 80) and
  `Overlays.module.css:381–395` (`.toast` fixed, z-index `--z-toast`, 70). Token values are in
  `src/design/tokens.css:221–224`.
- **What is wrong:** at base the menu is a child of `body` with z-index 80, so it paints above toasts (70). At head,
  below 744 pt, it is a child of `.sheet`, inside `.scrim`'s stacking context (60). It now paints below any toast.
  The brief requires "the menu still stacks above the sheet, popover, toasts and HUD". The Elements card menu
  keeps its base stacking; the PageNavigator page menu does not.
- **Evidence:**
  - Probe `t12r-toast.spec.ts`, WebKit at DPR 2, 320×800. It saves an element, so the "Saved "Element 1" to
    Elements · Rename" toast shows, then opens Page navigator → "Actions for page 1". The toast is at
    `20,666,280×58`, z 70, fixed.
    - Head: the `elementFromPoint` hit at the centre of "Clear page" (row top 680) is
      `COVERED by span._toastMessage_irhs4_430`.
    - Base: the same row hits `self`. The other nine rows hit `self` in both.
  - Shots: `.shots/T12-menu-landmark-review/head-pages-toast-320-light.png` against
    `base-pages-toast-320-light.png`. At head the toast and its **Rename** button cover "Clear page", so a tap
    meant for Clear page lands on the toast. At base the menu covers the toast. At 506×1180 the toast (y 1046)
    is below the menu, so those shots match.
  - Ancestors at head, 320 pt: `.inlineMenuPopover` (fixed, z 80) → `.sheet[role=dialog][aria-modal=true]`
    (overflow hidden) → `.scrim` (fixed, z **60**) → `region "Additional options"` → … At base:
    `.inlineMenuPopover` (fixed, z 80) → `body`.
- **Context:** at base the Elements card menu already behaves like this at Sheet widths, because base already
  portals it into the modal Sheet. That is why `b3e-elements.spec.ts:730` fails at `:802` at base too (below), and
  why train-12 `89acd71` added a toast wait. The PageNavigator menu now has the same known issue.
- **Suggested fix (pick one):**
  - (a) Keep the menu inside the modal Sheet, which helps assistive technology. Then keep toasts from covering an
    open sheet menu: place the menu clear of the toast, hide or delay toasts while a sheet menu is open, or render
    the toast host above the sheet's contents. Covering the Elements menu with the same change closes the known
    issue for both menus.
  - (b) If the coordinator accepts this as the existing known issue ("action toast over the card menu at 320 pt"),
    widen that issue to the PageNavigator page menu. M1 then becomes minor and the verdict becomes PASS.

### Minor

**m1. Nothing tests the PageNavigator change. A mutant that undoes it passes every test.**

- **File:line:** `src/features/templates/ui/PageNavigator.tsx:1364`.
- **Evidence:**
  - Mutant in `/tmp/t12r-mut`: line 1364 back to `document.body,`, ElementsPopover restored to head.
    `npx vitest run src/features/templates/ui --maxWorkers=1` gives **3 files, 11 tests passed**.
  - No e2e opens "Actions for page n" under axe. `b4-pages.spec.ts:810,816` run axe with the navigator open but
    no page menu, and `b7-pdf.spec.ts:1223,1228` do not open it.
  - The probe shows that base fails axe `region[moderate] ._inlineMenuPopover_rnctv_396` at 1024, 506 and
    320 pt, and head passes at all three.
- **Suggested fix:** add a unit test like the Elements one. In drawer mode the menu should be inside the named
  region; in Sheet mode inside the modal dialog. Or add an `expectNoAxeViolations` step with the page menu open,
  for example in `b4-pages.spec.ts` or next to the Elements step in `d4d-contrast.spec.ts:507–520`.

**m2. The selector is wider than "landmark", and when nothing matches it silently falls back to `body`.**

- **File:line:** `src/app/editor/elements/ElementsPopover.tsx:744–746`, `PageNavigator.tsx:766`, and the fallback
  at `ElementsPopover.tsx:833` and `PageNavigator.tsx:1364`.
- **What is wrong:** the brief asked about three cases.
  - `closest('[role="region"], main, aside, nav, header, footer')` also matches a `header` or `footer` inside
    `article`, `aside`, `main`, `nav` or `section`, where it is not a banner or contentinfo landmark.
  - It also matches a `[role="region"]` with no name, which is not a landmark.
  - With no match, `portalTarget` is `null` and the menu goes to `document.body`, which brings back the axe
    `region` failure. There is no warning.
  - The same expression is copied into two files.
- **Evidence (no live bug today):** the probe's portal targets show that every real trigger reaches the named
  OverlayRegion or the modal Sheet first:
  - Elements at 507 and 1024 pt and Page navigator at 1024 pt → `div[role=region][aria-label="Additional options"]`;
  - Sheet widths → the `aria-modal="true"` dialog;
  - no `header`, `footer`, `nav`, `aside` or `main` sits between them.
  - `OverlayRegion` (`src/app/editor/EditorScreen.tsx:34–69`) sets `role` only while it has children. It has
    children whenever the popover or sheet that holds the trigger is open, so `closest` cannot miss it.
  - This is a risk for future layouts, for example a card header made a `<header>`.
- **Suggested fix:** move this into one shared `closestLandmark(el)` helper. It should skip unnamed regions and
  `header`/`footer` inside sectioning content, and warn in dev when it falls back to `body`.

### Nit

**n1. The unit test uses a hand-made landmark, not the real `OverlayRegion`.**

- **File:line:** `src/app/editor/elements/elements.test.tsx:1442–1485` wraps the popover in
  `<div role="region" aria-label="Additional options">`.
- **What is wrong:** the real region's `role` and name depend on `hasContent` (`EditorScreen.tsx:34–69`).
- **Mitigation:** the real region is covered by `d4d-contrast.spec.ts:427` at 1180 and 820 pt, and by this probe at
  all five widths. The test also does not cover Sheet mode, which is unchanged.

**n2. The hand-off note has stale details.**

- **File:line:** `docs/notes/T12-menu-landmark.md:18,23,31–33`.
- **Line numbers:**
  - `ElementsPopover.tsx:811` → `:815`;
  - `PageNavigator.tsx:1309` → `:1317`;
  - "1356" → `:1364`;
  - "313–319" → `:318`;
  - "754–780" → `:757–779`.
- **NotificationsRegion:** the note says it portals into `<div role="region" aria-label="Notifications">`. It is
  `<section aria-label="Notifications">` (`NotificationsRegion.tsx:111`), the same landmark.
- **"Unchanged interaction semantics":** this claim (line 23) leaves out M1.
- **ContextMenu count:** the note says 10 sites; there are 12 render sites (MoreMenu ×2, Gallery ×2), and the table
  covers all of them.

## The six checks

| # | Check | Result |
|---|---|---|
| 1 | Fix: inside a landmark in every mode, name once, header/footer and no-match | **Pass for Elements.** All 5 widths are in `region "Additional options"`. `menuCount` is 1 and no region or group repeats the menu name. axe is clean. The trigger button shares the menu's name, as at base. For header/footer and no-match, see m2. |
| 2 | Audit of body-portaled menus and `createPortal` | **Pass.** There are 4 `createPortal` calls (`EditorScreen:441`, `ElementsPopover:815`, `PageNavigator:1317`, `NotificationsRegion:140`), matching the note. 12 `<ContextMenu>` sites are all inline except the two fixed ones. Other `document.body` uses: hidden temporary probes (`ZoomBoxPane.tsx:82,98`, `display: none`, removed at once), a temporary input or anchor (`platform/web.ts:364,403`, `sync/sp1/index.ts:140`), a MutationObserver root (`audio/fills.tsx:151`), and an e2e-only host (`pwa/e2e.ts:75`). axe found no `region` violation in any probed state at head. |
| 3 | Behaviour unchanged | **Elements: pass.** Placement, Escape and focus, outside tap, keyboard order, containing blocks, stacking and all 8 shot pairs are identical to base. **PageNavigator: placement, Escape and focus match base, and the 3 shots are identical, but stacking against toasts changed at Sheet widths (M1).** |
| 4 | Tests: fail-first and mutant | **Pass for Elements.** Fails at base (`:1470`), passes at head (25/25). The Elements mutant is caught by the unit test and by `d4d:427`. The PageNavigator mutant survives (m1). |
| 5 | Runs | **Pass.** 3/3, 3/3 and 7/7. b3e is 9/10, failing only at `:802` 'menuitem 4 at 320 pt' (toast), the same at base, and it passes with train-12's toast wait. |
| 6 | Scope and merge | **Pass.** Exactly the 4 files the note names. `merge-tree` with current train-12 (`89acd71`) is clean. |

## Check 1 and 3 evidence: head against base, WebKit (`webkit-landscape` project, DPR 2, touch)

The probe `t12r-probe.spec.ts` opens the editor, saves one element, then, for each width, opens Elements and
"Options for Element 1". It records:

- the float's ancestors with computed `position`, `transform`, `filter`, `backdrop-filter`
  (and `-webkit-` form), `contain`, `will-change`, `perspective`, `z-index`, `isolation`, `overflow`, `opacity`,
  `container-type`, `translate`, `scale` and `rotate`;
- the nearest landmark;
- the `body` aria snapshot;
- rects;
- `elementFromPoint` at the menu's centre and corners and at each item;
- focus on open, then ArrowDown ×7 and ArrowUp;
- Escape and where focus goes;
- a touchscreen tap inside the popover or sheet away from the menu;
- axe with `NEN_AXE_TAGS`.

The same spec ran against both builds. Differences between head and base:

| State | Portal target, head (base) | Landmark, head (base) | axe, head (base) | Everything else |
|---|---|---|---|---|
| Elements 320 light and dark, 375, 506 (Sheet, `aria-modal=true`) | `.sheet[role=dialog]` (same) | region "Additional options" (same) | none (none) | identical |
| Elements 507, 1024 light and dark (Popover, `aria-modal=false`) | `div[role=region][aria-label="Additional options"]` (`body`) | region "Additional options" (**NONE**) | none (**`region[moderate] ._menuFloat_1bj38_215`**) | identical |
| Page navigator 1024 (drawer) | named region (`body`) | region (**NONE**) | none (**`region … _inlineMenuPopover`**) | identical |
| Page navigator 506, 320 (Sheet) | `.sheet[role=dialog][aria-modal=true]` (`body`) | region (**NONE**) | none (**`region … _inlineMenuPopover`**) | identical except toast stacking (M1) |

"Identical" covers these fields: menu rect, float rect and inline style, corner and item hit tests, focus on open,
arrow order, focus after Escape, dialog state after Escape, tap point and hit, menu count after tap, and dialog
state after tap.

- **Menu rects (head = base):**
  - 320: `51,485 242×220`;
  - 375: `106,439`;
  - 506: `211,720.9`;
  - 507: `158.3,361`;
  - 1024: `416.3,361`;
  - Page navigator: `593,270`, `27,344`, `27,302`, each `242×479`.
- **Aria snapshot (WebKit, head, 1024):**
  - `region "Additional options":` contains `dialog "Elements":` (with `button "Options for Element 1" [expanded]`)
    and, as a sibling, `menu "Options for Element 1":` with 5 menuitems.
  - At base, `menu "Options for Element 1":` is at the top level, outside every landmark.
  - At 320 the menu sits inside `dialog "Elements"`, inside the region.
- **Containing blocks (head, Popover mode):** `.menuFloat` (fixed, z 50) → OverlayRegion (no properties) →
  `section._editor` (position relative) → `div._baseOutlet` → `div._shell` (position relative) → `#root` → `body`
  (overflow hidden auto) → `html`. No ancestor sets transform, filter, backdrop-filter, contain, will-change,
  perspective, isolation or opacity. So the float stays viewport-fixed in the root stacking context with z 50, as
  at base. The Popover's own `backdrop-filter` dialog (`Overlays.module.css:113–130`) is a sibling, not an ancestor.
  Sheet mode is unchanged from base.
- **Stacking:** for Elements, nothing changes in either mode. For Page navigator in drawer mode, the menu is
  z 80 at the root, as at base. For Page navigator in Sheet mode, see M1.
- **Keyboard, the same at all widths and in both builds:**
  - On open, focus is on "Stamp".
  - ArrowDown goes Rename… → Delete → Stamp → … and wraps; disabled Move earlier/later are skipped with one element.
  - ArrowUp goes back.
  - Escape closes only the menu. The dialog stays open and focus returns to the "Options for Element 1" button.
  - Page navigator: focus returns to "Actions for page 1".
- **Outside tap:**
  - Elements: a touchscreen tap on the sheet head (320, 375, 506) or popover header (507, 1024) closes the menu
    and keeps the dialog open, in both builds.
- **Hit tests:**
  - Every corner and item hits the menu, except `elements-320-light` in both builds. There a "Saved … to Elements"
    toast left over from setup covers the bottom corners and the Delete row: the same known issue, unchanged.

**Shots (WebKit, DPR 2, full viewport plus menu element):** in `.shots/T12-menu-landmark-review/`, named
`{head,base}-elements-{320,1024}-{light,dark}.png`, `{head,base}-elements-menu-{320,1024}-{light,dark}.png`,
`{head,base}-pages-{1024,506,320}-light.png` and `{head,base}-pages-toast-{320,506}-light.png`.

- 12 of 13 pairs are byte-identical by md5. That includes all 8 Elements card menu pairs at 320 and 1024 in light
  and dark, and the 3 Page navigator pairs.
- The one difference is `pages-toast-320-light`, which is M1. Its slightly different hover tint on "Duplicate page"
  is transition timing: the same state without a toast is byte-identical.

## Check 4: fail-first and mutants

| Run (in `/tmp` copies, `npx vitest run src/app/editor/elements/elements.test.tsx --maxWorkers=1`) | Result |
|---|---|
| Base `bb9e71b` with head's test file, `-t "portals the non-modal card options menu"` | **FAIL**, 1 failed, 24 skipped. `AssertionError: expected false to be true` at `elements.test.tsx:1470` `expect(landmark.contains(menu)).toBe(true)` |
| Base with head's test file, whole file | 1 failed (the new test, same assertion), 24 passed |
| Mutant: head with `ElementsPopover` fallback `: null`, so the menu goes to `document.body` | **FAIL** (caught), same assertion `:1470` |
| Head `0ef6cc4` (worktree), whole file | **25 passed** |
| e2e: `d4d-contrast.spec.ts:427` on chromium-landscape against the base build, the same code as the mutant | **FAIL** (caught): `[moderate] region … (targets: ._menuFloat_1bj38_215)` |
| Mutant: `PageNavigator.tsx:1364` back to `document.body`, `npx vitest run src/features/templates/ui` | 3 files, **11 passed**: survives (m1) |

## Check 5: runs

Every run is direct: one spec and one project, `nice -n 10`, `dbus-run-session --`, `E2E_PORT=5896`, against
one `npm run build:e2e` output per tree. No queued run. The form was
`E2E_PORT=5896 nice -n 10 timeout 1200 dbus-run-session -- npx playwright test <spec> --project=<p> --workers=2`
(probes used `--workers=1`).

| Tree | Spec | Project | Result |
|---|---|---|---|
| head (worktree `dist-e2e`, built 23:02) | `e2e/d4d-contrast.spec.ts` | chromium-landscape | **3 passed** (59.1 s) |
| head | `e2e/d4d-contrast.spec.ts` | webkit-landscape | **3 passed** (1.3 m) |
| head | `e2e/q2-a11y-audit.spec.ts` | webkit-landscape | **7 passed** (2.0 m) |
| head | `e2e/b3e-elements.spec.ts` | webkit-landscape | 9 passed, **1 failed**: `:730` at `:802` `expect(hitSelf, 'menuitem 4 at 320 pt').toBe(true)` (Expected true, Received false). The action toast covers the Delete row at 320 pt. |
| base `bb9e71b` (own `dist-e2e`) | `e2e/b3e-elements.spec.ts:730` | webkit-landscape | **1 failed**, same assertion `:802` 'menuitem 4 at 320 pt', so it is not caused by this change |
| head build plus train-12 `89acd71`'s `b3e-elements.spec.ts` (toast wait), copied as `t12r-b3e-train12.spec.ts` | `:730` | webkit-landscape | **1 passed** (35.5 s) |
| base | `e2e/d4d-contrast.spec.ts:427` | chromium-landscape | **1 failed**, axe `region` on `._menuFloat_1bj38_215` (the e2e guard works) |
| head / base | `e2e/t12r-probe.spec.ts` (probe, `/tmp` only) | webkit-landscape | 1 passed / 1 passed |
| head / base | `e2e/t12r-toast.spec.ts` (probe, `/tmp` only) | webkit-landscape | 2 passed / 2 passed (data in M1) |

Vitest: the four unit runs in the table above. Builds: `npm run build:e2e` in the worktree (head, 414 precache
entries, bundle contains the fix) and in `/tmp/t12r-base` (exit 0).

## Check 6: scope and merge

- `git diff --stat bb9e71b..0ef6cc4` shows 4 files, +138/−3. They are exactly the note's list:
  `docs/notes/T12-menu-landmark.md` (+78), `ElementsPopover.tsx` (+6/−1), `elements.test.tsx` (+45) and
  `PageNavigator.tsx` (+12/−1).
- Train-12 has moved since the brief: `refs/heads/Kav-1n/train-12` is now `89acd71` (test-only:
  `b3e-elements`, `b3s-anatomy` and `b3x-ink-extras` specs).
- `git merge-tree --write-tree refs/heads/Kav-1n/train-12 refs/heads/Kav-1n/t12-menu-landmark` gives tree
  `7d79084a3c09e49686c935db63c3edaab7676eb0`, rc 0, no conflicts.

## Checked and fine

- The OverlayRegion's name, "Additional options" (`src/ui/strings/en.ts:377`), differs from every menu name. It is
  named, so it is a landmark, not an unnamed region.
- Sheet-mode Elements placement in base and head both use the modal dialog, so that path did not change. The
  `.sheet` has only `overflow: hidden`, which does not clip a viewport-fixed descendant (shots identical).
- The React tree is unchanged by moving the portal container, so React event bubbling and handlers are untouched.
  Native listeners are on `document` (`OverlayHost.tsx:29,64,71,191`), so the extra DOM ancestors change nothing.

## Not verified

- An outside tap on the Page navigator page menu. At 1024 my tap point fell inside the menu. At 506 an outside tap
  left the menu open in both builds: that behaviour is the same at base and head, and I did not look into it.
- VoiceOver itself. The accessibility evidence comes from WebKit's accessibility tree through Playwright's
  `ariaSnapshot` and from axe.
- Chromium screenshots: the shots are WebKit only, as the brief asks.
