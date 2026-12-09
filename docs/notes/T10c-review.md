VERDICT: PASS

# T10c review: test and tooling follow-ups for merge train 10

- **Date:** 2026-12-09 (UTC), about 07:10 to 07:50.
- **Branch:** `Kav-1n/t10c-tests`, head `6365784`, base `6091088` (6 commits, 9 files).
- **Builder:** gemini-4-neon. **Reviewer:** claude-opus-5-5 (Antigravity), independent.
- **Toolbar TSX file changed for item 2:** `src/ui/toolbar/ToolbarCapsule.tsx` (`isWritingTools` and
  `resolvedLabel` at `:431-432`, the `data-nen-toolbar` attribute at `:440`). No CSS file changed.
- **Issues:** 0 blocker, 0 major, 1 minor, 5 nits.

All five items work. In a `/tmp` copy I made 9 deliberate breaks (mutation table below), and tests caught 6. Of the
other three, M2 undoes a race guard that no single run can force, and M1b and M7b expose two gaps: no test pins the
marker to the **Writing tools** capsule (issue 1), and the fills test cannot fail on its "ignores other toolbars"
step (issue 2). Neither gap is a bug in the shipped code today. The rest are nits and follow-ups.

## Light checks

My brief replaced `npm run ci` with light checks. I ran no full CI and nothing through the queue; full CI is the
train 10 gate. Every command ran in the worktree with `. scripts/env.sh`, under `nice -n 10` and `timeout`,
`E2E_PORT=5949`, `E2E_WORKERS=2`, one spec file and one project per Playwright run.

| Check | Result |
|---|---|
| `npm run build` | exit 0 (7.6 s) |
| `npm run check:dist` | passed: 387 files, CSP verified in `index.html` |
| `npx vitest run src/features/pdf/csp.test.ts scripts/check-dist.test.ts src/app/editor/audio src/ui/toolbar/toolbar.test.tsx src/app/compose.b7.test.ts src/app/compose.b7.pendingImports.test.ts src/app/audio/compose.test.ts src/app/sync/lateRequestBlob.test.ts --maxWorkers=2` | 8 files, 48/48 passed (8.35 s) |
| `npm run build:e2e` | exit 0 (6.6 s) |
| `npx playwright test e2e/b8-audio.spec.ts --project=chromium-landscape` | 7/7 passed (43.3 s) |
| the same, `--project=webkit-landscape` | 7/7 passed (1.2 min) |
| the same, `--project=webkit-portrait` | 7/7 passed (1.5 min) |
| `-g B8g --repeat-each=5 --retries=0 --project=webkit-landscape` | 5/5 passed (3.8 min, load average about 45) |
| `npm run typecheck` | all 4 TypeScript projects passed (57 s) |
| `npm run lint` | passed: 0 errors, 0 warnings with `--max-warnings 0` (4.4 min) |

## Issues

### 1. minor: the toolbar test does not check which capsule carries the marker

- **Where:** `src/ui/toolbar/toolbar.test.tsx:1071-1085`.
- **What is wrong:** the title says the test "marks the Writing tools ToolbarCapsule … and omits it on UtilityPill".
  The body asserts only that one element carries `data-nen-toolbar="writing"`, that it has `role="toolbar"`, and that
  the page has more than one toolbar. It never reads an `aria-label` and never looks at UtilityPill. So the marker can
  sit on the wrong capsule and the test stays green.
- **Evidence (mutation M1b):** I inverted the condition at `ToolbarCapsule.tsx:431` (`label !== undefined`), which
  moves the marker to UtilityPill ("Document actions").
  - `toolbar.test.tsx` and `fills.test.tsx` stay green (17/17).
  - B8g on chromium-landscape stays green (34.6 s). Its bottom-dock check (`e2e/b8-audio.spec.ts:853-860`) asks only
    for a gap of at least 7.5 pt above the toolbar.
  - In that build the app publishes `--nen-editor-bottom-clearance: 732px` at 1180×820 with the bottom dock,
    instead of `8px`. Only `.toast` reads that variable (`src/ui/overlays/Overlays.module.css:381-385`), so every
    toast would be lifted 732 pt instead of 8 pt: its bottom edge would sit about 808 pt above the bottom of an
    820 pt screen, mostly off the top (computed from `src/features/audio/ui/bottomClearance.ts:11-12` and `:48-50`
    and that CSS; I took no screenshot). No test would notice.
  - My probe, which checks the marked element's label, fails: `["writing|Document actions"]`.
- **Suggested fix:** in the test, assert `writingBars[0]` has `aria-label` "Writing tools" (`editor.toolsLabel`), and
  that the toolbar labelled "Document actions" (`editor.utilityActions`) has no `data-nen-toolbar`. Optionally give the
  B8g bottom-dock check an upper bound too, so a toast far above the toolbar fails.

### 2. nit: the fills test cannot fail on "ignores other toolbars"

- **Where:** `src/app/editor/audio/fills.test.tsx:487-493`.
- **What is wrong:** the test stubs the unrelated toolbar's rect (`:488`) after `render` (`:471-485`). By then the
  effect has already measured, and nothing measures again before the `8px` assertion. So that step passes whatever the
  lookup does.
- **Evidence:** mutation M7b keeps the marker lookup and adds back the old fallback,
  `?? document.querySelector('[role="toolbar"]')` (`fills.tsx:126-127`). All 4 fills tests stay green. Mutation M7,
  the full old lookup, does fail, but only later, at the `22px` step (`:505-509`), because `bar1` has no English
  label. That fallback was half of the original Ru1 problem.
- **Effect today:** none. While the effect runs (three-island layout, bottom dock, not in focus mode) the marked
  toolbar always exists, so a fallback would never be used.
- **Suggested fix:** stub the unrelated toolbar's rect before the effect measures, for example with a
  `getBoundingClientRect` spy set up before `render`, or fire a window `resize` after the stub and then assert `8px`.

### 3. nit: B8g sections 4 to 8 still ride one toast across four widths each

- **Where:** `e2e/b8-audio.spec.ts`:
  - section 4: fresh toast at `:865`, loop `:880-883`
  - section 5: fresh toast at `:902`, loop `:914-917`
  - section 6: fresh toast at `:937`, loop `:943-962`, after a wait of up to 6 s for the quota banner
  - section 7: the S13 toast at `:979`, loop `:980-983`
  - section 8: the M5 toast at `:1014`, loop `:1016-1019`
  - also the bottom-dock check at 1180 (`:853-860`), which keeps section 3's last toast across one resize
- **What is wrong:** Ru3 named only sections 1 and 2, and T10c fixed those (fresh toast per width, `:786-819`). The
  same pattern remains in the later sections. Each loop resizes four times inside one 8 s toast
  (`SAVED_TOAST_DURATION_MS`, `src/features/audio/constants.ts:22`). A missing toast fails the check rather than
  passing it, so the risk is a flaky run, not a false pass.
- **Evidence:** I timed one webkit-landscape run of B8g at load average about 45 (instrumented copy). The loops
  ended this long after their toast appeared: section 4 2.0 s, section 5 0.9 s, section 6 2.4 s (1.9 s of it the
  quota banner wait), section 7 0.3 s, section 8 0.3 s. Sections 1 and 2 now take 0.4 to 1.2 s per width, each on
  its own toast. That leaves at least 5.5 s of the 8 s here, so the risk is small, but in Re-check 3 WebKit used up
  to 5.2 s of one toast at load average 50 to 70, and sections 4 and 6 do the most work inside their toast.
- **Suggested fix:** the same as Ru3: a fresh toast per width where the loop does not depend on one banner session,
  or a longer test-only toast duration. A new narrow KNOWN_ISSUES line is enough for now.

### 4. nit: moving the toolbar without resizing it still leaves a stale clearance (rest of the original Ru1)

- **Where:** `src/app/editor/audio/fills.tsx:142-159`, `src/features/audio/ui/bottomClearance.ts:92-97`,
  `src/ui/toolbar/Toolbar.module.css:270-272`.
- **What is wrong:** when the toolbar is dragged into the bottom dock, the effect re-runs (the dock changed) while the
  capsule is still sliding in under the `.islandSnap` transform transition. It is still below the viewport when it is
  measured, so `measureTopFromViewportBottom` returns 0 and the 76 pt fallback is published. The transform that
  follows fires no ResizeObserver, and the MutationObserver watches `childList` only. The stale value stays until the
  next window resize. My original Ru1 text named this case ("one that moves without changing size"); the T10c
  hand-off asked only for the remount case, so this is outside the task.
- **Evidence:** a probe at 1180×820 dragged a capsule grown to 70 px into the bottom dock with synthetic touch
  pointer events. The capsule top moved 1325 → 776 → 716 → 726 px in Chromium (995 → 721 → 726 in WebKit). The
  variable stayed `8px` (fallback) while the toolbar's rect needs `26px`. A 1 px window resize corrected it to `26px`.
  The result was the same in both engines.
- **Effect today:** none visible. `.island` has a fixed height (`var(--size-toolbar-height)`, 52 pt), so the fallback
  equals the real value, and D4c does not change heights. With reduced motion there is no transition
  (`Toolbar.module.css:531-535`).
- **Suggested fix:** measure again on the observed toolbar's `transitionend`, or once after the snap duration.

### 5. nit: three statements in the builder's note are not accurate

- `docs/notes/T10c.md:15` says the ResizeObserver re-attaches "whenever the toolbar remounts (dock change, width-class
  switch, or focus-mode toggle)". In real browsers a dock change and width changes inside the three-island layout
  keep the **same** node (probe below). The real remounts (focus toggle, crossing to the narrow layout and back) also
  change `effectiveDock` or `focusMode`, so the effect re-runs anyway. Today the MutationObserver is a safety net: only
  my synthetic `replaceWith(cloneNode)` exercised it alone, and there it worked.
- `docs/notes/T10c.md:14` says the test checks that the marker is omitted on UtilityPill. It does not (issue 1).
- `docs/notes/T10c.md:70` closes Ru3 as "B8g riding one 8 s toast across multiple widths". That is true for the two
  sections Ru3 named, not for the whole test (issue 3).
- **Suggested fix:** none in code. Read the note together with this review; the fix for the second point is issue 1.

### 6. nit: "no label" now means "Writing tools"

- **Where:** `src/ui/toolbar/ToolbarCapsule.tsx:431` and `:440`, read by `src/app/editor/audio/fills.tsx:126-127`.
- **What is wrong:** any future `ToolbarCapsule` rendered without a `label` would also be marked, and
  `document.querySelector` would take the first in DOM order. Today only EditorChrome's two label-less capsules
  (`EditorChrome.tsx:462` unified and `:491` three-island, one at a time) carry it. The E2E-only gallery's EditorChrome
  instance also carries it, which is harmless: the gallery is registered only in the e2e build (`compose.ts:426-434`)
  and is a separate screen.
- **Suggested fix:** none needed now. The builder had to stay inside one toolbar TSX file, and the attribute keeps the
  lookup locale-independent. When EditorChrome is next in scope, an explicit prop set by EditorChrome would remove the
  coupling.

## Deliverables

| Item | Status | Evidence |
|---|---|---|
| 1. CSP test split (stale `dist/`) | done | `src/features/pdf/csp.test.ts` scans only `node_modules`; its header points to `npm run check:dist`. The removed `dist/` checks (base `csp.test.ts:89-119`) are a subset of `scripts/check-dist.ts:210-321` (`auditStringEval`), tested in `scripts/check-dist.test.ts:234-312`. CI runs `check:dist` right after `build` (`scripts/ci.ts:53-55`). Dist proof A to G below. |
| 2. Ru1 toolbar lookup | done | `ToolbarCapsule.tsx:440` marker; `fills.tsx:121-166` marker lookup, ResizeObserver re-pointing and MutationObserver. Probe below; issues 1, 2, 4 and 6. |
| 3. Ru3 fresh toasts and narrow-row wait | done for the two named sections | `e2e/b8-audio.spec.ts:786-819` (`triggerFreshToast()` per width, `:768-777`); `e2e/support/audio.ts:398-415` waits for `[data-toolbar-row^="compact-"], [data-toolbar-row^="medium-"]` below 744 (`:407-409`). No new `waitForTimeout`. Issue 3. |
| 4. Ru4 focus after closing the player | done | `e2e/b8-audio.spec.ts:445-446` `await expect(recPillBtn).toBeFocused()`; mutation M3 below. |
| 5. compose step 6 reuse | done | `src/app/compose.ts:358` passes the `requestBlob` built at `:149`. Same `() => services.sync` getter, same scope; `createLateRequestBlob` is stateless (`src/app/sync/lateRequestBlob.ts`). |

## Mutation table

Every mutation ran in a `/tmp` copy of the head, and every file was restored and compared with the worktree afterwards.

| ID | Mutation | Where | Result |
|---|---|---|---|
| M1 | remove the `data-nen-toolbar` attribute | `ToolbarCapsule.tsx:440` | **caught**: the Ru1 toolbar test fails ("expected to have a length of 1 but got +0"); my probe fails (no markers). `fills.test.tsx` stays green (it builds its own fixture). I did not run B8g: with no marker the 76 fallback is used, which equals the fixed island's real height, so the layout is identical. |
| M1b | invert the condition (`label !== undefined`) | `ToolbarCapsule.tsx:431` | **stayed green**: toolbar and fills tests 17/17, B8g on chromium-landscape passed. Clearance became `732px` (issue 1). |
| M2 | narrow wait back to any `[data-toolbar-row]` | `e2e/support/audio.ts:408` | stayed green (B8g, chromium-landscape, 26.8 s), as expected: the wait guards a race that a single run cannot force. My probe shows the narrow rows exist only below 744 (count 0 at 1366, 1180, 1024, 820, 744; 1 at 743, 705, 507, 414, 375, 320) while "More options" is visible at every width, which is why the old wait could pass too early. |
| M3 | close-focus fallback tries Record audio before the Recordings pill | `src/features/audio/ui/AudioEditorOverlay.tsx:102-104` | **caught**: R10 fails at `e2e/b8-audio.spec.ts:446` (`toBeFocused`, "inactive"). |
| M3 + old check | M3, with the base's `not.toBe('BODY')` check put back | `e2e/b8-audio.spec.ts:445-446` | green, focus on a `BUTTON` (Record audio). The old check was blind to this; the new one pins it. |
| M4 | drop the export-worker count check | `scripts/check-dist.ts:293-297` | **caught**: 2 tests in `scripts/check-dist.test.ts` fail (`:270` "fails loudly when an expected chunk is missing or renamed", `:291` "finds the export worker by the `new Worker(new URL(…))`"). The mutated script passes a `dist/` with no export worker (exit 0). |
| M5 | step 6 gets a `requestBlob` with no sync, `createLateRequestBlob(() => undefined)` | `src/app/compose.ts:358` | **caught**: `src/app/audio/compose.test.ts` "routes S2 missing-blob playback through services.sync.engine.requestBlob" fails; `compose.b7.test.ts` stays green. The refactor itself cannot be mutation-tested (old and new are equivalent); M5 shows step 6 stays wired to sync. |
| M6 | drop `mo.observe(…)` | `src/app/editor/audio/fills.tsx:157` | **caught**: the fills Ru1 test fails (`'8px'` instead of `'22px'`). |
| M7 | full old lookup (English label, else the first `[role="toolbar"]`) | `fills.tsx:126-127` | **caught**, at the `22px` step, not at the "ignores other toolbars" step. |
| M7b | marker lookup plus the old `?? [role="toolbar"]` fallback | `fills.tsx:126-127` | **stayed green**: 4/4 (issue 2). |

**Stale-`dist/` proof (item 1).** On `/tmp` copies of the head's `npm run build` output (export worker chunk
`export-CQcA-uB5.js`), running `node scripts/check-dist.ts <copy>` (the script behind `npm run check:dist`):

| Case | Change to the `dist/` copy | `check-dist.ts` result |
|---|---|---|
| A | export worker chunk removed | exit 1, "Expected 1 export worker chunk … found 0 (B7)". On the same `dist/`, the new `csp.test.ts` passes (5/5) and the base version fails ("expected [] to have a length of 1 but got +0"), which is the stale-`dist/` failure the split removes. |
| B | `eval(` added to an Inter font chunk | exit 1 |
| C | fontkit guard changed to `bind&&` | exit 1 |
| D | `new Function(` added to the pdf.js worker | exit 1 |
| E | `eval(` added to the pdf.js main chunk | exit 1 |
| F | one font chunk removed | exit 1, "Expected 13 … found 12" |
| G | none | exit 0, 387 files |

## Probe results (Ru1 and Ru3)

A probe spec in the `/tmp` copy, on chromium-landscape and webkit-landscape, at 1180×820 unless stated:

- The only marked element is `writing|Writing tools`.
- Bottom dock gives `--nen-editor-bottom-clearance: 8px`. Growing the marked capsule to 70 px gives `26px` live;
  restoring gives `8px`; `display: none` gives `8px` (fallback).
- Focus mode on gives `''`; off gives a new node, and growing it gives `26px`.
- Dock top → bottom keeps the same node; growing gives `26px`.
- At 1366, 1024 and 820 the node stays the same; growing gives `26px` each time.
- At 507 the variable is `''` (effective dock top); back at 1180 there is a new node, and growing gives `26px`.
- A synthetic remount (`replaceWith(cloneNode(true))`, no dependency change) gives a new node, and growing gives
  `26px`. This shows that the MutationObserver and ResizeObserver re-attach in real Chromium and WebKit.
- The drag-into-dock case is issue 4. Real `page.mouse` drags did not start a dock drag on the editor route in my
  runs; synthetic touch pointer events on the capsule did.

## Scope and merge check

- All 9 files are inside the hand-off's allowed paths. `ToolbarCapsule.tsx` goes slightly past "the attribute only":
  the default label moved into `resolvedLabel` (`:432`) so that `isWritingTools` can tell whether a label was passed.
  The `aria-label` output is unchanged. I accept it.
- `compose.ts` changes only `:358`. The `createLateRequestBlob` import on line 1 still carries a `// B8` tag but now
  serves only B7's call; line 1 was out of scope, so this is cosmetic.
- `git merge-tree` against the other train 10 heads: `Kav-1n/d4a-tokens` (aa7bf2a), `Kav-1n/t9a-anothertab`
  (c6e77b9), `Kav-1n/t10a-toasts` (6091088), `Kav-1n/t10b-elements` (f350ce4), `Kav-1n/d4c-editor` (dc1239b) and
  `Kav-1n/b7f-pdf-size` (eaf3a7a) merge cleanly. `Kav-1n/q3-faults` conflicts on `docs/KNOWN_ISSUES.md`, but it
  conflicts with base `6091088` the same way, so T10c does not cause it. D4c changes 3 lines of
  `Toolbar.module.css` and no heights.

## Views on the builder's decisions

- **Marker in `ToolbarCapsule.tsx`, keyed on "no label":** agree. It stays in the one allowed file, works in any
  locale, and lands only on EditorChrome's capsules today. Caveat in issue 6.
- **No edits to `scripts/check-dist.ts` or its test:** agree. I checked the mapping line by line; `check:dist` covers
  everything the removed half did, and it anchors the fontkit polyfill check at the call, where the old test used a
  ±40-character window. Mutation M4 and cases A to G show it fails loudly.
- **Reusing `requestBlob` in step 6:** agree. Same getter, same scope, stateless helper.
- **MutationObserver on the base outlet:** agree. Its cost is one `querySelector` per mutation batch, and only while
  the toolbar is bottom-docked in the three-island layout and focus mode is off.

## KNOWN_ISSUES

- Close as the builder proposes: `docs/KNOWN_ISSUES.md:698-700` (Ru1), `:704-707` (Ru3), `:708-710` (Ru4),
  `:724-727` (CSP test and stale `dist/`) and `:748-749` (compose step 6). The line numbers are correct at `6365784`.
- Ru2 (`:701-703`) stays open; it was outside T10c.
- Suggested new lines:
  - (B8, tests) B8g sections 4 to 8 each check one 8 s toast at four widths (issue 3).
  - (B8) Dragging the toolbar into the bottom dock publishes the 76 pt fallback until the next window resize,
    because the capsule is still sliding in when measured; invisible while the island height is fixed (issue 4).
  - (tests) The Ru1 tests do not pin the marker to Writing tools or the "ignore other toolbars" rule (issues 1 and 2).

## Checked and fine

- Compose: the reuse at `compose.ts:358` has the same semantics as the duplicate it replaces.
- CSP: the split loses no check, the `csp.test.ts` header comment is accurate, and the unit test no longer depends on
  `dist/`.
- Ru1 code: the lookup uses only the marker; the ResizeObserver follows the found node; the effect cleans up the
  MutationObserver, ResizeObserver and resize listener, and resets the clearance (`setBottomDockTop(0)`) on every exit
  path, including the early return.
- Ru3: fresh toasts at every width in sections 1 and 2; the narrow-row signal is right (counts above); no new
  `waitForTimeout`.
- Ru4: `toBeFocused()` on the Recordings pill matches the close-focus order in
  `AudioEditorOverlay.tsx:101-105` (pill, then Record audio, then `main[tabindex]`).
- The builder's KNOWN_ISSUES line numbers.

## Unverified

- Real iPad and Safari behaviour (all evidence here is Playwright Chromium and WebKit on Linux). **Unverified.**
- The full CI run; it is the train 10 gate and was outside this review.
- Why real `page.mouse` drags did not start a dock drag on the editor route (probably the editor's input layer takes
  mouse input). **Unverified**, and it does not affect the findings.
