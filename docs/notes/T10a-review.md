VERDICT: FIX NEEDED

# T10a review: the "Notifications" landmark for toasts, safety banners and the PDF import and backup pills

| | |
|---|---|
| Reviewer | claude-opus-5-5 (independent review; the builder was gemini-4-neon) |
| Task | `task_e02e5a3e85e4`, dispatch `ctx_602df51877b4`, merge train 10 |
| Worktree, branch | `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/t10a-toasts`, `Kav-1n/t10a-toasts` |
| Base, head | `6091088` (main at CP-19), `4dc0d78` |
| Commits | `c621504` fix(a11y), `57f7d4d` test(e2e), `4dc0d78` docs(notes) |
| Contract | the review task message, `docs/task-specs/_review-template.md`, `/tmp/coordmsg/train10/brief-build-T10a.md`, the ruling `/tmp/coordmsg/train10/reply-t10a-region.md`, approved extra paths `msg_0a6e37100b9a` |
| Date | 2026-12-09 UTC. Checks ran 07:42-08:06 with a server load average of 25-60 |

## Summary

The product change is correct. One "Notifications" section wraps `.host` and the StatusHost toast. The PDF import
and backup pills are portaled into it, after them. `StorageFullSheet` stays outside, and the landmark exists only
while it holds something. Geometry, hit-testing and paint order are unchanged at all three sizes (the screenshots
are byte-identical). No new live region exists, and nothing remounts in the app flow.

The tests need fixing. New E2E test 3 (a toast and an import pill, with axe in light and dark) races a 3.5 s toast
timer. The test thinks it has paused that timer, but it has not, and the test failed 3 of 3 runs on WebKit. No test
fails when two of the ruling's rules break: that no toast or banner remounts, and that the section wraps `.host`
with the pills outside it.

**Counts:** 0 blocker, 1 major, 3 minor, 4 nit. Three pre-existing findings are listed separately and are not
counted.

## `npm run ci`

**Not run.** The task message rules out a full CI and any queued run ("train 10's full CI is the merge gate"). The
builder's note lists only focused runs, so no full-suite log exists for this branch yet.

## Light checks

All checks ran in the worktree, in the foreground, one at a time. Each used `. scripts/env.sh`, `nice -n 10`,
`timeout`, `E2E_PORT=5947` and `--workers=2` / `--maxWorkers=2`.

| Check | Result |
|---|---|
| `npm run typecheck` | PASS (4 projects) |
| `npm run lint` | PASS (`eslint . --max-warnings 0`) |
| `npx vitest run src/app/status src/ui/overlays src/ui/strings src/features/pdf src/features/export --maxWorkers=2` | PASS: 50 files, 543 passed, 1 skipped (`strings.test.ts` included) |
| `npm run build:e2e` | PASS |
| `e2e/t10a-notifications.spec.ts`, chromium-landscape | 3 passed (19.5 s) |
| same spec, webkit-landscape | **1 failed**, 2 passed (31.5 s): test 3 at `:148` |
| same spec, webkit-portrait | **1 failed**, 2 passed (33.6 s): test 3 at `:148` |
| test 3 alone (`-g "PDF-1"`), webkit-landscape | **1 failed** at `:148` |
| `e2e/gestures-touch.spec.ts`, chromium-landscape | 17 passed, 1 skipped |
| same spec, webkit-landscape | 16 passed, 2 skipped |
| same spec, webkit-portrait | 18 skipped (the spec filters this project out, as on the base) |
| `e2e/pwa-shell.spec.ts`, chromium-landscape | 17 passed |
| `e2e/u2-presets.spec.ts`, chromium-landscape | 4 passed |
| `e2e/b7-pdf.spec.ts`, chromium-landscape | 21 passed, 1 skipped |
| `e2e/b7-pdf.spec.ts`, webkit-landscape (extra) | 7 passed, 15 skipped |

Only test 3 failed, and it is in T10a's own new spec. Every other result the builder reported reproduces. Test 3
passed on WebKit for the builder, under lower load (`docs/notes/T10a.md:69-70`).

## Issues

### 1. major: E2E test 3 races a 3.5 s toast timer that it never pauses, and fails 3 of 3 runs on WebKit

- **File:** `e2e/t10a-notifications.spec.ts:145-148` (helper `hoverToPause` at `:21-25`).
- **What is wrong:**
  - Test 3 ("[APP-1][PDF-1] PDF import pill and StatusHost toast share one Notifications landmark with zero axe
    violations…") hovers the toast to pause it, then runs axe in light and dark.
  - The hover never reaches the toast, because the PDF error pill covers the toast completely (issue 4, PF-1).
  - The "Restored to Work" toast has no action (`src/app/library/restore.ts:20-21`). It closes `DEFAULT_TOAST_MS`
    (3.5 s) after it appears (`src/ui/overlays/ToastPill.tsx:29`).
  - So the test passes only if `checkAxeLightAndDark` finishes inside that window: two scheme switches, two settles
    and two full axe runs. On a loaded server, WebKit does not finish in time.
  - Even a green run does not prove what the comment at `:145` claims, because nothing pauses the toast.
- **Evidence:**
  - Three failures on WebKit: the spec on webkit-landscape, the spec on webkit-portrait, and test 3 alone on
    webkit-landscape. All three fail at `:148`, `expect(statusToast).toBeVisible()`, with "element(s) not found"
    after 15 s.
  - The error context shows the toast gone, the live region still reading "Restored to Work" and the PDF pill still
    shown. Axe reported no violation in those runs.
  - Hover probe (a temporary spec under /tmp, on both engines): `document.elementFromPoint` at the `hoverToPause`
    point hits the PDF pill inside `pdf-host-pills`. That point is (526.17, 722) on Chromium and (525.89, 722) on
    WebKit. Five seconds after the hover, the toast count is 0 and the PDF pill count is 1.
  - At 1180x820 the toast box (504.17, 700, 171.64 x 44) lies inside the PDF pill's box (370, 673.33, 440 x 70.67).
    The same holds at 820x1180 and 320x800 (see the geometry table below).
  - CI exposure: the spec has no tags or project filter, so CI runs it on the three default projects, two of them
    WebKit. The five extra projects run only `@layout` or `@desktop` tests (`playwright.config.ts:99-142`). Train
    10's CI runs under load, so test 3 will fail or flake there.
- **Suggested fix:** change the test only, because the ruling forbids geometry changes in T10a.
  - Preferred: pause the toast by focus, not by hover. Raise a StatusHost toast that has an action, which keeps it
    up for at least `ACTION_TOAST_MIN_MS` = 8 s (`ToastPill.tsx:28`). Then call `locator.focus()` on its action button
    before axe runs. `onFocus` pauses the timer (`ToastPill.tsx:113-115`) without any hit-testing. The builder
    chooses which E2E flow raises such a toast (unverified).
  - Or stop depending on the timer. Keep the landmark checks at `:140-143` and run axe once while both items show.
    Before the dark pass, re-raise the toast if it has closed (restore a second seeded notebook), inside a bounded
    `expect(…).toPass()`.
  - Do not pause the clock with `page.clock`. Playwright's fake clock also controls `requestAnimationFrame`, and
    `settleTransitions` (`e2e/support/media.ts:24-35`) waits for two frames, so it would hang (from the Playwright
    clock docs; I did not try it).
  - In the same change, fix or remove the comment at `:133` (issue 8). Then run test 3 three times on
    webkit-landscape and three times on webkit-portrait while the server is loaded.

### 2. minor: no test fails if the toast or a banner remounts, or if a toast is announced twice

- **File:** `src/app/status/status.test.tsx:402-468`, `src/ui/overlays/overlays.test.tsx:898-960`.
- **What is wrong:**
  - The ruling says no visible pill or toast may remount when another notification comes or goes.
  - The task asks for a unit test that turns red if a toast is announced twice.
  - The tests check element identity and focus only for buttons in the portaled pills (`pdfCancel` in
    status.test.tsx, `cancelBtn` in overlays.test.tsx).
  - They check the toast only by its text. No test compares the toast element, or a focused banner button, before
    and after a pill arrives, and none counts announcements.
- **Evidence:**
  - M7 and M8 both stayed green on the 52 related tests.
    - M7 wraps `{children}` in `<Fragment key={snap.consumerCount}>` at `NotificationsRegion.tsx:112`, which
      remounts `.host` and the toast whenever a pill comes or goes.
    - M8 makes ToastPill call `announce(message)` twice (`ToastPill.tsx:74`).
  - The behaviour is correct today: probes P1 and P2 pass on the head.
- **Suggested fix:** in `status.test.tsx`:
  - Show the Update ready banner and a toast. Keep references to the toast element and to the banner's "Later"
    button, and focus "Later".
  - Start and finish a PDF import and a backup run.
  - Then assert three things. The toast element is the same object (`toBe`). `document.activeElement` is still
    "Later". `getLiveRegionSnapshot().seq` (`src/ui/a11y/liveRegionBus.ts:31,35`) rose by exactly 1 for each new
    message.
  - This kills M7 and M8. Probes P1 and P2 run the same checks.

### 3. minor: no test pins the section around `.host` with the pills outside it

- **File:** `src/app/status/status.test.tsx:452-457`, `src/ui/overlays/overlays.test.tsx:950-955`.
- **What is wrong:**
  - The DOM-order checks test `compareDocumentPosition(…) & Node.DOCUMENT_POSITION_FOLLOWING`.
  - That bit is also set for a descendant: a pill inside `.host` gives CONTAINED_BY | FOLLOWING = 20. So the checks
    would still pass with the pills inside `.host`.
  - No test checks that the section sits outside `.host`.
- **Evidence:** M3b stayed green.
  - M3b (at `StatusHost.tsx:71-93`) wraps the whole region in an always-rendered `<div className={styles.host}>`,
    and moves the `nen-status-host` test id to an inner unstyled div.
  - That puts the section and the portal target inside `.host`, so the pills paint inside `.host`'s stacking
    context. This is the layout the ruling forbids.
- **Suggested fix:** in the status.test.tsx integration test, assert all of the following:
  - `statusHost` carries the `.host` class, as `overlays.test.tsx:892` checks for `sheetBody`;
  - `statusHost.parentElement === region`;
  - `region.parentElement` is the render container;
  - `statusHost.contains(pdfPills)` and `statusHost.contains(exportPills)` are false;
  - `compareDocumentPosition` has FOLLOWING set and CONTAINED_BY clear.

  Any one of the first three kills M3b.

### 4. minor: the note says the pills sit one row above the toast; in fact they cover it

- **File:** `docs/notes/T10a.md:28`.
- **Cause (pre-existing):** `src/features/pdf/ui/PdfHost.module.css:4-9` and
  `src/features/export/ui/ExportSheet.module.css:286-291`, compared with `src/ui/overlays/Overlays.module.css:382-391`.
- **What is wrong:**
  - Decision 1 says both pill stacks "are explicitly positioned one row above `StatusHost`'s `ToastPill` so they stay
    readable alongside app toasts".
  - In fact they use the toast's bottom offset and the same `--z-toast`. The toast adds only
    `--nen-editor-bottom-clearance`, which is 0 outside the editor.
  - They also come later in the DOM, so outside the editor a pill hides the toast.
  - The geometry is the same on the base, so T10a did not cause this. But the note states the opposite, and this is
    the root cause of issue 1.
  - Four code comments make the same wrong claim (pre-existing): `PdfHost.module.css:1`, `PdfHostUi.tsx:24-25`,
    `ExportHostUi.tsx:23` and `ExportSheet.module.css:283`.
- **Evidence:**
  - The geometry table below.
  - The note's own table (`T10a.md:50-58`) puts `export-host-pills` on the toast's row. At 1180x820 both are at
    y 700 with height 44. At 320x800 the toast is at 74.17, 680 and the export stack at 20, 680, 280 x 44.
  - In the screenshots `.shots/T10a-review/after-all-*.png`, "Restored to Work" shows only faintly through the PDF
    error pill.
  - A sighted student misses the toast while a PDF pill shows. VoiceOver still announces it through the live
    region.
- **Suggested fix:**
  - Correct decision 1: the pills share the toast's row and cover it, the overlap is pre-existing, and it is a
    follow-up.
  - The coordinator should add a KNOWN_ISSUES entry and a follow-up task (PF-1). That task stacks the pills one row
    above the toast, or lifts the toast while a pill shows, and fixes the four comments.

### 5. nit (latent): the fallback section is chosen during render, before the host has registered

- **File:** `src/ui/overlays/NotificationsRegion.tsx:139-145`, with `:80-81`.
- **What is wrong:**
  - `NotificationsPortal` decides on its standalone fallback section from `hostCount` during render.
  - `NotificationsRegion` raises `hostCount` only in its layout effect.
  - So the pill renders in a fallback section first and then remounts into the region in two cases: a region and an
    active consumer mount in the same commit, or a consumer shows a pill before any region mounts.
- **Evidence:**
  - Probe P3 (StatusHost and an active PdfHostUi in one render): a fallback section is added, then the region's
    section, then the fallback is removed. The pill remounts and its message is announced twice.
  - Probe P4 (a pill shown, then StatusHost mounted): the pill remounts, focus on its Cancel button is lost, and the
    message is announced once more.
  - By code reading, the app cannot reach this today. The pill hosts register lazily, on their first notice
    (`src/features/pdf/hostStore.ts:162-178`, `src/features/export/host.ts:25-35`, `src/app/compose.ts:172,195`), long
    after StatusHost has mounted. StatusHost and the Slot are siblings without keys in `OverlayHost`
    (`src/app/App.tsx:241-244`).
  - A remount of the overlay subtree, for example an error-boundary reset, would make it reachable.
  - The note says a pill "never renders twice, flashes, or creates a duplicate `<section>`" (`T10a.md:34`). That
    holds only for the current mount order.
- **Suggested fix:** optional.
  - Render `null` until a layout effect has confirmed `hostCount === 0`.
  - Or drop the fallback and wrap the isolated tests in a `NotificationsRegion`.
  - Either way, qualify the note's sentence.

### 6. nit: the order of the two pill stacks now follows which one appeared first

- **File:** `src/ui/overlays/NotificationsRegion.tsx:113,139-141`.
- **What is wrong:**
  - Every consumer portals into the one target `<div>`. So the DOM order of `pdf-host-pills` and
    `export-host-pills` follows the order in which they appeared.
  - That DOM order also decides which stack paints on top, since they share a row and `--z-toast`.
  - Before T10a, each host rendered its stack inside its own `app.overlay` fill. The order was then the fill order
    (`src/app/slots/index.tsx:118-122`), which is fixed once both hosts have registered.
  - The ruling asked that the paint order of the equal-z layers stay as it is now.
  - This matters only while an import and a backup run at the same time.
- **Evidence:** probe P6 (unit test, head) shows the order following appearance. For the base, the order comes from
  code reading.
- **Suggested fix:** optional. Give each consumer a fixed target, for example with an `order` prop that picks one
  of two target divs, or record the change in the note.

### 7. nit: `a11y.notifications` has no `// src:` comment and reads as an ia.md §5 key

- **File:** `src/ui/strings/en.ts:364`.
- **What is wrong:**
  - The U1 block header (`en.ts:353`) says every key has a `// src:` comment. The new key has none.
  - It sits right under the `// src: docs/design/ia.md §5` line of `a11y.notebookCanvas`, so it reads as a §5 key.
    Its row is in §8 (`docs/design/ia.md:267`).
  - The coordinator's item 7 asked whether this misleads. Yes, mildly: a reader who checks §5's landmark list
    (`ia.md:186-191`) will not find it there.
  - The value, the §8 row and the `strings.test.ts` parity are correct. No other copy changed.
- **Suggested fix:** add `// src: docs/design/ia.md §8` above the key. As a docs follow-up, name the Notifications
  landmark in ia.md §5.

### 8. nit: stale comment in test 3

- **File:** `e2e/t10a-notifications.spec.ts:133`.
- **What is wrong:** the comment says "Keep the PDF pill open by focusing its action button", but the test never
  focuses anything.
- **Suggested fix:** remove the comment, or do what it says, as part of the fix for issue 1.

## Deliverables (task message and ruling)

| Deliverable | Status | Evidence |
|---|---|---|
| Exactly one "Notifications" landmark while anything shows, none when empty | Done | status.test.tsx:323 and :402-436, the landmark-removal step from :470; E2E tests 1-3 (`toHaveCount(1)`, then 0); app-flow MutationObserver: at most 1 section |
| Module store with `useSyncExternalStore`, reset between tests | Done | NotificationsRegion.tsx:77,130; `cleanup()` runs before `resetNotificationsRegion()` in status.test.tsx:34-44, overlays.test.tsx:22-28 and ExportHostUi.test.tsx:110-117 |
| Section wraps `.host`, never sits inside it; pills come after `.host` | Done in code, not pinned by a test | StatusHost.tsx:71-93, NotificationsRegion.tsx:111-114; issue 3 |
| `StorageFullSheet` (and `PasswordDialog`, `ExportSheet`) outside | Done | StatusHost.tsx:94, status.test.tsx:398-399, PdfHostUi.tsx:31-33 |
| A consumer is active only while it renders a pill | Done | PdfHostUi.tsx:34-41, ExportHostUi.tsx:34-39; M5 killed |
| No double render, flash or remount; focus kept | Done in the app flow; only partly tested | MutationObserver probe; P1, P2, P5; issue 2 (toast and banner untested), issue 5 (latent) |
| Fallback section only when no region is mounted | Done in the app; the same-commit case is latent | issue 5 |
| Unit test: StatusHost and both hosts active find exactly one region | Done | status.test.tsx:402-436 |
| Each toast announced once through the single polite live region; banner roles unchanged | Done; the test that turns red on a double announcement is missing | P1, P7, M6 killed; M8 stayed green (issue 2) |
| Geometry identical at 1180x820, 820x1180 and 320x800 | Done | my before/after table; byte-identical screenshots |
| `region` exception removed from `checkTip` | Done | gestures-touch diff; no `disableRules` left in the spec |
| E2E: a toast and an import pill together pass axe | **Partly**: fails on WebKit | issue 1 |
| Existing pill specs run on the three projects | Done | b7-pdf and gestures-touch on all three (webkit-portrait is filtered out by each spec) |
| `a11y.notifications` and its ia.md §8 row | Done (comment nit) | en.ts:364, ia.md:267; issue 7 |
| The note lists the two new paths and the reason for each | Done | T10a.md:11-12 |

## The builder's note: deviations and proposals

- **Approved extra paths (`T10a.md:11-12`):** agree. They are used as approved, and the `ExportHostUi.test.tsx` edit
  is within the brief.
- **Decision 1 (`:28`):** the coexistence point is right, and so is the `landmark-unique` reason for one shared
  section. "One row above" is wrong (issue 4).
- **Decision 2 (`:31-36`):** agree with the structure.
  - The DOM-order claim holds for the pills relative to `.host` and the toast (verified). It does not hold between
    the two stacks (issue 6).
  - "Never renders twice" at `:34` is true only for the current mount order (issue 5).
- **Decision 3 (`:39-40`):** agree. Verified by P7, M6 and `SafetyBanner.tsx:256-257`.
- **Decision 4, geometry (`:43-58`):** I reproduced it independently, and the boxes are identical.
- **Decision 5, bundle (`:61`, +0.41 kB gz):** not re-measured (unverified).
- **"Open issues: None" (`:83`):** disagree, because of issue 1. PF-1 also deserves a KNOWN_ISSUES entry.
- **KNOWN_ISSUES line 273 (`:86`):** agree that it can move to Resolved once issue 1 is fixed.
- **KNOWN_ISSUES line 750 (`:87`):**
  - Agree for the landmark half, since the interrupted-import notice is a StatusHost toast.
  - The width half is plausible from the CSS: `Overlays.module.css:386-389` now uses the edge-band and `max-content`
    form. I did not check it at 320 pt (unverified).
  - Lines 279-283 (the 50vw cap) look stale for the same reason.

## Mutation table

- Unit tests only, in a /tmp copy of HEAD (`/tmp/t10ar-mut`, deleted after the review). No mutation was run through
  E2E.
- Each run covered 52 tests: `src/ui/overlays/overlays.test.tsx`, `src/app/status/status.test.tsx`,
  `src/features/export/ui/ExportHostUi.test.tsx`, `src/ui/strings` and `src/ui/status/SafetyBanner.test.tsx`.

| ID | Mutation | File:line | Result |
|---|---|---|---|
| M1 | Section always rendered, an empty landmark (`if (false && …)`) | NotificationsRegion.tsx:106 | RED, 3 failed: overlays "omits the Notifications landmark…" (:898), status.test.tsx :323 and :402 |
| M2 | A pill host renders a second `<section aria-label="Notifications">` | PdfHostUi.tsx:36-39 | RED, 1 failed: status.test.tsx :402 |
| M3a | Portal target placed before `{children}` | NotificationsRegion.tsx:112-113 | RED, 2 failed: overlays :898, status.test.tsx :402 |
| M3b | Portal target and section inside `.host` (a wrapper div with the `.host` class; test id moved to an inner div) | StatusHost.tsx:71-93 | **stayed green** (issue 3) |
| M4 | Label key changed to `a11y.notebookCanvas` | NotificationsRegion.tsx:111,145 | RED, 5 failed, including the ExportHostUi backups-pill test |
| M4b | `en.ts` value changed to 'Alerts' | en.ts:364 | RED, 6 failed, including the `strings.test.ts` ia.md §8 parity test |
| M5 | A pill host never registers as active (`consumerCount + 0`) | NotificationsRegion.tsx:133 | RED, 2 failed |
| M6 | Toast root given `aria-live="polite"` | ToastPill.tsx:101-102 | RED, 1 failed: status.test.tsx :323 |
| M7 | `{children}` keyed by `consumerCount`, so the toast and `.host` remount when a pill comes or goes | NotificationsRegion.tsx:112 | **stayed green** (issue 2) |
| M8 | ToastPill announces twice | ToastPill.tsx:74 | **stayed green** (issue 2) |

7 of 10 mutations were killed. Of the six the task asked for, five were killed. The sixth, "portal target inside
`.host`" (M3b), survived. M3a, the nearest variant, was killed.

## Probes (a temporary unit test in /tmp, run on the head)

- **P1, PASS:** each message is announced exactly once while the others come and go. The messages were the toast,
  "Importing PDF · 0 of 4 pages", "Exporting PDF backups · 0 of 2 notebooks", "Update ready" and "PDF backups
  exported". The toast element keeps its identity.
- **P2, PASS:** focus stays on the Update ready banner's button, and on a toast's action button, while the PDF and
  backup pills come and go. The element identity is kept too.
- **P3, latent:** StatusHost and an active pill mount in one render. The pill shows in the fallback section, then
  moves into the region: it remounts and is announced twice (issue 5).
- **P4, latent:** a pill shows in the fallback, then StatusHost mounts. The pill remounts, focus is lost, and the
  message is announced once more (issue 5).
- **P5, PASS:** under React StrictMode (React 19.3.1) there is one region, focus stays on the PDF Cancel button as
  other notifications arrive, and the landmark is removed when empty.
- **P6:** the DOM order of the two pill stacks follows the order in which they appeared (issue 6).
- **P7, PASS:** the section has no `aria-live` and no alert, status or log role. The document has exactly one
  `aria-live` node, the LiveRegion.

## Geometry, taps and paint order (chromium-landscape, base `6091088` vs head)

- **Setup:** a temporary spec under /tmp, run against a `git archive` of each tree. The base tree used a `cp -al`
  copy of `node_modules`.
- The spec shows the Update ready banner, the "Restored to Work" toast and the `corrupt.pdf` error pill together on
  Trash.
- Boxes are `x, y, width x height` in CSS px. **Every box is identical before and after.**

| Element | 1180x820 | 820x1180 | 320x800 |
|---|---|---|---|
| `.host` (Update ready) | 20, 84, 1140 x 62 | 20, 84, 780 x 62 | 20, 104, 280 x 129.98 |
| StatusHost toast | 504.17, 700, 171.64 x 44 | 324.17, 1060, 171.64 x 44 | 74.17, 680, 171.64 x 44 |
| `pdf-host-pills` | 20, 673.33, 1140 x 70.67 | 20, 1033.33, 780 x 70.67 | 20, 426.64, 280 x 297.36 |
| PDF error pill | 370, 673.33, 440 x 70.67 | 190, 1033.33, 440 x 70.67 | 20, 426.64, 280 x 297.36 |
| `export-host-pills` (in progress; measured alone, from a copy of b7 [SYNC-3]) | 20, 686, 1140 x 58 | 20, 1046, 780 x 58 | 20, 653.33, 280 x 70.67 |

- **Paint order:** `elementsFromPoint` at the toast's centre, and at the PDF pill's centre, returns the PDF pill
  first. The result is the same before and after at all three sizes, so where the layers overlap, the paint order is
  unchanged.
- **Landmarks** (MutationObserver, app flow):
  - Before T10a there are no sections.
  - After, there is 1 while anything shows (maxSections 1, sectionAdds 1), and none once everything closes.
  - On both trees the PDF pill was added once and the toast twice, so nothing remounts.
- **Taps:** the banner's "Later" and the pill's "Choose another file" both still work (the file chooser opened).
- **Screenshots:** `.shots/T10a-review/{before,after}-all-{1180x820,820x1180,320x800}.png`. I opened all six.
  - Each before/after pair is byte-identical (sha256 170c239f…, a5956901… and eab50a37…).
  - The toast shows only faintly through the PDF pill (issue 4).
  - At 320x800 the PDF error pill's message is squeezed into a narrow column (PF-2).

## Scope and composition

- **Scope:** `git diff --name-only 6091088...HEAD` lists 13 files (+699, −35). All are within the brief, the ruling
  or the approved extra paths, and no CSS file changed:
  - `docs/design/ia.md`, `docs/notes/T10a.md`
  - `e2e/gestures-touch.spec.ts`, `e2e/t10a-notifications.spec.ts`
  - `src/app/status/StatusHost.tsx`, `src/app/status/status.test.tsx`
  - `src/features/export/ui/ExportHostUi.tsx`, `src/features/export/ui/ExportHostUi.test.tsx`
  - `src/features/pdf/ui/PdfHostUi.tsx`
  - `src/ui/overlays/NotificationsRegion.tsx`, `src/ui/overlays/index.ts`, `src/ui/overlays/overlays.test.tsx`
  - `src/ui/strings/en.ts`
- **Composition** (`git merge-tree --write-tree --name-only HEAD <branch>`):
  - `Kav-1n/q3-faults` (e6bee1e) conflicts in `docs/KNOWN_ISSUES.md`. The same conflict appears against the base
    `6091088`, so it is not T10a's (PF-3).
  - Clean: `Kav-1n/d4a-tokens` (dafdd55), `Kav-1n/t9a-anothertab` (0dec81d), `Kav-1n/t10c-tests` (2bb8c17),
    `Kav-1n/d4b-library` (d897c0b) and `Kav-1n/t10b-elements` (f350ce4). T10b also touches overlays.test.tsx and
    Popover.tsx, but merges without a textual conflict.
  - D4b's status-host move is CSS only: `.host` selectors in `StatusHost.module.css`, with `:root:has(…)` and
    pinned-sidebar insets. They still match `.host` inside the section, and no element moves, so the change cannot
    cause a remount.

## Checked and fine

- **Structure:** one `region "Notifications"` (seen in the WebKit aria snapshot) wraps `.host` and the toast, and
  the pills follow them. The landmark is absent when empty.
- **Outside the landmark:** `StorageFullSheet` (StatusHost.tsx:94), `PasswordDialog` and `ExportSheet`.
- **Consumers** mount `NotificationsPortal` only while they show a pill.
- **Announcements:** no `aria-live` or role was added, and there is one LiveRegion. ToastPill still announces through
  `announce()`, once per message (P1, P7, M6).
- **SafetyBanner roles are unchanged** (`SafetyBanner.tsx:256-257`): `alert` for `cantSave`, otherwise `region` with
  its title. The nested named regions pass axe `region` and `landmark-unique` in tests 1-2 on all three projects.
- **axe coverage:** `expectNoAxeViolations` includes `best-practice` in its tags (`e2e/support/axe.ts:8-15`), so
  `region` and `landmark-unique` run. Neither the new spec nor `gestures-touch.spec.ts` passes `disableRules` any
  more.
- **Strings:** one new key and its §8 row. `strings.test.ts` parity is green, and no other copy changed.
- **Store:** decrements are clamped at 0 (NotificationsRegion.tsx:83,135), and the tests reset the store after
  `cleanup()`.
- **React 19.3.1 StrictMode** double-mounting is handled (P5).
- **GalleryScreen:** its dev-only inline toast sits inside `<main>`.
- **z-index:** no other `app.overlay` fill uses `--z-toast`. The only other `--z-toast` user,
  `src/app/pwa/installHint.module.css`, renders in the base content, so its order is unchanged.
- **D4b** is compatible (see above).

## Unverified

- VoiceOver on a real iPad: the rotor entry, the reading order, and how nested named regions are spoken.
- Landmark exposure in real Safari on iPadOS. Only Playwright WebKit was checked.
- The bundle size claim (+0.41 kB gz).
- The width half of KNOWN_ISSUES line 750, at 320 pt.
- The export pill and the StatusHost toast together in E2E. The export pill was measured only alone.
- Mutations through E2E, and train 10's full CI.
- Which E2E flow can raise a StatusHost toast with an action (the preferred fix for issue 1).

## Pre-existing findings (not counted)

- **PF-1 (UX):** StatusHost toasts are hidden behind the PDF import and backup pills. The pills share the toast's
  row and z-index and come later in the DOM (issue 4; `PdfHost.module.css:4-9`, `ExportSheet.module.css:286-291`,
  `Overlays.module.css:382-391`). Users miss "Restored to Work" and other toasts while a pill shows. Suggested: a
  KNOWN_ISSUES entry and a follow-up task.
- **PF-2 (layout at 320 pt):**
  - The PDF error pill squeezes its message into a column about 85 px wide, with mid-word breaks ("Could n't",
    "corru pt.pdf", "dama ged", "unsup ported").
  - The cause is that "Choose another file" keeps its full width.
  - Seen in `after-all-320x800.png`, and identical on the base.
- **PF-3:** `Kav-1n/q3-faults` conflicts with the base in `docs/KNOWN_ISSUES.md`, independently of T10a.

## Clean-up

- All probe specs, the mutation copy and the base tree lived under /tmp (`/tmp/t10ar-base`, `/tmp/t10ar-mut`,
  `/tmp/t10ar-mt.txt`). They are deleted after this review.
- The worktree's `test-results/` (gitignored Playwright output) stays in place.
