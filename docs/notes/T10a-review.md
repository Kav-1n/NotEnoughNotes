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

## Re-check 1

VERDICT: FIX NEEDED (0 blocker, 0 major, 1 minor, 1 nit)

| | |
|---|---|
| Reviewer | the same reviewer as above |
| Task | `task_bf756e839f81`, dispatch `ctx_9b50a45ce37b`, merge train 11 |
| Base, head | `f66a33c` (this review), `ccf1af2` |
| Commits | `c92e080` test(status), `6d92000` test(e2e), `ccf1af2` docs(notes) |
| Date | 2026-12-09 UTC. Checks ran 08:37-08:50 with a server load average of 45-60 |

### Summary

The fix round does what the review asked, within the scope the coordinator set. Issues 1, 2, 3, 7 and 8 are fixed,
and issue 4 is fixed in the note with one wording slip (R1-2). The three mutations that survived the review now turn
the new unit tests red. Test 3 passed 3 of 3 runs on each WebKit project, and the whole spec passed on
chromium-landscape, all on a fresh build of `ccf1af2`.

Moving test 3 to the editor's tip toast loses no coverage that matters, and the tip is not fragile. One new risk
remains in test 3 (R1-1): the PDF error pill's 8 s timer runs unpaused while the editor opens, with 3.2-4.7 s to spare
at this load. One added line in the test removes it, and I verified that line.

**Counts:** 0 blocker, 0 major, 1 minor, 1 nit.

### Issue status

| Issue | Status | Evidence |
|---|---|---|
| 1 (major) | Fixed | Test 3 raises the finger-draw tip, an action toast that stays up at least 8 s (`ToastPill.tsx:28,63-65`). `drawBtn.focus()` at `e2e/t10a-notifications.spec.ts:186-187` pauses it without any hit-test, and `:188` hovers the PDF pill. Test 3 passed all 7 of its runs (see the checks table). R1-1 is a new, smaller timing risk in the same test. |
| 2 (minor) | Fixed | New test at `status.test.tsx:485-548`. It shows the Update ready banner and a toast, keeps the toast element and the focused "Later" button, then starts and ends a PDF import and a backup run. After each step it checks that the first `nen-toast-pill` is still the toast element, that "Later" still has focus, and that `getLiveRegionSnapshot().seq` rose by exactly 1 per new message (+1 to +5, then still +5 once the pills close). The landmark is gone at the end. M7 and M8 now fail it. |
| 3 (minor) | Fixed | `status.test.tsx:451-464` makes all five checks the review listed: the `host` class, `statusHost.parentElement === region`, `region.parentElement === container`, `contains` false for both stacks, and FOLLOWING set with CONTAINED_BY 0 for both. M3b now fails it. |
| 4 (minor) | Fixed, with a wording slip (R1-2) | Decision 1 (`T10a.md:28`) now says that both pill stacks share the toast's row and `--z-toast`, come later in the DOM and cover the toast, that this is pre-existing, and that PF-1 tracks it. The four older code comments are untouched, as the coordinator ruled. |
| 5 and 6 (nits) | Deferred | Left as follow-ups by the coordinator, and the note says so (`T10a.md:100`). |
| 7 (nit) | Fixed | `// src: docs/design/ia.md §8` at `en.ts:364`, above `'a11y.notifications'` (now `:365`). `strings.test.ts` passes. |
| 8 (nit) | Fixed | The stale comment is gone. The new comments at `:124`, `:145`, `:152`, `:157`, `:182`, `:185` and `:193` describe the new flow. |

### Scope

- `git diff --name-only f66a33c..ccf1af2` lists 4 files (+162, −22), the four the coordinator named. No CSS and no
  product code changed:
  - `e2e/t10a-notifications.spec.ts`: the imports at `:7` and `:11`, and test 3 (`:118-201`). Tests 1 and 2 are
    unchanged.
  - `src/app/status/status.test.tsx`: the import at `:16`, `const { container } = render(` at `:403`, the DOM-order
    block at `:451-464` and the new test at `:485-548`.
  - `src/ui/strings/en.ts`: one comment line at `:364`.
  - `docs/notes/T10a.md`: decision 1 at `:28`, and the "Fix round 1" section at `:89-109`.
- The four older pill comments (`PdfHost.module.css:1`, `PdfHostUi.tsx:24-25`, `ExportHostUi.tsx:23`,
  `ExportSheet.module.css:283`) are unchanged.
- The note's claims match what I reproduced: the mutation results, 7 files and 53 tests, and 3 of 3 runs for each E2E
  command.

### Light checks

All checks ran in the worktree, in the foreground, one at a time, with `. scripts/env.sh`, `nice -n 10`, `timeout`,
`E2E_PORT=5947` and `--workers=2` / `--maxWorkers=2`. No full CI and no queued run.

| Check | Result |
|---|---|
| `check-changed.sh -b 6091088 -V` | PASS: 14 changed files, 11 of them code. Prettier, ESLint `--cache` and the four incremental `tsc` projects |
| `npx vitest run src/app/status src/ui/overlays src/ui/strings src/features/export/ui/ExportHostUi.test.tsx src/ui/status/SafetyBanner.test.tsx --maxWorkers=2` | PASS: 7 files, 53 tests |
| `npm run build:e2e` (clean tree at `ccf1af2`) | PASS, 08:39:18-08:39:26 |
| test 3 (`-g "PDF-1"`), webkit-landscape, `--repeat-each=3` | 3 passed (51.4 s; runs of 26.8, 27.1 and 19.1 s) |
| test 3, webkit-portrait, `--repeat-each=3` | 3 passed (48.1 s; runs of 24.1, 25.7 and 19.0 s) |
| whole spec, chromium-landscape | 3 passed (26.5 s; tests of 5.5, 9.4 and 17.6 s) |

**Fresh build (item 5).** The builder's `dist-e2e` dated from 08:28:47, before its commits at 08:33. I rebuilt it from
the clean tree at `ccf1af2`, and `dist-e2e/index.html` then had the mtime 08:39:22.563. All three E2E runs came after
that build (08:39:34-08:42:54) with no source change in between, and each log records HEAD `ccf1af2` and that mtime.
Playwright starts its own `vite preview` of `dist-e2e` with `reuseExistingServer: false` and `--strictPort`
(`playwright.config.ts:56-63`). Port 5947 was free before each run, so no older server could answer.

### Mutations (item 2)

- Unit tests only, in a /tmp copy of `ccf1af2` (`/tmp/t10ar2-mut`, a `git archive` with `node_modules` linked to the
  worktree's).
- Each run covered `status.test.tsx` and `overlays.test.tsx` (33 tests). Unmutated, all 33 passed. Each file was
  restored and checked identical to HEAD after its run.

| ID | Mutation | File:line | Result |
|---|---|---|---|
| M7 | `{children}` keyed by `consumerCount`, so the toast and `.host` remount when a pill comes or goes | NotificationsRegion.tsx:112 | RED, 1 failed: the new test at `status.test.tsx:517` (`expected 5 to be 3`: the banner and the toast were announced again) |
| M8 | ToastPill announces twice | ToastPill.tsx:74 | RED, 1 failed: the new test at `:506` (`expected 3 to be 2`) |
| M3b | Section and portal target inside a `.host` wrapper; test id moved to an inner div | StatusHost.tsx:71-93 | RED, 2 failed: the landmark test at `:452` (`expected '' to contain 'host'`), and the new test at `:508` as a knock-on |

The knock-on comes from pre-existing test isolation, and I do not count it. The landmark test stops at `:452` with
its 4-page import still running. `resetPdfHostForTests()` (`src/features/pdf/hostStore.ts:184-187`) clears only
`hostUi` and `registeredWith`, not the import pills, so "Importing PDF · 0 of 4 pages" leaks into the next test,
which then finds two `nen-toast-pill` elements. This happens only after another test has already failed.

### The editor-tip choice (item 4)

**Coverage: acceptable for T10a.**

- The landmark does not depend on the route. StatusHost and the `app.overlay` Slot are siblings in `OverlayHost`
  (`src/app/App.tsx:241-244`), so one section wraps the toast and the pills in the library and in the editor alike.
  Test 3 still proves what it is for: both items in one landmark, axe clean in light and dark, and the unmount.
- No other E2E shows a toast together with a pill in the library. `b7-pdf.spec.ts` shows pills, and its
  interrupted-import notice (`:944-978`) shows a toast alone. The unit test at `status.test.tsx:402` covers all three
  hosts in one landmark, with no route at all.
- The move did not step around PF-1, because the pill covers the toast in the editor too (R1-2). Neither the old test
  nor the new one proves that the toast can be seen; that belongs to PF-1. I suggest that PF-1 adds an E2E hit-test
  (`elementFromPoint` at the toast's centre returns the toast) in the library and in the editor without bottom chrome.

**The tip: not fragile in itself.**

- Each test gets a fresh browser context: no tip has been shown yet, no pen has been seen, and `tips.enabled`
  defaults to true (`src/app/services/device/keys.ts:353`).
- The B13 scheduler takes the tip (`src/app/onboarding/install.ts:154-156`) and shows at most one tip per session
  (`src/app/onboarding/tips.ts:18,99,153`). Nothing else in this flow can claim that one tip first. Only one notebook
  is opened (`tipFocus` needs two), and there is no undo tap (`tipUndo` needs three), no key press (`tipShortcuts`)
  and no tool switch (`tipRadial`, `tipPreviousTool`).
- In the probe below, the tip appeared 136-180 ms after the drag, on both WebKit projects.
- **T11c's quiet delay:**
  - The live region's messages were "Opening library…", then the PDF error, then the tip. Opening the editor
    announced nothing, and the PDF error came 2.5-4.2 s before the tip. So at this load a 1.5 s quiet rule adds no
    delay.
  - On a fast machine it could add up to about 1.5 s, well inside the 15 s expect timeout that `:180` uses
    (`playwright.config.ts:39`).
  - It cannot make R1-1 worse, because it only delays runs that are already fast.
  - `Kav-1n/t11c-tips` has no T11c commit yet (it points at train 10's `0d364a2`), so this is **unverified** against
    T11c's code.
- **Coupling:** if a later change makes another tip fire earlier in this flow, test 3 loses its toast. It would fail
  clearly at `:180`, not flake.

**Probe:** a copy of test 3 under /tmp, with a MutationObserver on the pill, the tip and the live region, plus
`elementFromPoint`. It ran 3 times on each WebKit project against the same fresh build, and every run passed.

| | webkit-landscape (load about 50) | webkit-portrait (load about 60) |
|---|---|---|
| PDF error pill shown and unpaused before the hover at `:188` | 4097, 4782 and 4471 ms | 3261, 3501 and 3949 ms |
| Margin left of the pill's 8 s | 3.2-3.9 s | 4.0-4.7 s |
| `--nen-editor-bottom-clearance` in the editor | unset | unset |
| Tip toast box | 370, 686, 440 x 58 | 190, 1046, 440 x 58 |
| PDF error pill box | 370, 673.33, 440 x 70.67 | 190, 1033.33, 440 x 70.67 |
| `elementFromPoint` at the hover point, the toast's centre and its Draw button | the PDF pill, at all three | the PDF pill, at all three |

Opening the editor (from `page.goto` until `__nen.editor` exists) took 1.9-3.0 s of the unpaused time.

### New issues

#### R1-1. minor: the PDF error pill's 8 s timer runs unpaused while the editor opens

- **File:** `e2e/t10a-notifications.spec.ts:149-188`.
- **What is wrong:**
  - The `corrupt.pdf` error pill has a retry action (`src/features/pdf/import.ts:362-364`), so it closes 8 s after it
    appears (`ToastPill.tsx:28,63-65`). Only a hover or focus pauses it.
  - Test 3 first pauses it at `:188`. Before that come the navigation (`:153`), `waitForEditorReady` with a 30 s
    budget (`:154`), the drag, the tip and three assertions.
  - So if the editor takes more than about 6 s to open, the pill closes and the test fails at `:155` or `:181`, even
    though the editor wait itself allows 30 s.
- **Evidence:**
  - The probe above: 3.2-4.7 s of the 8 s were left at load 50-60, and opening the editor took 1.9-3.0 s of the
    unpaused time.
  - `e2e/support/settle.ts:43` records that a WebKit reopen takes about 5 s at load 35-50, and train CI runs under
    load. CI runs this untagged spec on both WebKit projects.
  - Control (webkit-landscape, load about 52): with a 9 s wait added after the editor is ready, the pill was gone
    (count 0).
- **Suggested fix (test only):** pause the pill as soon as it shows. Add
  `await hoverToPause(page, pdfPills.getByTestId('nen-toast-pill'));` after `:150`, and keep `:188`.
  - The pill stack's position does not depend on the route (`PdfHost.module.css:2-9`), so it stays under the pointer
    when the editor opens.
  - `fingerSequence` dispatches synthetic pointer events (`e2e/support/fingers.ts:546-567`, via `pointerSequence` at
    `:474`) and never moves the mouse, so the hover holds until `:197` moves it away.
  - Verified on webkit-landscape at load about 52: with that line and the same 9 s wait, the whole of test 3 passed
    (37.7 s), including the tip, axe in light and dark, and the unmount.

#### R1-2. nit: the note says the pills cover the toast "outside the editor"; they cover it in the editor too

- **File:** `docs/notes/T10a.md:28` (decision 1) and `:98` (the issue 4 row).
- **What is wrong:**
  - Both say the overlap happens outside the editor, where `--nen-editor-bottom-clearance` is 0.
  - The clearance is also 0 in the editor whenever no bottom chrome shows: no audio banner, no audio overlay and no
    bottom-docked toolbar (`src/features/audio/ui/bottomClearance.ts:47-57` then removes the property). Test 3 runs in
    that state.
  - The slip started in this review: issue 4 says the clearance "is 0 outside the editor" (lines 158-160 above).
- **Evidence:** the probe table above. In the editor the clearance is unset, the tip toast lies inside the PDF error
  pill's box, and `elementFromPoint` returns the pill at the toast's centre and over its Draw button.
- **Suggested fix:**
  - In decision 1 and the issue 4 row, say "whenever `--nen-editor-bottom-clearance` is 0 (in the library, and in the
    editor with no bottom chrome)".
  - For the coordinator: the PF-1 entry on train 10 (`Kav-1n/train-10:docs/KNOWN_ISSUES.md:280-287`, "Outside the
    editor, …, which is 0 in the library") needs the same widening. It should also say that a pill blocks taps on a
    covered toast's action button: while the PDF error pill shows, the tip's "Draw" cannot be tapped.

### Unverified (re-check 1)

- T11c's real code (its branch has no T11c commit yet).
- The R1-1 fix on webkit-portrait and chromium-landscape. I verified it only on webkit-landscape.
- Real Safari on iPadOS and VoiceOver, as in the review.
- Train 11's full CI.

### Clean-up (re-check 1)

- `/tmp/t10ar2-mut` (the archive copy with its copied `dist-e2e`, the mutation script and the two probe specs) is
  deleted after this re-check. Its `node_modules` was only a link to the worktree's, which stays.
- No server is left on port 5947.
- The worktree's `dist-e2e` (my fresh build) and `test-results/` are gitignored and stay.
