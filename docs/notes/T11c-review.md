VERDICT: PASS

# T11c review — B13 tips quiet window and shortcut-overlay learning rule

- **Reviewer:** Gemini 4 Neon (Orca task `task_94ed6386e068`). **Builder:** claude-opus-5-5.
- **When:** 2026-12-09 09:47 UTC to 10:01 UTC.
- **Reviewed:** branch `Kav-1n/t11c-tips` at `5f2b044`, worktree `t9a-anothertab`, port 5946.
- **Base:** `0d364a2` (train 10 head). 6 commits (`cb47ee8`, `dbba1cc`, `057deb8`, `f8b2e52`, `47c26f0`, `5f2b044`), 7
  files changed (+1095/−105), all strictly within the allowed paths.
- **Issues:** 0 blocker, 0 major, 1 minor (doc inaccuracy in `docs/notes/T11c.md`), 0 nits.

**Summary.** Both B13 tip fixes are solid, clean, and well-tested. The quiet window (`TIP_QUIET_MS = 1_500`) properly
restarts on every live-region announcement, cleans up timers/listeners on unmount or empty queue, guards against stale
bus callbacks, and leaves `src/ui/a11y/liveRegionBus.ts` untouched. The shortcut-overlay rule records `'tipShortcuts'`
through `shortcutOverlayState.ts` across all three UI routes without consuming the session's one tip. The merged
`T11c + T10a` tree merges cleanly with zero conflicts and passes all unit and E2E checks (including T10a test 3 with
>13 s expect margin). All 10 independent mutations (6 Vitest + 4 E2E) turned red.

## 1. Light checks

All checks ran directly in the foreground, one at a time, under `nice -n 10` and `timeout`, after `. scripts/env.sh`,
on port 5946 (verified free via `ss -ltn`).

| Check | Load avg (1 min, before → after) | Elapsed | Result |
|---|---|---|---|
| `npx vitest run src/app/onboarding src/ui/a11y --maxWorkers=2` | 51.03 → 56.41 | 10 s (Vitest 8.59 s) | **PASS** (6/6 files, 44/44 tests) |
| `npm run build:e2e` | 56.97 → 55.61 | 8 s | **PASS** |
| `e2e/gestures-keyboard.spec.ts --project chromium-landscape --workers=2` | 57.16 → 58.70 | 36 s (PW 34.7 s) | **PASS** (8 passed, 1 skipped `@layout`) |
| `e2e/gestures-keyboard.spec.ts --project webkit-landscape --workers=2` | 58.70 → 53.36 | 34 s (PW 32.8 s) | **PASS** (8 passed, 1 skipped) |
| `e2e/gestures-keyboard.spec.ts --project webkit-portrait --workers=2` | 53.36 → 52.58 | 37 s (PW 35.7 s) | **PASS** (8 passed, 1 skipped) |
| `e2e/gestures-keyboard.spec.ts -g "undoes and" --project webkit-landscape --repeat-each=3` | 52.58 → 53.21 | 21 s (PW 19.0 s) | **PASS** (3/3) |
| `e2e/b13/onboarding.spec.ts --project chromium-landscape --workers=2` | 53.21 → 56.38 | 35 s (PW 32.6 s) | **PASS** (5/5) |

## 2. Numbered issues

### 1. MINOR: Follow-up 7 incorrectly states that `e2e/t10a-notifications.spec.ts` involves no tips (`docs/notes/T11c.md:283-284`)

- **What is wrong:** `docs/notes/T11c.md:284` says "`e2e/t10a-notifications.spec.ts` presses no keys, reads no `seq` and
  involves no tips." In fact, test 3 (`e2e/t10a-notifications.spec.ts:159-188`) performs a 1-finger drag on the editor
  canvas to raise the finger-draw tip toast (`tipFingerDraw`), which B13 routes through the tip scheduler
  (`src/app/onboarding/install.ts:167-169`). That toast now waits for `TIP_QUIET_MS` (1.5 s) plus the idle gate.
- **Evidence:** Inspected `e2e/t10a-notifications.spec.ts:159-188` in the merged tree `5807e043f6ca…` and ran the spec on
  both `chromium-landscape` and `webkit-landscape` (section 4 below). Test 3 still passes comfortably on both engines.
- **Suggested fix:** Correct `docs/notes/T11c.md:284` (not blocking for train 11): note that test 3 raises
  `tipFingerDraw` through the tip scheduler, waits for `TIP_QUIET_MS`, and still passes with >13 s of expect margin.

## 3. Mutation table (`/tmp/nen-t11cr-mut`, never mutating the worktree)

All mutations ran in `/tmp/nen-t11cr-mut` (`git archive HEAD` + `cp -al node_modules`), restored after each run, and
`/tmp/nen-t11cr-mut` was deleted when finished. Every mutation turned its target tests **RED**.

| Mutation | Location (`file:line`) | Suite / Test run | Result |
|---|---|---|---|
| M-QuietRemoved | `src/app/onboarding/tips.ts:222` (`if (false && !quietWindowDone)`) | Vitest `tips.test.ts`, `install.test.tsx` | **RED** (14/25 failed) |
| M-QuietZero | `src/app/onboarding/tips.ts:39` (`TIP_QUIET_MS = 0`) | Vitest `tips.test.ts`, `install.test.tsx` | **RED** (12/25 failed, incl. pin test) |
| M-OverlayRemoved | `src/app/onboarding/tips.ts:334` (`recordShortcutOverlayOpened` no-op) | Vitest `tips.test.ts`, `install.test.tsx` | **RED** (8/25 failed) |
| R-NoRestart (custom) | `src/app/onboarding/tips.ts:158` (remove `armQuietTimer()` on new announcement) | Vitest `tips.test.ts`, `install.test.tsx` | **RED** (1/25 failed: "restarts the wait on every announcement…") |
| R-UsesSessionTip (custom) | `src/app/onboarding/tips.ts:321` (`shownInSession = true` in `markLearned`) | Vitest `tips.test.ts`, `install.test.tsx` | **RED** (4/25 failed across `tips.test.ts` and `install.test.tsx`) |
| R-ShowOnOverlayClose (custom) | `src/app/onboarding/install.ts:106` (`else showToast({ key: 'onboarding.tipShortcuts', icon: 'sparkles' })`) | Vitest `tips.test.ts`, `install.test.tsx` | **RED** (5/25 failed in `install.test.tsx`) |
| E-QuietZero | `src/app/onboarding/tips.ts:39` (`TIP_QUIET_MS = 0` + rebuild `dist-e2e`) | `e2e/gestures-keyboard.spec.ts -g "undoes and"` (`chromium-landscape`) | **RED** (`:357`: expected ≥ 1250 ms, received 166.1 ms) |
| E-OverlayRemoved | `src/app/onboarding/tips.ts:334` (no-op + rebuild `dist-e2e`) | `e2e/gestures-keyboard.spec.ts -g "shortcut overlay passes axe"` (`chromium-landscape`) | **RED** (axe violation on tip toast) |
| E-TipsOffGuard | `src/app/onboarding/tips.ts:125,187,256` (`!deps.device.get('tips.enabled')` → `false` + rebuild `dist-e2e`) | `e2e/b13/onboarding.spec.ts -g "tips switch is off"` (`chromium-landscape`) | **RED** (`:496`: `expect(await ...isVisible()).toBe(false)` received `true`) |
| E-TipsShownGuard | `src/app/onboarding/tips.ts:119` (`isAlreadyShown` → `false` + rebuild `dist-e2e`) | `e2e/b13/onboarding.spec.ts -g "shows once on trigger"` (`chromium-landscape`) | **RED** (`:419`: `expect(await toast.isVisible()).toBe(false)` received `true`) |

## 4. T10a interplay (`Kav-1n/t11c-tips` + `Kav-1n/t10a-toasts` at `11f15a7`)

- **Merge:** `git merge-tree --write-tree Kav-1n/t11c-tips Kav-1n/t10a-toasts` exited 0 with **0 conflicts** (tree
  `5807e043f6ca99ad04a39466ce1a13465c2f4a22`).
- **Vitest** (`src/app/onboarding src/ui/a11y src/ui/status --maxWorkers=2`): **7/7 files, 47/47 tests passed** in
  26.33 s (elapsed 29 s, load 59.49 → 71.99). T10a's `getLiveRegionSnapshot().seq` assertions hold.
- **`e2e/t10a-notifications.spec.ts`** (after `npm run build:e2e` in `/tmp/nen-t11cr-t10a`, deleted afterwards):
  - `chromium-landscape`: **3/3 passed** in 33.0 s (elapsed 36 s, load 76.32 → 67.27); test 3 took **21.5 s**.
  - `webkit-landscape`: **3/3 passed** in 40.9 s (elapsed 43 s, load 67.27 → 69.40); test 3 took **26.0 s**.
- **Test 3 margin:** test 3 (`:159-188`) raises `tipFingerDraw` and awaits `expect(statusToast).toBeVisible()` under
  Playwright's 15 s expect timeout. The ~1.65 s quiet+idle delay leaves > 13 s of expect margin.
- **Follow-up 7:** needs the minor doc correction noted in issue 1 above.

## 5. Review of builder's open items (`docs/notes/T11c.md`, follow-ups 2–9)

- **Follow-up 2 (slow keymap at first ⌘/):** fine as a follow-up.
- **Follow-up 3 (another tip over the overlay):** fine as a follow-up (needs its own ruling).
- **Follow-up 4 (stale wording in `e2e/b13/onboarding.spec.ts`):** fine as a follow-up (or cheap fix if allowed). Exact
  suggested wording:
  - `:404` test title: `'[ONB-2] shows once on trigger and never on second trigger (Ruling 8)'`
  - `:453` comment: `'// Release pen contact -> tip now shows after the 150 ms idle gate and 1.5 s quiet window'`
- **Follow-up 5 (untagged ⌘/ test at `gestures-keyboard.spec.ts:386`):** fine as a follow-up.
- **Follow-up 6 (`u2-presets` and `b10-search` tips-off lines):** fine as a follow-up (confirmed both lines remain at
  `e2e/u2-presets.spec.ts:42` and `e2e/b10-search.spec.ts:244`).
- **Follow-up 7 (merge order with T10a):** merging T10a before T11c is fine; correct the "involves no tips" wording
  (issue 1).
- **Follow-up 8 (overlay tests after T10a):** fine as noted (covered by `expectNoShortcutsTip()`).
- **Follow-up 9 (`src/app/sync/integration.test.ts:907` load flake):** fine as a follow-up (unrelated to T11c).

## 6. Checked and fine

- **Quiet window (`src/app/onboarding/tips.ts`):** `TIP_QUIET_MS = 1_500` is well-reasoned for VoiceOver (short action
  announcements spoken in ~0.8–1.2 s, leaving margin without detaching the tip from the action). `armQuietTimer()`
  clears any prior timer (`:141`), `stopWatchingLiveRegion !== unsubscribe` (`:154`) blocks stale-listener re-arming,
  and `stopWaiting()` clears both waits on `dispose()`, empty queue, `shownInSession`, or busy gate. `liveRegionBus.ts`
  is untouched.
- **Overlay rule (`tips.ts`, `install.ts`):** all three routes (`Cmd+/`, Editor More menu → Gestures & shortcuts,
  Library More menu → Gestures & shortcuts) flow through `shortcutOverlayState.ts`. Probed all three routes in
  Chromium: each records `'tipShortcuts'` in `tips.shown` and survives `page.reload()`. Unit tests (`tips.test.ts`,
  `install.test.tsx`) and `R-UsesSessionTip` confirm `shownInSession` stays false so another tip can still show in the
  same session.
- **`e2e/gestures-keyboard.spec.ts` and `e2e/b13/onboarding.spec.ts`:** all rulings followed verbatim; instant
  `isVisible()` checks cannot fail on correct code under load and catch `tips.shown` and `tips.enabled` regressions.
- **No UI copy changes:** `src/ui/strings/**` untouched; tip toast accessibility unchanged.

## 7. Unverified

- **Real iPadOS VoiceOver timing** (at default and slow speech rates) for `TIP_QUIET_MS = 1_500` is **unverified**.
- **Full `npm run ci`:** train 11's full CI is the merge gate.
