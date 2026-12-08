VERDICT: PASS (re-check 2)

# B3x review: Pencil tool, Study Tape, Zoom Box (independent reviewer)

- **Commit reviewed:** `4b29836`, the builder's final head on `Kav-1n/b3x-ink-extras`. This note sits on
  `Kav-1n/b3x-review`, a child of that commit.
  - Diff: `git diff de921e1 4b29836 -- src e2e docs/notes/B3x.md`, 44 files, +3,795/−15.
  - Non-merge commits: `1434953`, `08b5cd4`, `777d86e`, `8df1a50`, `5940a1e`, `4b29836`.
  - The base is B12's `de921e1`. The merge `0baf023` brought in docs only. Both are coordinator exceptions.
- **Reviewer:** claude-opus-5-5 on Antigravity, a different model family from the builder (gemini-4-neon). Review
  date: 2026-12-08.
- **Scope:**
  - Deliverables 1–18, named exceptions 1–6, rulings X1–X12, and the Tests and acceptance sections of
    `docs/task-specs/B3x.md`.
  - The brief's 11 focus points.
  - B12's code is out of scope; only how B3x uses it is in.
- **Method:**
  - I read every changed file, tests included.
  - I ran `npm run build` and `npm run build:e2e` once, and the three B3x unit test files.
  - I ran `e2e/b3x-ink-extras.spec.ts` once on chromium-landscape and once on webkit-portrait (port 5922).
  - I ran 23 mutation probes. Each was restored with `git restore`; the driver lives outside the repo.
  - I wrote unit probes against the real modules: a real `createEraser` on a real page doc, real `Y.Doc`s, and the
    real zoom-box controller. They were temporary files under `src/test/__probe__b3x/`, which is not one of the
    `__probe__*` paths the brief names. I deleted them before this commit.
  - I wrote one E2E probe, `e2e/__probe__-b3x.spec.ts` (WebKit), deleted.
  - I made one targeted coverage run through `ci-slot.sh` (heavy queue ticket 134).

**Summary:**
- **Issues:** 2 blockers (1–2), 9 majors (3–11), 7 minors (12–18) and 9 nits (19–27; issue 27 is for B3's owner).
- **The Pencil is in good shape.**
  - It goes through `createPenTool('pencil', TOOL.pencil)`, so it shares the pen core.
  - Graphite 2 pt, stabiliser 0, preset code 5 and the fourth Pen Type segment (56×44 pt at 320 pt) are right.
- **Tape toggling is right.**
  - A toggle keeps the same id inside one `pages.edit`, so one `history.run`.
  - Covered strips are `FF`, revealed strips `4D`, and the D3 and D4 guards are in place.
  - My own recomputation of the default tape colour's contrast gives a worst case of 6.31 : 1.
  - Strips look right in the screenshots: opaque when covered, see-through when revealed.
- **The eraser shield breaks its one promise, "hidden ink is never erased" (spec item 6).** Three defects:
  - **Issue 1:** an erase gesture that reaches a covered strip before the ink under it erases the strip first, then
    the ink.
  - **Issue 2:** the shield takes Y.Map key order as stroke age. After a precise erase or a reload, hidden ink becomes
    erasable.
  - **Issue 3:** at a strip's edges the shield ignores the eraser radius.
  - Only one case works: pen-down inside the strip, right on the ink, with ink and tape written in one session. That
    is the only case the E2E draws.
- **The Zoom Box mostly works.** Camera save and exact restore, frame maths, auto-advance after the commit, Return
  wrapping, palm-filtered overview taps and the shrinking engine viewport are all right. Problems:
  - Return steals Enter from focused pane buttons.
  - A resting palm cancels auto-advance.
  - The overview renders in one unsliced task.
  - At 320 pt the floating toolbar covers the top of the overview.
- **Tests:**
  - WebKit E2E fails 2 of 5. It is a test bug (wrong undo modifier), not a product bug.
  - B3x's own tests cover less than both coverage thresholds.
  - 8 of 23 mutants survive.
  - About half of the spec's Playwright bullets are missing or partial.

## CI

Not run. This is a coordinator exception: ticket 131 was cancelled, and a merge train is B3x's merge CI.

## Bundle (`npm run build`, then `node scripts/check-bundle.ts` on both trees)

The base is a `git archive` of `de921e1`, built with the same `node_modules`. B12's note gives 201,526 B at `1c0908c`,
20 B away from my figure.

| Chunk (gzip) | Base `de921e1` | `4b29836` | Delta | Limit | Result |
|---|---|---|---|---|---|
| Library initial JS | 201,506 B | 201,736 B | **+230 B** | +1,024 B cap; 204,800 B absolute | PASS |
| Editor chunk | 125,743 B | 132,325 B | **+6,582 B** | 256,000 B | PASS |

- `check:bundle` reports 197.0 KB / 129.2 KB / 5.37 MB, all PASS.
- B3x's code sits in the lazy editor chunk. `installs.ts` is its only entry point, and it imports `@/engine/tape`,
  `@/engine/zoomBox` and `./inkExtras`.

## Coverage

One run through the queue (ticket 134):
`timeout 900 npx vitest run --maxWorkers=2 --coverage --coverage.include=…` over the three directories. Exactly the
three B3x test files ran: 20 tests, all passing.

| Directory | Lines | Branches | Threshold (lines / branches) | Result |
|---|---|---|---|---|
| `src/engine/tape` | 64.03 % | 44.76 % | 75 / 65 | FAIL |
| `src/engine/zoomBox` | 77.15 % | 56.33 % | 75 / 65 | branches FAIL |
| `src/engine/**` together | 71.48 % | 51.16 % | 75 / 65 | FAIL |
| `src/app/editor/inkExtras` | 47.51 % | 39.77 % | 60 / 50 | FAIL |

- **Weakest files (lines / branches):**
  - `tape/extension.ts`: 39.5 / 23.45
  - `tape/tool.ts`: 70.42 / 35
  - `ZoomBoxPane.tsx`: 41.96 / 35.89
  - `zoomBox/controller.ts`: 68.58 / 51.44
- **Strongest files:** `shield.ts` 85.71 / 86.36, `toggle.ts` 100 / 86.2, `filter.ts` 94.73 / 75, `math.ts`
  93.65 / 63.63.
- A full-suite run would add some lines through other directories' tests, for example B3's eraser tests reaching
  `shield.ts`. The full suite is CI, which I did not run. Issue 6 covers this.

## E2E

- **chromium-landscape:** 5/5 passed.
- **webkit-portrait:** 3 passed, 2 failed. Both failures are the same test bug (issue 5):
  - [b3x-ink-extras.spec.ts:118](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/e2e/b3x-ink-extras.spec.ts#L118)
    fails at `:176`. After Hide all and `ControlOrMeta+z` (`:173`), the alpha stays 255, where the test expects
    under 200.
  - [b3x-ink-extras.spec.ts:194](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/e2e/b3x-ink-extras.spec.ts#L194)
    fails at `:240`. After the eraser and `ControlOrMeta+z` (`:239`), the stroke count is 1, where the test expects 2.
  - Probe P6 shows the cause. On Linux, Playwright's `ControlOrMeta` resolves to Control, but the app's keymap
    modifier in WebKit is ⌘. ⌘Z and ⇧⌘Z undo and redo Reveal all correctly; Control+Z does nothing.
- **axe** passed in light and dark with the zoom box open, in both browsers.

## Probe table

### Behaviour probes (my own; temporary files, deleted)

| # | Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Shield over a whole gesture (item 6: "hidden ink is never erased") | Real `createEraser` and page. Older ink X (y 100, 2 pt) under newer covered tape T (24 pt), with map order and `createdAt` both correct. Eraser size 12. (a) Pen-down inside T, on X. (b) Stroke mode, approaching from below in 2 pt steps. (c) Stroke mode, pen-down inside T's left end (X out of reach), then along T over X. (d) Precise mode, approaching from below. | X survives in all four | (a) `['ink-x']`. (b) `[]`. (c) `[]`. (d) X cut at x 220 under T; T in two pieces. | **DEFECT** (issue 1) |
| P2 | Shield age is stroke order (ADR-0003 §2) after a precise erase | X `createdAt` 1000 along y 100, x 50–300. Covered T (`createdAt` 2000) over x 150–300. Precise erase (size 12) of X's visible end at x 80 gives `piece3` and `piece4`, both `createdAt` 1000, appended after T in the map. Then a stroke erase inside T at (220, 100). | T erased, `piece4` kept | Survivors `['piece3']`: the hidden `piece4` is erased with T. Control before the precise erase: `['ink-x']`. | **DEFECT** (issue 2) |
| P3 | Same after a reload or sync | X written by a `Y.Doc` with clientID 100, T by clientID 900. Both states applied to a fresh doc. | `tapeShield` drops X | Map order `['tape-t','ink-x']`; X is allowed (erasable) | **DEFECT** (issue 2) |
| P4 | Covered check and eraser radius | Strip bottom edge at y 112, hidden ink at y 110. Eraser size 24 centred at y 116 (outside the strip; the circle reaches y 104). | Ink kept | Precise: both cut (`['piece1','piece3','piece7','piece8']`). Stroke: `[]`, both deleted whole. | **DEFECT** (issue 3) |
| P5 | Enter on a focused pane button (WebKit) | Focus "Close zoom box" and press Enter, then focus "Zoom in" and press Enter | Close closes; Zoom in zooms | The pane stays open and the frame top moves 0 % → 43.92 % (`zoomBox.newLine`). Zoom in moves it 43.92 % → 56.04 % (new line again). Space still works. | **DEFECT** (issue 4) |
| P6 | Tape undo and redo in WebKit with the app's modifier | Reveal all, then ⌘Z, ⇧⌘Z, Control+Z | ⌘Z undoes, ⇧⌘Z redoes | As expected. Control+Z leaves the alpha at 77 (no-op). | OK. The E2E failures are a test bug (issue 5). |
| P7 | Auto-advance with a resting palm | Real controller and filter. A `pointerdown` (id 7) on the overlay parent (a palm B12 rejects), then a stroke ending in the advance zone. | The frame advances | xPt 0 → 0, still 0 after the palm lifts. Control without the palm: 0 → 176. | **DEFECT** (issue 7) |
| P8 | Contact set after a pointer ends elsewhere | `pointerdown` on the host, `pointerup` dispatched outside it | Contact count back to 0 | The id stays in the set for good. Auto-advance and the overview refresh stop until the controller is destroyed. | **DEFECT** (issue 7), unverified on iPad |
| P9 | Close reveals the last frame (item 11) | 3 × `newLine` on p1, then close | Exact restore, then the last frame revealed | `restore` is exact (topPt 0), but `reveal` is called 0 times. Across pages it is called once. | **DEFECT** (issue 12) |
| P10 | 44 pt targets in the pane (WebKit, 320 and 1180 pt) | Bounding boxes of every pane control | ≥ 44×44 | Move left/right, Zoom out/in and Close are 44×44, New line 92×44, the switch 52×44 | OK |
| P11 | Pencil segment at 320 pt | Pen options at 320×820 | 4 segments ≥ 44 pt, inside the dialog | Ballpoint, Fountain, Fineliner and Pencil are each 56×44, inside a dialog at x 20, width 280 | OK |
| P12 | Engine viewport below the pane | Pane bottom compared with the `.viewport` top | The viewport starts at the pane bottom and shrinks | 320×820: pane 0–271, viewport y 271, h 549. 1180×820: pane 0–255, viewport y 255, h 565. | OK |
| P13 | Focus when the pane opens and closes | Open from More; close with the pointer | Focus goes into the pane, then back to the trigger | Open: focus stays on "More options". Close: focus drops to `body`. | **DEFECT** (issue 17) |
| P14 | Layout at 320 pt against the toolbar | WebKit screenshot `webkit-portrait-zoombox-w320` (gitignored `.shots/B3x-review/`), plus 507, 1024, 1366 and dark | Nothing overlaps the toolbar | The compact floating toolbar (bottom ≈ 95 px) covers the top ≈ 15 px of the overview (top ≈ 80 px). No overlap at 507, 1024, 1366 or in landscape. | **DEFECT** (issue 11) |
| P15 | Default tape contrast (item 9) | Recomputed in Python with the WCAG formula. Lavender `#7151B8` (dark `#BCA5F2`) at `4D` over each paper, Obsidian ink drawn over the strip and seen through it. | ≥ 4.5 : 1 | Over / through: white 11.26 / 8.54, ivory 10.61 / 8.05, lavenderMist 10.38 / 7.87, dark 7.59 / 6.31, oled 10.96 / 9.13. Matches B1p's table. | OK |

### Mutation probes (each restored with `git restore`)

Each mutant ran against the B3x test files: `src/engine/tape` and `src/engine/zoomBox`, plus `src/engine/tools` and
`src/app/editor/inkExtras` where they apply.

| # | Mutant | Result | Killed by, or the gap |
|---|---|---|---|
| M-a | A single toggle writes a new id ([toggle.ts:60](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/toggle.ts#L60)) | **SURVIVED** | Only Reveal/Hide All check the id |
| M-a2 | Reveal/Hide All write new ids | killed | 'toggleTapeOnPage and setAllTapeRevealed mutate in place, undo in one step, …' |
| M-b1 | `pages.edit` (the `history.run`) dropped in `toggleAt`, `revealAll` and `hideAll` ([extension.ts:103](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/extension.ts#L103), 126, 145) | **SURVIVED** | The undo test wraps `history.run` itself |
| M-b2 | `pages.edit` dropped in the tape-tool tap ([tool.ts:89](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tool.ts#L89)) | **SURVIVED** | No test taps with the tool |
| M-c | Reveal writes alpha `FF` | killed | 4 tests (round-trip, shield, property, page helpers) |
| M-d | Toggle accepts undecodable or non-tape strokes (D3) | killed | Page-helpers test |
| M-e1 | The tape extension ignores read-only (D4) | killed | 'tape tool forces alpha FF …; read-only disables actions' |
| M-e2 | The tape tool ignores read-only ([tool.ts:85](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tool.ts#L85), 100, 141) | **SURVIVED** | Low risk: the real `pages.edit` writes nothing when read-only ([types.ts:235-239](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/types.ts#L235-L239)) |
| M-e3 | The zoom box ignores read-only | killed | Filter and actions test |
| M-f1 | Shield: the age check is always true | killed | Truth table and property |
| M-f2 | Shield: the age comparison is inverted | killed | Truth table and property |
| M-f3 | Shield drops older tape candidates | killed | Property |
| M-g | Shield: any covered strip counts, with no contact check | killed | 'eraser contact outside the covered strip shields nothing' |
| M-h | Revealed strips shield too | killed | Truth table and property |
| M-i | The eraser bypasses `tapeShield` ([eraser.ts:57](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L57)) | **SURVIVED** | All 71 tests in `src/engine/tape` and `src/engine/tools`. By reading, only the E2E step at `:236` would catch it. |
| M-j | The tape keeps the picked alpha | killed | Tape tool test |
| M-k | The tape calls `strokeEnd.run` | killed | Tape tool test |
| M-l | `zoomBoxAdvance` consumes the stroke | killed | Filter test |
| M-m | Close skips `camera.restore` | killed | Property 'open then close restores the saved camera exactly' |
| M-m2 | Close never reveals the last frame | **SURVIVED** | Untested (issue 12) |
| M-n | The overview palm-size gate is removed | killed | `ZoomBoxPane` component test |
| M-o | Auto-advance fires during a contact ([filter.ts:33](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/filter.ts#L33)) | **SURVIVED** | E4 untested |
| M-q | The overview re-renders during a contact ([ZoomBoxPane.tsx:92](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/inkExtras/ZoomBoxPane.tsx#L92)) | **SURVIVED** | E4 untested |

- One equivalent mutant: dropping `canRender` in `toggleTapeOnPage`. The decode and tool-6 checks already imply it.
- The fast-check shield property does generate overlapping geometry: it kills M-f1, M-f2, M-f3 and M-h. But its input
  model makes array index the age, as the code does, so it cannot find issue 2. It calls the pure function once per
  case, so it cannot find issue 1.

## Issues (most severe first)

### 1. [blocker] The shield works per move batch: a gesture that reaches a covered strip before the ink under it erases the strip, then the ink

- **Where:**
  - [eraser.ts:45-86](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L45-L86):
    each pointer batch is filtered and then committed in `c.group.run`.
  - The sticky `shieldedIds` at
    [eraser.ts:21](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L21)
    and `:58-60` keeps only the candidates of the batch in which a strip was touched.
- **What is wrong:**
  - **Stroke mode:** the first batch that touches a strip deletes it whole, because tape candidates are never
    dropped. From then on the ink under it is not under any covered strip, so the next batches erase it.
  - **Precise mode:** each batch first cuts a notch in the strip. The eraser's centre line then lies in the notch,
    `strokeTouches(outline, path, 0)` finds no covered strip, and the ink is cut.
  - The spec's pure per-call rule ("a covered strip whose body contains an eraser contact point") cannot reach its
    own goal ("so hidden ink is never erased") without state for the whole gesture. The builder saw this and added
    `shieldedIds`, but that only covers ink touched in the same batch as the strip.
- **Effect on the student:**
  - The natural motions lose the hidden answer together with the strip: scrubbing across a strip from outside, or
    starting at a strip's end.
  - Undo brings both back, because the gesture is one history group. But the student has to notice, and in precise
    mode the notch looks like an ordinary gap.
  - The one working case, pen-down inside the strip right on the ink, is exactly what the E2E draws
    ([b3x-ink-extras.spec.ts:227-236](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/e2e/b3x-ink-extras.spec.ts#L227-L236)).
- **Evidence:** probe P1. Cases (b), (c) and (d) lose X with correct map order and correct `createdAt`, so this is
  independent of issue 2.
- **Fix:**
  - Keep the shield's state for the whole gesture. For each covered strip the eraser touches (using the radius),
    record its id, outline and stroke order. Keep using those records for the rest of the gesture, even after the
    strip is deleted or cut.
  - Shield every older non-tape stroke whose outline meets a recorded strip's body, not only the batch's candidates.
  - Put this in `engine/tape`, for example `createTapeShieldSession(page)` created at `pointerdown` and called per
    batch, so `eraser.ts` keeps one creation and one call. Exception 3 says "one call", so the coordinator should rule
    on the wording either way.
  - Add tests with the real `createEraser`, in stroke and precise mode, over several batches: from each side of a
    strip, from a strip's end, and diagonally.

### 2. [blocker] The shield reads Y.Map key order as age instead of stroke order

- **Where:**
  - [eraser.ts:52-57](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L52-L57)
    builds `ordered` from `page.strokeIds()`. That is Y.Map iteration order
    ([page.ts:570-578](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/model/page.ts#L570-L578)).
  - [shield.ts:43-73](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/shield.ts#L43-L73)
    treats the array index as age (`entry.index >= highestCoveredIndex`, line 71).
- **Contract broken:**
  - Spec item 6 says "older (stroke order, ADR-0003 §2)".
  - Stroke order is `createdAt` (ms, counter) and then the id. That is `compareZ`
    ([strokeIndex.ts:64-71](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/spatial/strokeIndex.ts#L64-L71)),
    which the renderer uses for z-order
    ([renderPage.ts:69-76](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/render/renderPage.ts#L69-L76)).
  - So the shield and the screen disagree about what lies under what.
- **Two common ways map order departs from stroke order:**
  - **Precise erase:** it re-keys pieces under new ids
    ([eraser.ts:80-84](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L80-L84))
    and keeps the original `createdAt` (ADR-0003 §2). The pieces land after every strip in the map and read as
    "newer".
  - **Reload or sync:** a fresh `Y.Doc` integrates structs client by client, highest client id first, so key order
    after a reload follows client ids.
    - Client ids are random for each doc instance.
      [docStore.ts:1843-1844](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/storage/docStore.ts#L1843-L1844)
      only re-rolls reserved ones.
    - So for ink and tape written in different sessions (answer on Monday, tape on Tuesday), about half the pairs
      come back in the wrong order.
- **Evidence:**
  - Probes P2 and P3.
  - The truth table and the fast-check property build `strokes` arrays where index means age, and give every stroke
    one `createdAt`. They share the code's assumption.
- **Fix:**
  - Compare `stroke.createdAt.ms`, then `counter`, then the id, exactly as `compareZ` does, or take the order from the
    hit index. Drop the array index.
  - Add tests where map order and `createdAt` order differ: a precise re-key, and a doc reloaded from two clients.

### 3. [major] The covered check ignores the eraser radius

- **Where:**
  - [shield.ts:54](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/shield.ts#L54)
    calls `strokeTouches(outlineStroke(entry.stroke), eraserPath, 0)`.
  - The candidates come from `strokesTouching(path, radius)`
    ([eraser.ts:38](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L38)).
  - `radius` is only validated (line 37).
- **Effect:**
  - Suppose the eraser's centre passes just outside a strip and its circle reaches into it.
  - The hidden ink near that edge is a candidate, but the strip is not "touched", so nothing is shielded.
  - Precise mode cuts both; stroke mode deletes both whole.
  - The eraser's contact is its disc, not its centre line.
- **Evidence:** probe P4.
- **Fix:**
  - Pass `radius` to the covered check, to match the hit test.
  - Add the case "centre outside, circle inside" to the truth table and the property.
  - The fix for issue 1 must use the radius too.

### 4. [major] Return steals Enter from focused buttons while the zoom box is open

- **Where:**
  - [zoomBox/extension.ts:41-52](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/extension.ts#L41-L52)
    declares `zoomBox.newLine` with a bare `Enter`, `inEditable: false`, enabled while the box is open.
  - B12's keymap lets bare navigation keys through (`NAV_KEYS` includes Enter,
    [keymap.ts:79-90](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/keyboard/keymap.ts#L79-L90))
    only inside composite widgets and native form controls
    ([keymap.ts:419-425](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/keyboard/keymap.ts#L419-L425)).
  - For a plain `<button>` it reaches `event.preventDefault()` (line 429) and runs the action, which cancels the
    button's own activation.
  - Space has an `onWidget` exception (line 382); Enter has none.
- **Effect:**
  - Keyboard, Full Keyboard Access and Switch Control users press Enter on "Close zoom box", "Zoom in" or "Move frame
    left" and get a new line instead.
  - This fails WCAG 2.1.1 and 3.2 predictability, and breaks keyboard parity with the visible controls (ADR-0006 §9).
  - The bug only exists because B3x adds a bare-Enter action. The combination is B3x's to fix.
- **Evidence:** probe P5.
- **Fix:**
  - Preferred: bare Enter does not fire actions when focus is on a widget (`onWidget(el)`), as Space already works.
    That is B12's file, so it needs a coordinator ruling.
  - Otherwise, B3x makes `zoomBox.newLine` disabled while focus is on a button, link or widget role.
  - Add an E2E: focus each pane button, press Enter, and assert that button's own action.

### 5. [major] WebKit E2E is red, 2 of 5, because of the wrong undo modifier

- **Where:**
  [b3x-ink-extras.spec.ts:173](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/e2e/b3x-ink-extras.spec.ts#L173)
  and `:239` press `ControlOrMeta+z`.
- **What is wrong:**
  - On Linux, Playwright maps `ControlOrMeta` to Control, but in WebKit (iPad) the app uses ⌘.
  - The product is fine (probe P6).
  - The builder ran chromium-landscape only (note §6).
- **Fix:**
  - Use B12's `keymapMod(page)`
    ([gestures-keyboard.spec.ts:116](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/e2e/gestures-keyboard.spec.ts#L116),
    used at lines 212 and 264).
  - Run the file on webkit-portrait before the next review.

### 6. [major] Coverage is below both thresholds, and the integration and undo paths are untested

- **Coverage:** engine 71.48 % lines / 51.16 % branches against 75 / 65; app 47.51 / 39.77 against 60 / 50. See the
  Coverage section.
- **Surviving mutants:** M-a, M-b1, M-b2, M-e2, M-i, M-m2, M-o and M-q. Nothing checks:
  - that a single toggle keeps its id;
  - that the action and tool paths go through `pages.edit`. The undo test
    ([tape.test.ts:222](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tape.test.ts#L222))
    wraps `history.run` itself around the page helpers;
  - that the real eraser calls the shield;
  - that Close reveals the last frame;
  - either contact gate (E4).
- **Precise mode with tape is untested.** The E2E title says "stroke & precise eraser", but the test has no precise
  step.
- **"Highlighter only" with tape is untested.** The code skips tape first and is right by reading
  ([eraser.ts:48](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L48)).
- **Fix:**
  - One test through the real extension, tool, eraser and `pages.edit` for each surviving mutant.
  - Precise and highlighter-only shield tests.
  - E4 tests: a `PageChange` while a contact is down (no render until it lifts), and a commit while a second contact
    is down (the advance waits).

### 7. [major] A resting palm loses the auto-advance, and a lost pointer stops it for good

- **Where:**
  - [controller.ts:295-308](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/controller.ts#L295-L308)
    counts every raw `pointerdown` on `ctx.overlay.element.parentElement`, in the capture phase. That includes palms
    B12 rejects and fingers on the viewport.
  - A contact ends only on `pointerup` or `pointercancel` on that element. Nothing handles `lostpointercapture`, and
    nothing clears the set on close; only `destroy` does (line 376).
  - [filter.ts:30-36](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/filter.ts#L30-L36)
    drops the advance in a microtask when `inContact` is true and never retries it.
- **Effect:**
  - A student writing with the palm resting on the glass, the normal Pencil posture and the reason B12 has a palm
    shield, gets no auto-advance.
  - A pointer that ends outside the element leaves the set non-empty. Auto-advance and the overview refresh then stop
    until the editor unmounts.
- **Evidence:** probes P7 and P8. P8 is unverified on iPad, where implicit capture may still deliver the `pointerup`.
- **Fix:**
  - Count only routed, non-palm contacts, from B12's router or contact state rather than raw DOM events.
  - Defer the advance until contacts end instead of dropping it.
  - Clear the set on close, `lostpointercapture` and `blur`.
  - Test both cases.

### 8. [major] The overview re-render is one unsliced task

- **Where:**
  - [ZoomBoxPane.tsx:143-169](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/inkExtras/ZoomBoxPane.tsx#L143-L169)
    has `run: () => { drawOverviewNow(); return false; }`. This ignores the `run(deadline)` contract
    ([scheduler/index.ts:18](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/lib/scheduler/index.ts#L18):
    `DEFAULT_FRAME_BUDGET_MS = 8`; line 30).
  - `drawOverviewNow` (lines 87-141) calls `renderPageToCanvas`. That builds a fresh stroke index, decoding every
    stroke on the page, and draws every tile synchronously
    ([renderPage.ts:60-120](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/render/renderPage.ts#L60-L120)).
- **Effect:**
  - On a dense or PDF page each change can block the main thread for well over 8 ms, between two Pencil strokes.
  - The brief's "slices of at most 8 ms" does not hold by construction. Not measured; see issue 10.
- **Fix:**
  - Slice by tile with the deadline, returning `true` to continue. Or draw the overview from the thumbnail lane or the
    cached tiles.
  - Record the time per slice on a dense fixture.

### 9. [major] Many Playwright bullets from the spec are missing or weak

See the Tests map below for the full list. The ones that matter most:
- Reveal all is never pressed in the E2E; only Hide all is.
- The second tab checks the stroke count only, not the reveal state.
- The erase step only starts inside the strip, has no precise pass, and never checks that the survivor is the ink.
- Lasso with Study Tape off, or with Handwriting off: missing. The test only flips the switch.
- Ink pixels under the strip after reveal: missing.
- The pixel check that a Zoom Box stroke lands inside the frame: missing.
- Return is pressed once, and never crosses a page.
- Close is only checked for zoom within 0.05, not as an exact restore.
- Remote `PageChange` re-render and the contact gate: missing.
- Pencil wet = committed: missing.
- The grain-hole pixel: missing.
- `@layout` checks visibility and horizontal overflow, but not 44 pt targets or the toolbar overlap, so it misses
  issue 11.
- Reduced motion is set but never asserted.

### 10. [major] The X8 measurements are missing

- The note defers them to the cancelled CI ticket, but none of them needs CI.
- Per the brief I did not run the bench.
- The fix round must record:
  - pencil pointermove p95 and wet draw p95, in chromium-landscape and WebKit;
  - a wet-against-committed pixel diff for pencil and tape;
  - overview render time per slice on a dense page (after issue 8);
  - `pencilShadingFixture()` visible tiles within 250 ms after a zoom settles (ADR-0002 §11), in chromium-landscape,
    with WebKit's number recorded;
  - eraser batch time with the shield on a page of about 1,000 strokes (issue 13).

### 11. [major] At 320 pt the floating toolbar covers the top of the overview

- **Where:**
  [ZoomBoxPane.module.css:5](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/inkExtras/ZoomBoxPane.module.css#L5)
  sets a fixed clearance: `padding-block-start: calc(var(--safe-top, 0px) + 80px)`.
- **Effect:**
  - At 320 pt (Split View), the compact toolbar's bottom edge (≈ 95 px) lies over the overview's top ≈ 15 px.
  - The top of the page thumbnail is hidden, and so is the target frame whenever it is at the top of the page, which
    is where it starts.
  - Taps there hit the toolbar.
  - The brief's check "nothing overlaps the toolbar at 320 pt" fails. 507, 1024, 1366 and landscape are fine.
- **Evidence:** probe P14.
- **Fix:**
  - Take the clearance from the toolbar's measured bottom, for example a CSS variable the toolbar publishes, or lay
    the pane out below the toolbar.
  - Add an `@layout` assertion that the overview and the toolbar do not intersect at 320 / 507 / 1024 / 1366.

### 12. [minor] Close does not reveal the last frame when it is on the same page

- **Where:**
  [controller.ts:216](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/controller.ts#L216)
  calls `reveal` only when `lastPageId !== restoreState.pageId`.
- **Effect:** suppose a student writes several lines down the page and closes. The camera goes back to where it was
  and the new lines can be off-screen. Spec item 11 asks for "the last frame revealed".
- **Evidence:** probe P9. Mutant M-m2 survives.
- **Fix:** reveal whenever the last frame lies outside the restored viewport, and test it.

### 13. [minor] The eraser edit is wider than "one call", over-protects and costs O(page) per batch

- **Lines touched:**
  - [eraser.ts:10](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tools/eraser.ts#L10)
    (import) and `:21` (field);
  - `:43` and `:49-63`, inside the pre-created region at base lines 46-48;
  - `:109` (init).
  - The sticky `shieldedIds` changes how B3's eraser behaves. The intent is right, but it is outside "one
    `tapeShield` call" (exception 3), and issue 1 needs more.
- **Over-protection:**
  - Every non-tape candidate older than the newest touched covered strip is dropped, even visible ink nowhere under
    the strip.
  - Example: an old visible line crossing the eraser path beside the strip. With `shieldedIds` it stays unerasable
    for the whole gesture.
  - This matches the spec's literal wording but will surprise students. Consider limiting it to candidates that
    intersect the strip's body.
- **Cost:** each batch with hits walks every stroke on the page (`page.strokeIds()` plus `ctx.hit.stroke` per id) and
  outlines every covered strip. Unmeasured; see issue 10.

### 14. [minor] Tape-tool taps: no announcement, and the tap threshold mixes page and screen units

- **No announcement:**
  [tool.ts:84-95](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tool.ts#L84-L95)
  toggles without `ctx.announce`. The action path announces
  ([extension.ts:107-110](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/extension.ts#L107-L110)),
  so VoiceOver users get no feedback for a tap with the tape tool.
- **Mixed units:**
  - [tool.ts:142](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tool.ts#L142)
    compares `c.pathLength`, in page pt, with `INPUT_CONFIG.panSlopPt`, which is 8 screen pt.
  - In the zoom box at 2.5× that is 20 screen px. A short tape dash becomes a toggle, and does nothing on bare paper.
  - Convert with the camera zoom.

### 15. [minor] Zoom box details

- **Viewport size on open:**
  [controller.ts:84-87](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/controller.ts#L84-L87)
  reads the overlay size before the pane has shrunk it, with an 800×400 fallback. The viewport subscription corrects
  it later, so the frame can jump once on open.
- **Overview taps:** they have no movement check. A drag across the overview moves the frame on `pointerup`.
- **Auto-advance label:** at 506 px and below it is visually hidden
  ([ZoomBoxPane.module.css:90](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/inkExtras/ZoomBoxPane.module.css#L90),
  `.autoAdvanceLabel`). The switch keeps its accessible name through `labelledBy`, but sighted users see an unlabelled
  switch at 320 pt.
- **Palm gate units:** the gate compares `e.width` and `e.height` (CSS px) with `palm.contactSizePt` (pt). They are
  the same on iPad, so this is fine; it only needs a comment.

### 16. [minor] Overview robustness

- **Late backgrounds never redraw:** the `'pending'` result of `renderPageToCanvas` and the background's `invalidate`
  ([ZoomBoxPane.tsx:121-127](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/inkExtras/ZoomBoxPane.tsx#L121-L127))
  only set `pendingRenderRef`. That flag is read only when `snap.inContact` changes (lines 195-200). So a PDF page
  whose background arrives late stays blank in the overview until the next edit or touch.
- **Per-render churn:**
  - A background is created and destroyed on every render.
  - `readPaperVar` (line 51) adds and removes a probe element on each call.

### 17. [minor] Focus on open and close; no keyboard way up a line

- **Focus (probe P13):**
  - Opening leaves focus on "More options", so keyboard users must hunt for the pane.
  - Closing with the pointer drops focus to `body`.
  - Fix: move focus to the pane's first control when it opens from the menu or keyboard, and return it to the More
    button on close.
- **Navigation:** Return only moves down. No keyboard control moves the frame up or back a line.

### 18. [minor] `toolbarItems.ts` icon mapping sits outside the region and the exceptions

- **Where:**
  - `presetIcon`
    ([toolbarItems.ts:86-87](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/toolbarItems.ts#L86-L87))
    and the pen-slot icon (`:118-125`).
  - Both are marked `// B3x` but sit outside the pre-created regions (lines 33-34 and 57-62) and outside
    exceptions 1–6.
- **Assessment:** small and sensible. The pen slot shows `pencil-line` when Pencil is the last pen type (ruling X2).
  The coordinator should confirm it.

### 19. [nit] Test counts in the builder's note

- **Where:** [B3x.md:83](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/docs/notes/B3x.md#L83)
  says `tape.test.ts` passed 11/11.
- **What is wrong:** the file has 10 tests (lines 90–469). The three B3x files hold 20 tests, not 21; the coverage
  run also counted 20.
- **Fix:** correct the note.

### 20. [nit] A vacuous `wetClear` assertion

- **Where:** [tape.test.ts:434](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tape.test.ts#L434),
  `expect(wetClear).toHaveBeenCalled()` after the palm cancel.
- **What is wrong:** the commit earlier in the same test already called `wetClear`, so this passes even if the palm
  path never clears the wet layer.
- **Fix:** call `wetClear.mockClear()` before the palm step, or assert the call count.

### 21. [nit] The open/close property never navigates

- **Where:** [zoomBox.test.ts:180](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/zoomBox.test.ts#L180).
- **What is wrong:** it closes straight after opening, so "restores exactly" is never tested after Advance, New line
  or an overview tap.
- **Fix:** run a generated navigation sequence between open and close.

### 22. [nit] The filter test never sets `inContact`

- **Where:** [zoomBox.test.ts:257](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/zoomBox/zoomBox.test.ts#L257).
- **What is wrong:** the contact branch of `zoomBoxAdvance` never runs (mutant M-o survives).
- **Fix:** part of the E4 tests in issue 6.

### 23. [nit] Three of the D4 assertions pass without the read-only gate

- **Where:** [tape.test.ts:460-462](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/tape.test.ts#L460-L462)
  assert that `tape.toggleAt`, `tape.revealAll` and `tape.hideAll` are disabled. The extension there has
  `page: () => null` (line 448) and `strokesAt: () => []`.
- **What is wrong:** those three actions are disabled without a page or a strip anyway
  ([extension.ts:98](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/engine/tape/extension.ts#L98),
  121 and 140). Only the two `tool.select` assertions (lines 458-459) test read-only.
- **Fix:** give the read-only case a page with a covered and a revealed strip.

### 24. [nit] The nib-angle checks only assert absence

- **Where:** [inkExtras.test.tsx:63-66](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/inkExtras/inkExtras.test.tsx#L63-L66)
  and [b3x-ink-extras.spec.ts:91](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/e2e/b3x-ink-extras.spec.ts#L91).
- **What is wrong:** the unit test's comment says "Switching to fountain shows Nib angle", but after the re-render
  nothing asserts the row. The E2E asserts count 0 for Pencil only. Both pass if the row disappears for every pen.
- **Fix:** assert that the row is present for Fountain.

### 25. [nit] The icon-only pen segments look alike at 320 pt

- **Where:** [ToolOptionsPopover.tsx:133-138](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/src/app/editor/tools/ui/ToolOptionsPopover.tsx#L133-L138).
- **What is wrong:** Ballpoint (`pencil`), Fineliner (`pen`) and Pencil (`pencil-line`) are hard to tell apart without
  labels. Screenshot `.shots/B3x-review/webkit-portrait-probe-w320-pencil-popover.png` (gitignored).
- **Fix:** for G1/V1 when the glyphs are redrawn (ruling X2). Not B3x's to fix.

### 26. [nit] The note's pane height is out of date

- **Where:** [B3x.md:58](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3x-review/docs/notes/B3x.md#L58)
  gives `ZOOM_BOX_PANE_HEIGHT_PX` = 160 px. No such constant exists in `src`.
- **What is wrong:** the real pane is 255 px in landscape and 271 px at 320 pt (probe P12).
- **Fix:** correct the note.

### 27. [nit] Out of B3x scope, for B3's owner: the palette labels run together at 320 pt

- **Where:** the palette segmented control in the pen options at 320 pt reads "CuratedColor-blind safeCustom". Same
  screenshot as issue 25.
- **Fix:** B3's owner wraps or shortens the labels, or switches to icons at compact width.

## Deliverables (spec items 1–18)

| # | Item | Status |
|---|---|---|
| 1 | Pencil tool | Done. `createPencil` in `pen.ts` is `createPenTool('pencil', TOOL.pencil)`, so it shares wet ink, prediction, scribble-to-erase, draw-and-hold snap, palm rollback and the hover footprint (the hover edit in `pen.ts` is part of exception 1). Graphite 2 pt and stabiliser 0 are tested; `tool.select:pen` restores Pencil through `PEN_TOOL_IDS` (by reading). Feel unverified on a device. |
| 2 | Pencil segment | Done. The fourth segment is 56×44 pt at 320 pt (P11), and nib angle stays fountain-only. Issues 24 and 25. |
| 3 | Tape tool | Done, with issue 14. `FF` is forced, `strokeEnd` is never called and a tap toggles. Palm cancel rolls back (tested). |
| 4 | Reveal state = colour alpha | Done. Same id, `FF` and `4D` (M-a2 and M-c killed). The single-toggle id is untested (M-a). |
| 5 | Finger tap (T9) | Done. `tape.toggleAt` plus the B3s tap rule. The E2E one-finger tap passes in both browsers. |
| 6 | Eraser shield | **Defects:** issues 1, 2, 3 and 13. |
| 7 | Lasso | Done. The Study Tape row defaults on; studyTape and handwriting on/off are unit-tested in `selection.test.ts`. `filtersActive` with Study Tape off is untested, and the E2E only flips the switch. |
| 8 | Reveal All / Hide All | Done. One `pages.edit` each, with announcements. The E2E presses Hide all only. |
| 9 | Tape options | Done. No opacity control, width range 8–48 pt, hint line, Reveal/Hide buttons. Contrast recomputed (P15). |
| 10 | Zoom Box layout | **Partial.** Docked pane, shrinking viewport and ≥ 44 pt targets are right. Issues 11, 15 and 17. |
| 11 | Camera, no new Engine method | **Partial.** Exact restore; no new `Engine` method. Issue 12. |
| 12 | Auto-advance and Return | **Partial.** Advances after the commit, stops at the right edge (unit), Return wraps (E2E, one press). Issues 4 and 7. |
| 13 | Overview rendering | **Partial.** `observe` for every origin, debounced, `visible` lane, contact gate in code. Issues 8 and 16; E4 untested. |
| 14 | Read-only (D4) | Done for actions (M-e1 and M-e3 killed). The tool-level gate is untested (M-e2, low risk). |
| 15 | Actions | Done (by reading). The coordinator records the ADR-0006 §5 rows. |
| 16 | Strings | Done, in the `// region B3x` block of `en.ts`. The P1 move to `editor.ts` comes in the fix round (coordinator exception). |
| 17 | Elements | Deferred to B3e by the spec. No code, correctly. |
| 18 | Export seams for B7 | No code, by design. Tape is stored as a tool-6 stroke with its alpha, as B7 expects. Whichever of B3x and B7 merges second adds the E2E row. |

## Tests map (spec "Tests" section)

| Bullet | Test | Status |
|---|---|---|
| Reveal convention round-trip | `tape.test.ts:116` | Done |
| Toggle and Reveal/Hide All: one `history.run` each, undo in one step | `tape.test.ts:222` | **Partial.** It wraps `history.run` around the helpers itself; the real paths are untested (M-a, M-b1, M-b2). |
| `tapeShield` truth table: covered/revealed, older/newer, precise, highlighter-only | `tape.test.ts:147-166` | **Partial.** Precise and highlighter-only are missing; age is the array index only. |
| Lasso Study Tape filter on/off and `filtersActive` | `selection.test.ts`, `LassoOptionsPanel.test.tsx`, `inkExtras.test.tsx:103` | **Partial.** `filtersActive` is missing. |
| Read-only disables all actions | `tape.test.ts:291`, `zoomBox.test.ts:257` | **Partial.** The tape tool's own gate is untested (M-e2), and three assertions pass without the gate (issue 23). |
| Frame maths: camera ↔ frame, zone, step, page edge, Return across pages | `zoomBox.test.ts:127-170` | Done |
| `zoomBoxAdvance` never consumes; ignores strokes while closed | `zoomBox.test.ts:257` | Done (M-l killed). The contact case is missing (M-o). |
| Pencil segment at 320 pt | `inkExtras.test.tsx:25` (jsdom, no layout) | **Missing** as an assertion; probe P11 shows it fits. |
| Pencil default Graphite 2 pt | `tape.test.ts:90` | Done |
| A new strip stores `FF` whatever colour is picked | `tape.test.ts:291` | Done (M-j killed) |
| `ICON_MAP` has `pencil-line` | `inkExtras.test.tsx:274-277` | Done |
| fast-check: the shield never returns covered ink and never drops tape | `tape.test.ts:175` | Done for the pure function. It cannot see issues 1 and 2. |
| fast-check: open then close restores exactly | `zoomBox.test.ts:180` | **Partial.** No navigation between open and close. |
| fast-check: Advance/Back/New line keeps the frame on a page and in the clamp | `zoomBox.test.ts:204` | Done |
| PW `[INK-7]` strips, one-finger tap, Reveal all / Hide all with one Undo each, reload, second tab | `:118` | **Partial.** No Reveal all; the second tab checks the count only; red on WebKit (issue 5). |
| PW `[INK-7]` stroke and precise erase, lasso with Study Tape off and Handwriting off, ink pixels after reveal | `:194` | **Partial.** Stroke erase only, from inside; no precise step, no lasso runs, no ink pixels; red on WebKit. |
| PW `[INK-8]` stroke lands in the frame (pixels), advance after commit, Return across pages, exact Close, remote `PageChange` | `:253` | **Partial.** Only the advance is fully checked. No pixel check, one Return within the page, Close checked to zoom ± 0.05, no remote change. |
| PW `[INK-1][INK-2]` pressure and tilt, wet = committed, preset code 5 | `:76` | **Partial.** It draws and counts, and preset code 5 is checked; wet = committed is missing. |
| Renderer proof: one fill with `OUTLINE_FILL_RULE`, role `'pen'` | `tape.test.ts:469` | Done |
| Renderer proof: grain-hole pixel shows paper | — | **Missing** |
| axe light and dark | `:312-319` | Done, with the zoom box open only |
| `@layout` 320 / 507 / 1024 / 1366, reduced motion, VoiceOver names | `:330` | **Partial.** Visibility and no overflow are asserted. Not asserted: 44 pt targets, toolbar overlap, motion, names. |
| E1 pencil and tape wet vs committed (recording context) | — | **Missing.** Pencil inherits the pen core's tests by construction. |
| E2/E3 tape and pencil on lost capture and palm | `tape.test.ts:401-433` (tape palm) | **Partial.** Lost capture is missing. |
| E4 no overview render during contact | — | **Missing** (M-o, M-q) |
| D3 unknown strokes untouched | `tape.test.ts:222` | Done (M-d killed) |
| D4 | see above | **Partial** |
| Coverage 75/65, 60/50 | Coverage section | **FAIL** |
| Local measurements | — | **Missing** (issue 10) |

## Proposals and deviations in the builder's note

- **"11/11" for `tape.test.ts`:** it has 10 tests (issue 19).
- **Exception 6 (`Icon.tsx`):** the file is unchanged, because `pencil-line` already existed (base `Icon.tsx:133`).
  Fine; the note should say so.
- **Sticky `shieldedIds`:** the right instinct, but incomplete (issue 1) and wider than one call (issue 13).
- **80 px pane clearance:** it fixes landscape only; 320 pt still overlaps (issue 11).
- **X8 deferred with the CI ticket:** not acceptable as it stands (issue 10). The coordinator may allow it in the fix
  round.
- **E2E on chromium only:** WebKit is red (issue 5).
- **`ZOOM_BOX_PANE_HEIGHT_PX` = 160:** the real pane is 255 to 271 px (issue 26).
- **`createPencil` factory in `pen.ts`:** equivalent to the spec's form and inside exception 1. Fine.
- **The done checklist** claims keyboard access and "nothing during contact". Both are contradicted by issues 4, 6
  and 7.

## Named exceptions and the other edited files

| File | Classification |
|---|---|
| `tools/pen.ts`, `tools/settings.ts`, `tools/prefs.ts` (and the one-line `prefs.test.ts`) | Exception 1. `createPencil` and the pencil hover footprint, the `pencil` settings branch, preset code 5 and the defaults. |
| `tools/toolsState.ts` | Exception 1 for `PEN_TOOL_IDS` and `DEFAULT_TOOL_STYLES`, inside the pre-created regions (base lines 15-16 and 52-53). The constants (`DEFAULT_TAPE_COLOR`, `DEFAULT_TAPE_STYLE`, `TAPE_WIDTH_RANGE`) and the tape width-range branch (line 153) sit outside the regions but are marked `// B3x`. Acceptable under exception 1's intent; the coordinator should confirm. |
| `tools/index.ts`, `engine/types.ts` (`PenToolId`) | Exception 1 (the pen id union and exports). Otherwise `types.ts` changes only the B3x regions in `EngineStrings` and `DeviceSettings`. No new `Engine` method and no codec field. |
| `ToolOptionsPopover.tsx`, `ToolsUi.module.css` | Exception 2: the Pencil segment, its title and the `penTypeCompact` CSS. |
| `tools/eraser.ts` | Exception 3, but wider than one call (issue 13). |
| `selection/tap.ts` | Exception 4: one rule. It imports only `TOOL` from `@/ink`. B3s and B3x meet only through the action id. |
| `selection/ops.ts`, `state.ts`, `extension.ts`, `selection.test.ts`, `LassoOptionsPanel.tsx` (+ its test's count) | Exception 5: the filter, `filtersActive` and the panel row. Minimal and marked. |
| `ui/Icon.tsx` | Exception 6, not needed: unchanged. |
| `toolbarItems.ts` | Region for the slot entries; the icon mapping is outside both the region and the exceptions (issue 18). |
| `deviceSettingsAdapter.ts`, `services/device/keys.ts`, `engineStrings.ts`, `installs.ts`, `en.ts`, `src/test/services.ts` | Owner blocks (`// region B3x`). |
| `package.json`, lockfile | Unchanged. No new package. |

## Seams (brief item 10)

- **B7:** tape is a tool-6 stroke with its alpha in the colour. B3x has no export code; the E2E row goes to whichever
  of B3x and B7 merges second.
- **B14p `isTransientToolId`:** not on this base (`git grep` finds nothing). At merge, check that `pencil` and `tape`
  are not treated as transient. Nothing in B3x treats them so.
- **B3s:** imports nothing from B3x. `@/engine/tape` is imported only by `installs.ts` and, under exception 3, by B3's
  `eraser.ts`.

## Checked and fine

- Bundle within both limits; B3x's code is in the lazy editor chunk.
- Reveal convention and same-id toggles in the page helpers (M-a2, M-c killed). D3 guard (M-d).
- The tape forces `FF` (M-j) and never calls `strokeEnd` (M-k). Palm cancel rolls back a strip.
- The advance filter never consumes (M-l). Close restores the camera exactly (M-m, P9).
- Read-only gates on the tape and zoom-box actions (M-e1, M-e3). The overview palm gate (M-n).
- "Highlighter only" skips tape before the shield (by reading).
- Return is `inEditable: false`, and the keymap blocks it in editables and overlays. Escape is not wired (ruling X7).
- Pencil:
  - goes through `createPenTool`;
  - defaults to Graphite `#544F66FF`, 2 pt, stabiliser 0;
  - preset code 5 applies (unit and E2E);
  - `tool.select:pen` restores Pencil (by reading).
- WebKit undo and redo of Reveal all with ⌘Z and ⇧⌘Z (P6).
- Pane targets ≥ 44 pt (P10), the Pencil segment at 320 pt (P11), the engine viewport below the pane (P12).
- axe in light and dark with the pane open, in both browsers.
- Default tape contrast: worst case 6.31 : 1, dark paper, ink seen through (P15).
- The renderer proof unit test. Strips render correctly in the screenshots, in light and dark.
- No horizontal overflow at 320 / 507 / 1024 / 1366 (E2E assertion).
- The seams above.

## Unverified

- Real iPad Pencil pressure, tilt, hover and palm, 120 Hz feel and the grain look.
- Implicit pointer capture (P8).
- VoiceOver names and announcements on the device. I checked the names in the DOM, not with VoiceOver.
- An iPadOS hardware-keyboard Return. P5 ran in WebKit on Linux.
- Overview render time and Split View on a device.
- Full-suite coverage (no CI run).

## Re-check (2026-12-08)

- **Commit re-checked:** `36c2b75` on `Kav-1n/b3x-ink-extras`. `git log --first-parent 35b377c..36c2b75` lists 16
  commits (the brief says 17):
  - three merges: `c7024ef` (`0c13940`), `0ddf19f` (`e68f6fb`) and `ad7268e` (train 6, `47f36c1`);
  - the strings move `a065490`;
  - the fixes `8af80a7` (tape shield), `1760b31` (Zoom Box) and `c9995f5` (tape taps), and the overview pre-warm
    `f46e2aa`;
  - the tests `2688603`, `d656bb1`, `747b2a8`, `f1de6a3`, `583e1f5` and `3aa7d6c`, the format commit `259f1d0`, and
    the note `36c2b75`.
- **Bundle base:** `47f36c1` (train 6).
- **Re-checker:** claude-opus-5-5 on Antigravity, so a different model family from the fixer (gemini-4-neon).
  - Port 5922.
  - The server load was 25 to 45 during the runs.
  - Time box: 17:11 to 18:45 UTC.
- **Rulings checked:** `docs/task-specs/reviews/B3x-fix.md` (main checkout) and the "Fix round (2026-12-08)" section
  of `docs/notes/B3x.md`.
- **Method:**
  - I read every fix-round commit.
  - I ran the commands below.
  - I restored the pre-fix source to show the new tests fail without their fixes.
  - I wrote 6 mutants of my own on `shield.ts`.
  - I ran unit probes on the real `createEraser`, page docs, `history` and the overview renderer.
  - I ran one E2E axe probe, appended to the spec.
  - Every probe was temporary, and I undid each one with `git restore`. `git status` was clean before this commit.
  - My own screenshots are in `.shots/B3x-recheck/` (tape options, light and dark). They are not committed.

### Verdict

**FIX NEEDED (re-check): 0 blockers, 1 major, 5 minors, 8 nits.**

- **The product code is sound.** It meets Merge first 1 to 6, rulings 1 to 8 and 10 to 20, and the coordinator
  decisions, and each has a test that catches a regression. The new tests for issues 1, 2, 3, 4 and 7 fail when their
  fixes are removed.
- **No probe lost ink.** I tried pointercancel, a tool switch, undo mid-gesture, a second pointer, and a strip
  erased or revealed mid-gesture.
- **One narrow case can erase ink that a strip hides (m2).** A remote edit can cover a strip in the middle of a
  stroke-mode gesture. Ruling 1 prescribes this behaviour, the case needs a concurrent remote edit inside one gesture,
  and one Undo restores the stroke. So it is a minor, filed with X4.
- **The bundle is within its cap.** The library's initial JS grew by +0.05 KB gz against the +1.0 KB cap.
- **The one major is test-only: ruling 9.** Five of its Playwright bullets are missing or assert nothing. A comment in
  the spec claims a full-page axe run with no rule disabled, but that run was added in `583e1f5` and removed in
  `3aa7d6c`. The fix touches only `e2e/b3x-ink-extras.spec.ts`; no product code needs to change.

### Rulings

| Item | Result | Evidence (file:line at `36c2b75`) |
|---|---|---|
| Merge first 1 (no full CI) | Met | The fix round queued no full CI. Its coverage ticket (159) is the targeted run that "Done means" asks for. |
| Merge first 2 (merges) | Met | See "Merge checks" below. |
| Merge first 3 (strings) | Met | `src/ui/strings/editor.ts:537-574` holds 18 keys (17 + `editor.zoomBoxPreviousLine`), each with a `// src:` line. The `editor.ts` diff against `47f36c1` is +38/−0. `en.ts` keeps the empty B3x markers (595-596) and no B3x key. |
| Merge first 4 (icons) | Met | `git diff 47f36c1 36c2b75 -- src/ui/icons` is empty. The `ICON_NAMES` assertion is gone, and `inkExtras.test.tsx:11` imports `registerEditor`. |
| Merge first 5 (guards) | Met | `catalogue-guards.test.ts` and `strings.test.ts` pass inside the 639-test run. |
| Merge first 6 (B14p seam) | Met | `tape.test.ts:967-969`. |
| 1 (shield session) | Met (test gap m3) | `createTapeShieldSession` is at `src/engine/tape/shield.ts:106`. `eraser.ts` creates the session at `pointerdown` (`:104`), keeps it in the `EraserContact` field `tapeShield` (`:21`), and makes one region call per batch, after the highlighter-only skip (`:43-54`). The `shieldedIds` field, the lazy `allowedIds` set and the per-batch `tapeShield(ordered, …)` walk of `35b377c` are gone. `allowedIds` survives only as the local name of the session's result (`:53`). Real-eraser tests: P1 `tape.test.ts:1090`; directions, notch, visible tail, revealed strip, highlighter-only and P4 at `:1228-1413`. Session property at `:1414`. The proof and mutants are below. |
| 2 (under = screen) | Met | The highlighter is always under (`shield.ts:65`). Pen-role strokes use `compareZ` order (`shield.ts:57-59`). Tests: P2 `:1123`, P3 `:1156`, highlighter `:1212`. A fast-check property checks agreement with `compareZ` (`:201`) and the order (`:225`). |
| 3 (eraser disc) | Met (test gap m3) | Every check uses `radius` (`shield.ts:178`). Tests: P4 `:1195` and the real-eraser precise case `:1393`. M-R3 is killed; M-R3b survives (m3). |
| 4 (Enter on a control) | Met | `src/engine/zoomBox/extension.ts:19-62` copies `WIDGET_SELECTOR` entry for entry and names its source. Unit tests: `zoomBox.test.ts:366`. E2E: `spec:542-567`, focusing with `focus()` rather than Tab (n6). `keymap.ts` is unchanged. |
| 5 (WebKit modifier) | Met | `keymapMod` at `spec:34`. The spec is green on `webkit-portrait`: 5 passed. |
| 6 (mutants, coverage) | Met | Tests and lines: <br>• M-a `tape.test.ts:331` <br>• M-b1, M-b2, E1 and ruling 14 `:621` <br>• E2 `:516` <br>• M-e2 `:552` <br>• E4 `zoomBox.test.ts:446` <br>• `filtersActive` with Study Tape off `selection.test.ts:137` <br>Coverage per the note (tape 95.14/71.00, zoomBox 87.42/71.75, inkExtras 86.85/78.60) was not re-run. |
| 7 (contacts) | Met | `services.scheduler` is passed in `installs.ts:148-150`, and the raw listeners are gone. Tests: P7 `zoomBox.test.ts:411` and P8/E4 `:446`. The E2E resting palm plus advance is at `spec:527-540`. Proof below. |
| 8 (slice the overview) | Met (budget: m4) | `overviewRenderer.ts` is a resumable job; it keeps its index and re-decodes only the named ids. Tests: `zoomBox.test.ts:655`. `git diff 47f36c1 36c2b75 -- src/engine/render src/engine/spatial` is empty. The slice budget is in m4. |
| 9 (Playwright bullets) | **Not met** | Major R1 below. |
| 10 (X8 numbers) | Met (gaps: m5) | The note records the method, the numbers and the load. See "X8 numbers" below. |
| 11 (toolbar clearance) | Met | A measured inset plus a ResizeObserver; `--safe-top` is dropped. E2E `@layout` `spec:606-737` covers 320/507/1024/1366 and 1180 × 820, both docks, and the focus puck hit at `:735`. Unit test `inkExtras.test.tsx:292`. The fixer's shots show no overlap. |
| 12 (Close, same page) | Met | `zoomBox.test.ts:614`: P9 gives one reveal; with the frame inside, the camera is exact. |
| 13 (over-protection) | Met | By ruling 1. Ink that meets no covered strip erases as before (real-eraser cases at `:1228`). |
| 14 (tool taps) | Met | `tape.test.ts:621`: at zoom 2.5 a dash draws, at zoom 1 a move toggles, and each announces once. |
| 15 (zoom box details) | Met | Frame stable at 500 ms (`zoomBox.test.ts:614`, and the E2E). Tap vs drag (`inkExtras.test.tsx:292`). The Auto-advance label is visible at 320 pt in the shots. The palm-gate units comment is present. |
| 16 (overview robustness) | Met | `inkExtras.test.tsx:292`: a late background redraws once, there is one background per page, and paper colours are cached. A new staleness bug on reopen is m1. |
| 17 (focus, Previous line) | Met | The section gets focus, and Close returns focus to where it was. Previous line is `zoomBox.previousLine` with a pane button. Tests: the property at `zoomBox.test.ts:237` and `inkExtras.test.tsx:292`. The E2E uses `focus()` (n6). Shots show the button disabled on line 1. |
| 18 (outside regions) | Met | The note lists the edits. |
| 19 (nits 19-26) | Met | Test counts are corrected. `wetClear.mockClear` at `tape.test.ts:481` and `:517`. Nit 21 at `zoomBox.test.ts:198`. Nit 23 uses a page with one covered and one revealed strip (`:552`). Nit 24 at `inkExtras.test.tsx:32` and `spec:183-192`. Nit 26: heights are in the note, and `ZOOM_BOX_PANE_HEIGHT_PX` is removed (grep is empty). |
| 20 (nit 27) | Met | No B3x change; it goes to KNOWN_ISSUES. |
| Decision: item 6 amended, exception 3 reworded | Met (n3) | `eraser.ts` has one import, one `EraserContact` field, the session at `pointerdown` and one region call. It also splits the hit loop outside the region (n3). |
| Decision: issue 4 on B3x's side | Met | `git diff 47f36c1 36c2b75 -- src/app/keyboard/keymap.ts` is empty. |
| Decision: issue 7 via `services.scheduler`; issue 8 composes B1b unedited | Met | `git diff 47f36c1 36c2b75` is empty for `src/ink`, `src/engine/render`, `src/engine/spatial` and `Engine.ts`. |
| Decision: issue 11 measures the DOM | Met | The U1 variable is a follow-up. |
| Decision: bundle (≤ +1.0 KB gz initial) | Met | +0.05 KB gz against `47f36c1`. |
| Decision: X8 over budget, report only | Met | The note reports it; the coordinator rules (m4). |

### Major R1: ruling 9 is not met (test-only)

Ruling 9 lists the Playwright bullets for `e2e/b3x-ink-extras.spec.ts`. Five are missing or assert nothing:

1. **Lasso with Study Tape off, and with Handwriting off** (`spec:451-465`). The test only flips the two switches and
   reads `aria-checked`. It draws no lasso and asserts no selection, although the comment says "excludes tape". There
   is unit cover (`selection.test.ts:106-135`), but the bullet asks for E2E.
2. **Pencil: wet equals committed.** The title (`spec:177`) claims it, but the spec captures no wet ink at all.
3. **A grain-hole pixel shows the paper** (`spec:216-244`). It counts pixels with alpha ≤ 20 in an 80 × 9 device-px
   window around a 2 pt line. The rows above and below the line are transparent, so `holePixels > 0` holds with no
   grain at all. Nothing compares a pixel with the paper.
4. **Return twice and across a page break** (`spec:577-580`). Enter is pressed twice with no assertion. In the fixer's
   own shots the frame is still on page 1.
5. **A remote PageChange from tab 2 redraws the overview, but not while a pen is held.** No E2E exists. Unit cover
   exists (`inkExtras.test.tsx:292`, `zoomBox.test.ts:446`).

Four more bullets are only partly asserted:
- **Close restores every `CameraState` field exactly.** Only zoom is checked, within ±0.05 (`spec:601-603`). The
  units are exact (`zoomBox.test.ts:198`, `:614`).
- **Erase keeps "same id, same pixels".** It asserts a stroke count and one pixel (`spec:415`, `:444-446`), not the
  ids.
- **"Ink pixels unchanged after a reveal".** It checks that ink is present (`spec:313-314`), not that it equals the
  sample at `:276`.
- **"Reduced motion, asserted by its effect".** It asserts `matchMedia` (`spec:612-621`). B3x has no animation or
  transition to observe (grep of B3x's CSS and TSX is empty), so the spec should say so instead of claiming an effect.

The axe comment at `spec:582-584` says "full-page axe with zero disabled rules also runs on the 1-page Zoom Box test
below in both light and dark themes". That run was added in `583e1f5` and removed in `3aa7d6c`. The only axe calls left
are at `:585` and `:591`, and both disable `label-content-name-mismatch`. My probe shows the claimed run would fail
today, because of B4's pill (see "B4 page indicator pill"). B3x's own UI passes the rule.

**Fix (test-only, `e2e/b3x-ink-extras.spec.ts`):**
- For both filters, draw a lasso over ink and a strip and assert what is selected.
- Capture the wet Pencil layer before lift and compare it with the committed tiles.
- Check a pixel inside the stroke's body that matches the paper colour.
- Press Return until the frame crosses to page 2, and assert the page and the frame.
- Open tab 2 and edit there. Assert that the overview redraws, and that it does not while a pen is held (use
  `palmContact` or a held pointer).
- Compare the full camera with `__nen.engine.getSnapshot`.
- Assert the ids in the erase cases.
- Compare the ink sample before and after the reveal.
- Fix or drop the reduced-motion claim.
- Replace the axe comment with a pane-scoped axe run that keeps `label-content-name-mismatch` enabled
  (`include('[data-testid="zoom-box-pane"]')`, light and dark), plus the existing full-page run, with the rule
  disabled only for B4's pill.

### Failure proofs (pre-fix source restored, then `git restore`)

| Issue | Files restored | Result |
|---|---|---|
| 1, 2, 3 | `git restore --source=8af80a7^ -- src/engine/tape/shield.ts src/engine/tape/index.ts src/engine/tools/eraser.ts` | 10 failed. See the list below the table. |
| 4 | `src/engine/zoomBox/extension.ts` from `1760b31^` | Failed: `zoomBox.test.ts:391` `AssertionError: expected true to be false`, plus `:490` and `:627`. |
| 7 | `controller.ts`, `filter.ts`, `extension.ts` (zoomBox) from `1760b31^` | 6 failed: P7 `:439` `expected 0 to be greater than 0`; P8 `:490` `expected 292 to be +0`. |

The 10 failures for issues 1, 2 and 3:
- P1 `tape.test.ts:1110` `expected [] to deeply equal [ 'ink-x' ]`
- P2 `:1152` `expected [ 'piece1' ] to deeply equal [ 'piece1', 'piece2' ]`
- P3 `:1192` `expected [ 'tape-t', 'ink-x' ] to deeply equal [ 'tape-t' ]`
- P4 `:1209` `expected [ 'ink', 'strip' ] to deeply equal [ 'strip' ]`
- highlighter `:1225` `expected [ 'strip', 'hi' ] to deeply equal [ 'strip' ]`
- real eraser `:1283` `expected null not to be null`
- the truth table `:180`
- the properties `:207` and `:1505`, with `TypeError: compareStrokeOrder is not a function`

The fixer's note quotes older line numbers (n2).

### Mutants of my own (rulings 1, 2, 3; tape and tools suites, 89 tests)

| Mutant | Change | Result |
|---|---|---|
| M-R1 | Re-walk the page on every batch (`recorded.clear(); initialized = false` at the top of the filter) | **Killed**, 4 failed: `:1110` `expected [] to deeply equal [ 'ink-x' ]`, `:1152`, `:1283`, and the session property `:1510` ("Property failed after 26 tests"). |
| M-R1b | No page walk; record only candidate strips | **Killed by one test**: the visible-tail case `:1329` `expected null not to be null`. The session property misses it (m3). |
| M-R2a | Drop "highlighter always under" (`shield.ts:65`) | **Killed**, 4 failed: `:288` `expected true to be false`, `:1225`, `:1376`, `:1510`. |
| M-R2b | Drop the counter comparison (`shield.ts:57-59`) | **Killed** by the `compareZ` agreement property: `:219` `expected +0 to be -1`. |
| M-R3 | `pad = candRadius` (no eraser radius, `shield.ts:178`) | **Killed**, 2 failed: `:288` and the real-eraser P4 precise case `:1393`. |
| M-R3b | `pad = radius` (no candidate footprint radius) | **Survived**, 89/89 passed (m3). |

### Ink-loss probes (real `createEraser`, `pages.edit` and history)

| Case | Result |
|---|---|
| `pointercancel` mid-gesture | Everything is restored exactly. |
| Tool switch mid-gesture | Everything is restored exactly. |
| Undo mid-gesture | `history.undo()` throws `HistoryBusyError` (`src/model/history.ts:507`, via `assertNotBusy` at `:334-337`). The gesture stays consistent, and one Undo afterwards restores everything. |
| Second pointer | Ignored (`eraser.ts:88`, `:111`, `:122`). |
| Strip erased earlier in the same gesture | The hidden ink stays shielded. |
| Strip revealed mid-gesture | Conservative: the ink stays. |
| Strip hidden mid-gesture (remote) after the first-batch walk | Stroke mode: touching the visible tail of an older stroke removes the whole stroke if the strip is not among that batch's candidates. Ruling 1 lets the strip join only through the candidates, so this is within the ruling (m2). It is rare and undoable. |
| Sliced overview holding a stale page | Display only: no edit path reads the overview. It is stale after close and reopen on the same page (m1). |

### Merge checks

- **Parents:**
  - `c7024ef` = `35b377c` + `0c13940`
  - `0ddf19f` = `c7024ef` + `e68f6fb`
  - `ad7268e` = `f46e2aa` + `47f36c1`
  - `8a91b0c` and `988ecac` are not ancestors.
- **One-step comparison:** `git diff --stat $(git merge-tree --write-tree 35b377c 8a91b0c) 0ddf19f` prints nothing.
- **`installs.ts`:** keeps all three regions: B4 at 80-114, B3x at 144-163 and B6 at 164-188.
- **`editor.ts`:** each region appears once:
  - B14p 212-223
  - B4 224-352
  - B6 353-382
  - B12 383-536
  - B3x 537-574, the last
- **Unchanged files:** `createAppServices.ts` and `en.ts` are identical to `47f36c1`, with the `import()` form at 234,
  422 and 439.
- **Coordinator docs:** the fixer's own commits touch none. The `STATUS.md` and `TASKS.md` diffs come from the
  coordinator commits `0c13940` and `23b8907`, which were merged in.

### Commands (all from `. scripts/env.sh`; port 5922)

| Command | Result |
|---|---|
| `npm run typecheck` | Exit 0, 4 projects. |
| `npm run lint` | Exit 0. |
| `npx vitest run src/engine/tape src/engine/zoomBox src/app/editor/inkExtras src/engine/tools src/engine/selection src/app/editor/selection src/app/editor/tools src/app/keyboard src/ui/toolbar src/ui/strings scripts/catalogue-guards.test.ts --maxWorkers=2` | 39 files, 639 tests passed (42.2 s). |
| `npm run build` / `npm run check:dist` / `npm run check:bundle` | Exit 0. `check:dist` passed: 255 files, CSP OK. Initial 184.6 KB ≤ 200; editor 170.4 KB ≤ 250; precache 5.58 MB ≤ 12 MB. |
| `npm run build:e2e` | Exit 0, built from the clean tree after the mutation probes were restored. |
| `E2E_PORT=5922 E2E_WORKERS=2 npx playwright test e2e/b3x-ink-extras.spec.ts --project=chromium-landscape` | 5 passed (35.8 s). |
| The same, `--project=webkit-portrait` under `nice -n 10` | 5 passed (1.7 m). |
| `e2e/b3-toolbar.spec.ts --project=chromium-landscape` | 7 passed (43.5 s). |
| `e2e/b4-pages.spec.ts --project=chromium-landscape` | 11 passed (1.5 m). |
| `node scripts/bundle-report.ts --head 36c2b75 --base 47f36c1` | See "Bundle" below. |
| Failure proofs, mutants, probes | As above. Each was restored, and the tree was clean afterwards. |

### Bundle (against `47f36c1`)

- **Library initial JS:** 184.6 → 184.6 KB gz, really +0.05 KB, within the +1.0 KB cap. Lucide icons stay at 61.
- **Editor chunks:** 160.6 → 170.4 KB gz (+9.8). The main editor chunk went from 106.8 to 116.4, and
  `registerEditor` from 9.3 to 9.5. The other editor chunks are unchanged. The absolute cap is 250 KB.

Module deltas in the editor chunk (gz):

| Group | Modules | Total |
|---|---|---|
| Zoom Box | `ZoomBoxPane.tsx` +2.41, `zoomBox/controller.ts` +1.49, `overviewRenderer.ts` +0.84, `zoomBox/extension.ts` +0.57, `math.ts` +0.53, `filter.ts` +0.15 | ≈ 5.99 KB |
| Study Tape | `tape/tool.ts` +0.86, `tape/extension.ts` +0.66, `shield.ts` +0.52, `TapeOptionsPanel.tsx` +0.48, `toggle.ts` +0.28 | ≈ 2.80 KB |
| Strings and glue | `strings/editor.ts` +0.15, glue +0.14 | ≈ 0.29 KB |
| Small edits | `selection/tap` +0.09, `deviceSettingsAdapter` +0.09, `engineStrings` +0.08, `installs` +0.07, `LassoOptionsPanel` +0.07, `toolsState` +0.06, `toolbarItems` +0.05, eraser +0.05, pen +0.03 | ≈ 0.75 KB |

What could load later:
- **The Zoom Box (≈ 6 KB):** the pane, the controller, `overviewRenderer`, `math` and `filter` could load with
  `lazy()`/`import()` the first time the box opens, the way B4's `PageIndicatorSlotFill` loads. The action
  registration stays eager.
- **`TapeOptionsPanel` (≈ 0.5 KB):** could load the first time its options open.
- **Must stay eager:** `shield.ts`, because the eraser needs it on any page with tape, and the extension and action
  registrations.

No ruling caps this growth, so this is a follow-up, not a finding.

### B4 page indicator pill, for B4's owner (WCAG 2.5.3 Label in Name; not a B3x finding)

- **Element:** a `<button>` in `src/features/templates/ui/PageIndicatorPill.tsx:84-96`, loaded via
  `src/app/editor/pages/index.tsx:13`.
- **Accessible name (`:87`):** `editor.pageIndicatorA11y` = `'{current} of {total}, page navigator'`
  (`src/ui/strings/editor.ts:46`).
- **Visible text:**
  - the `<bdi>` at `:93`, which renders `editor.pageIndicator` = `'{current} of {total}'` (`src/ui/strings/en.ts:119`);
  - plus `` ` · ${zoomPct}%` `` at `:94` whenever `showZoom` is true (`:58`: not fit width, and zoom ≠ fit zoom).
- **What I measured** (axe probe at axe time; chromium-landscape):

| Case | Visible text | Accessible name | Result |
|---|---|---|---|
| 2-page notebook, fit width | "1 of 2" | "1 of 2, page navigator" | Passes the rule. |
| 2-page notebook, Zoom Box open (camera at 250 %) | "1 of 2 · 250%" | "1 of 2, page navigator" | Fails: "Text inside the element is not included in the accessible name". |
| 1-page notebook, Zoom Box open | "1 of 1 · 250%" | "1 of 1, page navigator" | Fails the same way, in light and dark. |

- **Cause:** the zoom suffix, not the page count. The spec comment's "1 / 2" and "multi-page notebooks" are both wrong.
  Any zoom away from fit width triggers it, with or without B3x.
- **Fix for B4:** put the zoom into the name, and start the name with the visible text. For example, when the zoom
  shows, use a key `'{current} of {total} · {zoom}%, page navigator'`.
- **Scope of the disable:** `label-content-name-mismatch` is disabled only at `e2e/b3x-ink-extras.spec.ts:585` and
  `:591` (grep finds it nowhere else).
- **B3x's own UI passes**, with all WCAG 2.0 to 2.2 A/AA and best-practice tags and nothing disabled:

| Scope | Violations | Rules passed | Note |
|---|---|---|---|
| Zoom Box pane | 0 | 18 | The rule marks Zoom in and Zoom out "incomplete" (needs review): their only text is an `aria-hidden` "+" or "−" glyph. The names are fine. |
| Study Tape options, light and dark | 0 | 27 | |
| Lasso options with the Study Tape row | 0 | 20 | |
| Pen options with Pencil selected | 0 | 27 | |
| Full page, 1-page notebook, Zoom Box open, light and dark | Only B4's pill | 36 | |

### X8 numbers

**The numbers hold up as reported, but they show a budget miss.** The note measured overview slices on the dense
fixture under load ≈ 39 on 8 cores: p50 6.38 ms, p95 27.23 ms, max 49.42 ms.

- **Why the miss is structural:**
  - Only the outline warm-up yields to the deadline (`overviewRenderer.ts:272-286`).
  - Each 512 px chunk's `renderBase` plus `appendInk` for every stroke in the chunk runs in one step with no deadline
    check (`:288-297`; `RENDER_CHUNK_PX` at `renderPage.ts:27`).
  - A pane-sized overview is one to four chunks, so one step draws a large share of the page.
- **On a quiet machine:** scaling by load/cores (≈ 4.9×) gives a max near 10 ms and a p95 near 5.6 ms. So the dense
  fixture's draw step can still exceed 8 ms. This is an estimate (unverified); I did not re-measure.
- **What the rulings say:** ruling 8 says "stop and ask" over 8 ms. The coordinator decision says report it, and the
  fixer reported it. The coordinator rules (m4).

### Findings by severity

**Major**
- **R1:** ruling 9 is not met. See "Major R1" above. Lines: `spec:177`, `:216-244`, `:451-465`, `:577-580`,
  `:582-584`, `:601-603`.

**Minor (for KNOWN_ISSUES)**
- **m1: the overview is stale after close and reopen on the same page.**
  - **Cause:**
    - The renderer is created once per mount (`ZoomBoxPane.tsx:250-259`).
    - The PageChange observer is attached only while the box is open (`:397-424`).
    - `setPage` returns early for the same page (`overviewRenderer.ts:144-147`), and `startJob` resets only on a page
      change (`:165-167`).
  - **Effect:** a stroke added while the box was closed is missing from the overview on reopen until the page changes.
    I probed this: the new stroke is never decoded. A stroke removed while closed stays drawn, by the same path (by
    reading).
  - **Severity:** display only, with no data effect. It is a regression from ruling 8's cache.
  - **Fix:** reset the renderer on close, or force `setPage` on open. Add a unit test: close, add, reopen, and the
    stroke is drawn.
- **m2: a strip hidden mid-gesture can miss the shield.**
  - **What happens:** if a remote edit covers a strip after the first batch's walk, the strip joins only when a
    batch's candidates include it. In stroke mode, touching the visible tail of an older stroke that runs under that
    strip removes the whole stroke, including the part the strip now hides.
  - **Why it is a minor and not a major:** this is the task's "strip hidden mid-gesture" check, and the result is
    hidden ink erased. But ruling 1 prescribes it ("A covered strip that appears mid-gesture (a remote edit) joins when
    a batch's candidates include it"; "Remove … the per-batch page walk"). It also needs a concurrent remote edit
    inside one gesture. The stroke was fully visible when the gesture began, and one Undo restores it. The per-batch
    walk of `35b377c` would have caught it, so this is a narrow trade-off that ruling 1 made.
  - **Where it belongs:** with the tape concurrency limit (X4).
  - **Possible fix:** re-walk when a PageChange turns a tape stroke's alpha to covered during a gesture.
- **m3: the shield tests have gaps.**
  - M-R3b survives: with `pad = radius` (no candidate footprint, `shield.ts:178`), all 89 tests pass. `preciseErase`
    reaches spine points within `radius` plus the stroke's half-width (`src/ink/erase.ts:194`). So under that mutant,
    an eraser that passes just outside a strip could cut the spine of a thick stroke under the strip's edge, and no
    test would notice. The code is right; the test is missing.
  - Only one case catches M-R1b, the visible tail at `tape.test.ts:1329`.
  - The session property uses one fixed geometry: strips at y 100, x 80-220, 24 pt; ink at y 100, 110 or 180
    (`:1415-1468`).
  - **Fix:** add a thick-candidate edge case, and randomise strip position, angle and width in the property.
- **m4: overview slices are over 8 ms.** See "X8 numbers". To fix it, bound the draw step: draw a chunk's strokes in
  deadline-sized sub-batches, if B1b's `appendInk` composes additively (unverified); otherwise the coordinator rules
  on a B1b change.
- **m5: the X8 report has gaps.**
  - The wet-draw p95 (budget 1.5 ms) is not separated from the `pointermove` p95.
  - The wet-against-committed diff for tape is not reported.
  - WebKit `pointermove` p95 is 4.0 ms, exactly at the 4 ms budget.
  - The shield's first batch took 23.89 ms under load.
  - All were measured under load ≈ 39.

**Nit (for KNOWN_ISSUES)**
- **n1:** the spec comment says the pill shows "1 / 2" and fails on "multi-page notebooks" (`spec:582-583`). It shows
  "1 of 2 · 250%", and it fails on any zoom away from fit width.
- **n2:** the fixer's note quotes outdated proof lines. It cites `tape.test.ts:689/726/797/781` and
  `zoomBox.test.ts:339/387`; they are now `:1110/:1152/:1225/:1209` and `:391/:439`.
- **n3:** `eraser.ts` splits its hit loop (an `eligibleIds` loop plus a second loop) outside the B3x region. That is
  wider than exception 3's "one call", but the behaviour is the same.
- **n4:** a tap on the overview with no pointerdown seen still moves the frame.
- **n5:** the `isTopBand` heuristic in the toolbar-inset measure (`ZoomBoxPane.tsx:188-240`) assumes the toolbar is a
  top band. It works for the docks tested, but it is brittle.
- **n6:** the E2E for rulings 4 and 17 uses `focus()`, so "Tab reaches the controls" is not asserted.
- **n7:** the "tape options" screenshot that "Done means" asks for is missing. `spec:281-285` looks for a toolbar
  button named "Study Tape", which never exists, so it skips silently. The options do open from More → Study Tape when
  tape is active (`EditorScreen.tsx:237-240`), by tap and by keyboard; I checked both. My shots in
  `.shots/B3x-recheck/` show a clean panel in light and dark.
- **n8:** at 320 pt the pane is 343 px tall, 42 % of the height. That is acceptable, but it is a lot of a small
  window; V1's layout should revisit it.

### Follow-ups for KNOWN_ISSUES

- **From this re-check:** m1 to m5 and n1 to n8, as above.
- **For B4's owner:** the page indicator pill fails WCAG 2.5.3 whenever its zoom suffix shows (details above). After
  that fix, remove the two `disableRules` in `e2e/b3x-ink-extras.spec.ts:585` and `:591`.
- **For the editor chunk:** lazy-load the Zoom Box (≈ 6 KB gz) and `TapeOptionsPanel` (≈ 0.5 KB gz) on first use.
- **Already listed by the coordinator:**
  - the U1 toolbar-inset variable
  - the keymap rule for bare Enter while a widget has focus (B12's owner)
  - the focus puck's `pen` icon for Pencil and tape (B3's owner)
  - nit 25 (G1 and V1) and nit 27 (B3's owner and D4c)
  - the tape concurrency limit (X4)
  - the original review's unverified items

### Unverified

- Real iPad Pencil pressure, tilt, hover and palm; 120 Hz feel; the grain look.
- Overview slice time on a quiet machine or a device (estimate only).
- The coverage numbers. I took them from the note (ticket 159) and did not re-run them.
- A PDF page's pending background in the overview on a device.
- A remote strip move mid-gesture keeping the old outline in the session (by reading only).
- VoiceOver names and announcements on a device; an iPadOS hardware Return.

## Re-check 2 (2026-12-08)

- **Commit re-checked:** `a1ac2e9` on `Kav-1n/b3x-ink-extras`. `git log --first-parent aa68276..a1ac2e9` lists 10
  commits:
  - the merge `c2e37e4` (of the sync train `41a339c`);
  - the fixes `20bb9b7` (m1), `2a33b08` (m3, tests only) and `3e12fb5` (`math.ts`, the coordinator-approved exception);
  - the test commits `fc21f81`, `07c94a0`, `a57d9f8`, `8e905c1` and `94e0ffb`, and the note `a1ac2e9` ("Fix round 2"
    in `docs/notes/B3x.md`).
- **Bundle base:** `41a339c`.
- **Re-checker:** claude-opus-5-5 on Antigravity, a different model family from the fixer (gemini-4-neon).
  - Port 5922.
  - Server load 26 to 38.
  - Time box: 18:54 to 19:45 UTC.
- **Rulings checked:** `docs/task-specs/reviews/B3x-fix2.md` (main checkout) and the "Fix round 2" section of
  `docs/notes/B3x.md`.
- **Scope:** `git diff --stat c2e37e4 a1ac2e9` touches only the allowed paths and the approved `math.ts`:
  - the spec;
  - `ZoomBoxPane.tsx`, `overviewRenderer.ts`, `inkExtras.test.tsx` and `zoomBox.test.ts`;
  - `tape.test.ts`;
  - `math.ts`;
  - `docs/notes/B3x.md`.

  `git diff aa68276 a1ac2e9` is empty for `src/engine/tape/shield.ts` and `src/engine/tools/eraser.ts`.
- **Method:**
  - I read every commit in the round.
  - I restored the pre-fix sources of `20bb9b7` and `3e12fb5` to show that their tests fail without the fixes.
  - I re-applied my round-1 mutants M-R3b and M-R1b.
  - I disabled the Zoom Box contact gate, and then its contact-end flush. For each I rebuilt the E2E bundle and ran
    the Zoom Box E2E test with temporary lines that log tab 1's stroke count and the overview's dark-pixel count.
  - I ran the commands below and looked at the Study Tape options shots.
  - I undid every mutation with `git restore`, and `git status` was clean before this commit.

### Verdict

**PASS (re-check 2): 0 blockers, 0 majors, 3 minors, 4 nits.**

- **The fixes are in, and their tests fail without them.**
  - m1: the overview is reset on close.
  - m3: the thick-candidate case and the random strip geometry are in, and they kill M-R3b and M-R1b.
  - `math.ts`: the page-edge tolerance.
  - Rulings 4 and 5 are met, and the Study Tape options shots are right in light and dark.
- **Every R1 bullet now asserts an effect.** No assertion is hollow, and no skipped branch can bypass one. Three are
  weaker than the ruling's wording, but each still fails on the main regression it targets:
  - m7: Return checks the direction but not "one line";
  - m8: the tab 2 check has no sync point, and its held pen draws a dot on the lift. So the E2E test cannot see a
    broken contact-end flush; the unit test catches that, and the E2E test does catch a broken gate;
  - n9: Close cannot see `xPt`.
- **The merge meets the conditions as stated, but it lost one B3x behaviour (m6).** The sync train moved
  `presetIcon` into `src/app/editor/tools/presets.ts`. It left an empty `// region B3x` there, and nothing filled it,
  so a Pencil preset now shows the generic pen icon and is named "Pen". This touches no ink, and `presets.ts` was
  outside this round's paths, so it is a train-8 merge item. It is the first follow-up below.
- **The bundle is within its caps.**
  - Initial JS: +0.04 KB gz against the +1.0 cap.
  - Editor: 164.3 → 174.2 KB gz against the absolute cap of 250.
- **No new way to lose ink or erase hidden ink.** The shield and eraser sources are unchanged in this round. m1 is
  display-only.

### Items 1 to 7

| Item | Result | Evidence (file:line at `a1ac2e9`) |
|---|---|---|
| 1. Merge `41a339c` | **Met as stated** (m6 below) | **Parents and conflicts:** `c2e37e4` has parents `aa68276` and `41a339c`. `git merge-tree --write-tree aa68276 41a339c` (tree `843e729d`) conflicts only in `src/app/editor/toolbarItems.ts` and `src/ui/strings/editor.ts`, and `git diff 843e729d c2e37e4` touches only those two files. So nothing else was merged and the merge is not evil. No later commit touches either file. **`editor.ts`:** both sides are kept with no lines removed. Each region appears once: B14p 212-223, B4 224-352, B6 353-382, B12 383-536, U2 537-552 and B3x 553-590 (the last). The B3x region is byte-identical to `aa68276`. **`toolbarItems.ts`:** the EXTRA_MORE `// region B3x` (61-66: `tool.select:tape`, `zoomBox.toggle`, `tape.revealAll`, `tape.hideAll`) is unchanged, and the train's lines are kept. The pen slot combines both sides at `:127`. **Lost:** B3x's `presetIcon` Pencil branch (`aa68276:toolbarItems.ts:90-91`) did not survive, because the train moved `presetIcon` to `presets.ts:89-92` (m6). |
| 2. R1 bullets | **Met** (m7, m8, n9 to n11) | See the per-bullet table below. |
| 3. m1 | **Met** | **Fix:** `ZoomBoxPane.tsx:400-403` calls `overviewRendererRef.current?.reset()` when the box closes. `overviewRenderer.ts:151-153` runs `reset()` → `resetForPage(null, null)`, so the next open's `setPage` (`:146-149`) runs `resetForPage(pageId, accessor)` (`:78-87`). That queues every id for the same sliced drain a first open uses (`:111-121`, which yields on `deadline.timeRemaining()`), so opening stays sliced (by reading; the m1 test does not assert slicing). **Test** (`inkExtras.test.tsx:600-778`): open draws `s-remove` (`:752`). Close, delete `s-remove` and add `s-added` (`:754-759`). Reopen: `#dc2626` is gone (`:767`) and `#0e7278` is drawn (`:768`). **Proof:** with both files restored from `20bb9b7^` the test fails at `inkExtras.test.tsx:767:77`, `AssertionError: expected true to be false` (1 failed, 5 passed). |
| 4. m3 | **Met** | **Thick-candidate case** (`tape.test.ts:1398-1422`): `ink-thick` is 20 pt wide (footprint radius 10) under a strip, and a precise eraser passes just outside the strip but inside the candidate's footprint. It must survive (`:1422`). **Random strip geometry** (`:1444-1475`): `stripX0` 110-160, `stripY` 92-124, `stripDy` -24..24, `stripWidth` 12-36, eraser x 80 or 140, both modes, 1-3 batches. **Mutants:** M-R3b (`pad = radius` at `shield.ts:178`) is killed at `:1422:46`, `expected null not to be null` (1 failed, 88 passed). M-R1b (no page walk at `shield.ts:142`) is killed at `:1330:51` and by the property at `:1570:60`, "Property failed after 22 tests" (counterexample: a 12 pt strip at x 110, y 93, eraser x 80), 2 failed, 87 passed. In round 1 the property missed M-R1b. `shield.ts` and `eraser.ts` are unchanged in this round. |
| 5. Rulings 4 and 5 | **Met** | **Ruling 4:** More → Study Tape twice (`spec:481-482`, the way a user opens an active tool's options) with no `if`. The dialog and its hint "Tap a strip to reveal or hide it." are visible (`:485`), then `tape-options-light` (`:486`) and `tape-options-dark` (`:489`) are taken. Both `.shots/B3x/chromium-landscape-tape-options-{light,dark}.png` look right: the panel is anchored under More with the title, hint, palette tabs, 12 swatches (lavender checked), the light and dark paper preview, three width presets, the 24.0 pt slider and a preview stroke; the dark chrome is correct. **Ruling 5 (n6):** `pane.focus()`, then Tab, then `expect(moveLeftBtn).toBeFocused()` (`:808-812`), then Enter moves the frame left. |
| 6. `math.ts` | **Met** | **Change:** `PAGE_EDGE_SNAP_TOLERANCE_PT = 1` (`math.ts:37-43`) is used in `atBottom` (`:147`) and `atTop` (`:182`). `camera.restore` snaps to device pixels, at most `0.5 / (zoom · dpr)` pt; at the lowest magnification (1.5, `math.ts:11`) and dpr 1 that is 0.33 pt, so 1 pt covers every magnification. **Proof:** with `math.ts` restored from `3e12fb5^`, `zoomBox.test.ts:190:23` fails with `expected { pageId: 'p1', xPt: +0, topPt: 592 } to deeply equal { pageId: 'p2', xPt: +0, topPt: +0 }` (1 failed, 10 passed). **Cannot skip a line or wrap early.** A line step is `max(1, frame.h)` with `frame.h = viewport height / zoom` and magnification at most 4.0 (`:14`), so a step is tens of points, far more than 1 pt (about 200 pt at 350 % in the E2E viewport). `frameFromCamera` (`:78-89`) shortens `h` only at the page bottom, where the frame sits at `maxY` under either tolerance. On the first or last page the wider check returns the same `topPt` as before (`:158-159`, `:194-195`). With a neighbouring page, a frame within 1 pt of the edge now wraps instead of nudging less than 1 pt; the band it skips is under 1 pt, holds no line of writing, and stays visible in the overview. |
| 7. Bundle against `41a339c` | **Met** | Initial JS 185.5 → 185.5 KB gz (+0.04 KB real, cap +1.0; the fixer reported +0.05). Editor 164.3 → 174.2 KB gz (+9.9; absolute cap 250). Lucide icons 61 → 61. |

#### R1, bullet by bullet

| Bullet | Result | Evidence (`e2e/b3x-ink-extras.spec.ts`) |
|---|---|---|
| Lasso filters | Met | Study Tape off: the selection is exactly `[inkId]` (`:701`). Handwriting off: exactly `[tapeId]` (`:715`). Both are read through `__nen` `snapshot('selection')`. |
| Pencil, wet equals committed | Met (n10) | The pen is held after the last move (`:339-350`). Wet samples need layer `wet` and alpha > 100, and at least one is required (`:357`). After the lift each point is polled until the top layer is `ink`, so a committed grain hole fails, then RGB is compared within `WET_COMMIT_TOL = 16` (`:314`, `:360-366`). The tolerance is stated in the test and in the note (`B3x.md:244`). The `if (committed)` at `:363` comes after `expect(committed).not.toBeNull()`. |
| Grain hole | Met (n11) | `PAPER_TOL = 16` is stated (`:373`). The paper sample is beside the stroke (`:374`). The interior band is dy -1..1 on a 12 pt Pencil stroke, x 190-290: at least one sample must be paper and more than 50 ink (`:400-401`). The Ballpoint control is 12 pt, in the same band: more than 200 ink and no paper (`:442-443`). The alpha count is gone. |
| Return | Partly met (m7) | Two Returns, each asserted only as `top > previous` (`:833-841`). The page-break loop meets its part: at most 16 Enters, each must change the page or move `topPt` by more than 1 pt (`:951-964`), and it ends on page 2 (`:965`) with the frame top under 5 % (`:966`). |
| Tab 2 | Met (m8) | The first remote stroke is polled until the overview's dark-pixel count rises (`:879`); the ruling asks for a pixel at the stroke's place. A pen contact is held on tab 1 (`:883-904`) while tab 2 draws again. A fixed 300 ms wait follows, then "no change" (`:915-917`). After the lift the count is polled until it rises (`:942`). With the contact gate disabled the test fails. With the contact-end flush disabled it still passes, because the lift draws a dot (m8). |
| Close | Met (n9) | The box is closed right after opening, then the snapshot is polled to `toEqual(beforeCam)` (`:736-741`). The snapshot is `viewport` {zoom, fitWidth, topPt} plus `pageId` from `engine.getSnapshot` (`:97-108`, via `src/app/editor/e2e.ts:24`). |
| Erase | Met | Stroke erase: the ids equal `[inkId]` (`:643`). Precise erase: `inkId` is kept and `tapeId` is gone (`:673`). |
| Reveal | Met | The sample is compared with `inkBeforeTape` (`:475`) within `REVEAL_INK_TOL = 64` per channel and alpha > 200 (`:528-536`). The note explains 64: the revealed strip is composited at 30 % (`B3x.md:246`). |
| Reduced motion | Met | Under `reduce`, `getAnimations({ subtree: true })` is 0 on the open pane (`:986-994`) and on the Study Tape options (`:996-1006`). The comment says it guards future animations. |
| Axe | Met | `runAxe` (`:216-230`) uses `AxeBuilder` with `NEN_AXE_TAGS`, disables nothing and expects no violations. Pane-scoped and full-page runs (only `[data-testid="page-indicator-wrap"]` excluded) run in light (`:851-852`) and dark (`:857-858`). The comment names KNOWN_ISSUES `B4PILL` and the zoom suffix "1 of 2 · 350%" (`:849-850`). |

Other `if`s in the spec: `:651` and `:1058` only bring the UI to a known state. `:755` and `:1096` follow
not-null expects. `:1068` can skip the round-1 320 pt containment check if a bounding box is null (n12).

### Failure proofs and mutants (each restored with `git restore`; tree clean afterwards)

| Probe | Change | Suites | Result |
|---|---|---|---|
| m1 proof | `ZoomBoxPane.tsx` and `overviewRenderer.ts` from `20bb9b7^` | `src/app/editor/inkExtras` | **Fails:** `inkExtras.test.tsx:767:77` `AssertionError: expected true to be false` (1 failed, 5 passed). |
| `math.ts` proof | `math.ts` from `3e12fb5^` (tolerance `1e-3`) | `src/engine/zoomBox` | **Fails:** `zoomBox.test.ts:190:23` `expected { pageId: 'p1', xPt: +0, topPt: 592 } to deeply equal { pageId: 'p2', xPt: +0, topPt: +0 }` (1 failed, 10 passed). |
| M-R3b | `pad = radius` (`shield.ts:178`) | `src/engine/tape`, `src/engine/tools` (89 tests) | **Killed:** `tape.test.ts:1422:46` `expected null not to be null` (1 failed, 88 passed). It survived in round 1. |
| M-R1b | No page walk: `for (const sid of [] as string[])` (`shield.ts:142`) | the same | **Killed:** `:1330:51` `expected null not to be null`, and the session property `:1570:60` "Property failed after 22 tests" (2 failed, 87 passed). In round 1 only the visible-tail case killed it. |
| Gate mutant | Contact checks removed: `if (!live.open)` at `ZoomBoxPane.tsx:288` and `if (!current.open)` at `:367`; E2E bundle rebuilt | `e2e/b3x-ink-extras.spec.ts -g "Zoom Box"`, `chromium-landscape` | **Killed:** `spec:917` (line number without the probe lines) `Expected: 12, Received: 24` (1 failed, 1 passed). At the 300 ms check tab 1 already held tab 2's stroke (3 → 4 strokes). |
| Flush mutant | `if (false && …)` in the contact-end flush (`ZoomBoxPane.tsx:434`); E2E bundle rebuilt | The Zoom Box E2E test, then `src/app/editor/inkExtras` | **Survives the E2E test** (1 passed): the lift adds a stroke (4 → 5), and that local change redraws the overview with the deferred stroke. **Killed by the unit test:** `inkExtras.test.tsx:565:23` `expected +0 to be 1`. The m1 test after it then times out at `:600`, a knock-on from the fake timers (2 failed, 4 passed). |

### Commands (all from `. scripts/env.sh`; port 5922)

| Command | Result |
|---|---|
| `npm run typecheck` | Exit 0, "All 4 TypeScript projects passed". |
| `npm run lint` | Exit 0. |
| `npx vitest run --maxWorkers=2 src/engine/tape src/engine/zoomBox src/app/editor/inkExtras src/engine/tools src/engine/selection src/app/editor/tools src/app/keyboard src/ui/toolbar src/ui/strings scripts/catalogue-guards.test.ts` | 32 files, 534 tests passed (23.9 s). This matches the note. |
| `npm run build` / `npm run check:dist` / `npm run check:bundle` | Exit 0. `check:dist`: 259 files checked, CSP verified. `check:bundle`: initial 185.5 KB ≤ 200, editor 174.2 KB ≤ 250, precache 5.75 MB ≤ 12 MB (255 files). |
| `node scripts/bundle-report.ts --base 41a339c` | Exit 0. See "Bundle" below. |
| `npm run build:e2e` | Exit 0. Built from the clean tree after the unit mutants were restored. Rebuilt for each E2E mutant, then once more from the clean tree at the end (19:16 UTC). |
| `E2E_PORT=5922 E2E_WORKERS=2 npx playwright test e2e/b3x-ink-extras.spec.ts --project=chromium-landscape` | 5 passed (41.1 s). |
| The same, `--project=webkit-portrait` under `nice -n 10` | 5 passed (1.4 m). |
| `e2e/b3-toolbar.spec.ts --project=chromium-landscape` | 7 passed (37.9 s). |
| The Zoom Box E2E test with probe lines: `-g "Zoom Box"` (gate mutant), then `-g "Zoom Box: focus"` (clean, then flush mutant) | 1 failed and 1 passed; 1 passed; 1 passed. The first remote redraw took 166, 415 and 408 ms, measured by `expect.poll` with its poll steps. The probe lines were removed with `git restore`. |

### Bundle (against `41a339c`)

- **Library initial JS:** 185.5 → 185.5 KB gz, +0.04 KB real, within the +1.0 KB cap. Lucide icons stay at 61 (none
  added or removed). No package, source area or module moves by 48 B or more.
- **Editor chunks:** 164.3 → 174.2 KB gz (+9.9), all of it B3x, since the base has no B3x. The absolute cap is 250 KB.
  The chunks are:
  - `editor` 118.6
  - `ink` 29.6
  - `registerEditor` 9.9
  - `extension` 5.7
  - `thumbnails` 5.1
  - `procedural` 3.2
  - `types` 1.2
  - `useLiveSettings` 0.8
- The round-1 follow-up still stands: lazy-load the Zoom Box (about 6 KB) and `TapeOptionsPanel` (about 0.5 KB).

### Findings by severity

**Blockers: none. Majors: none.**

**Minors (3):**

- **m6, the merge lost B3x's Pencil preset icon, and the train's preset name has no Pencil entry.**
  - **What was lost:** `aa68276:src/app/editor/toolbarItems.ts:90-91` (`// B3x: pencil preset icon`,
    `if (id === 'pencil') return 'pencil-line'`). The train moved `presetIcon` to
    `src/app/editor/tools/presets.ts:89-92`, which reads `PRESET_TOOL_META` (`:34-41`). That map's `// region B3x`
    (`:39-40`) is empty, so a Pencil preset (`TOOL.pencil`, code 5) shows:
    - the generic `pen` icon, which is also Fineliner's;
    - the fallback name "Pen" from `presetToolName` (`:94-98`), so its accessible name (`buildPresetAriaLabel`)
      reads "Preset n: Pen, …";
    - "Pen, …" as its More-menu detail (`buildPresetMoreDetail`).
  - **Why no test caught it:** the spec's preset step checks only the Pencil radio.
  - **Fix:** in the B3x region add `pencil: { icon: 'pencil-line', nameKey: 'editor.toolPencil' }`, add
    `'editor.toolPencil'` to `PresetToolNameKey` (`:21-26`; the string is at `editor.ts:555`), and add a unit test for
    the icon, the name and the aria label.
  - **Why it is not a major:** no ink is at risk. The merge conditions as worded hold (B3x region unchanged, the
    train's lines unchanged, nothing else merged), and `presets.ts` was outside this round's allowed paths.
  - **Where it lands:** at the train-8 merge (B8 and B3x), or in the first B3x follow-up.
- **m7, Return checks only the direction (`spec:833-841`).** Each Return asserts `top > previous`, not "one line" as
  ruling R1 words it.
  - **What gets through:** two lines per Return, for example a handler that fires twice. The unit tests pin
    `stepFrameNewLine`'s step (`zoomBox.test.ts:180-192`) but not the key wiring. The page-break loop's 16-Enter bound
    only catches steps that are too small.
  - **Fix:** read the frame's height in % and assert that `top1 - top0` and `top2 - top1` each equal it within 0.5.
- **m8, the tab 2 check has no sync point, and its held pen draws (`spec:883-917`, `:942`).**
  - **The wait:** after tab 2's second stroke the test waits a fixed 300 ms, then asserts that the overview has not
    changed. It never confirms that tab 1 has received the stroke.
    - On this server it had: in all three probe runs tab 1 held tab 2's stroke at the check (3 → 4 strokes), and the
      gate mutant fails at `:917`.
    - The first remote redraw took 166 to 415 ms (poll steps included), so on a slower runner the check could pass
      without testing the gate.
  - **The held contact:** it is a pen `pointerdown` (id 88) with a drawing tool active, so the lift commits a dot
    (4 → 5 strokes, measured).
    - That local change redraws the overview by itself, so the test still passes with the contact-end flush disabled.
      The "one redraw after the lift" half cannot catch a missing flush.
    - It would still catch a contact that never ends, such as a leaked contact token, because the dot's change would
      then be gated too (by reading).
    - The dot lands in the test's own notebook, so no user ink is at risk.
  - **Cover meanwhile:** the unit test kills the flush mutant (`inkExtras.test.tsx:565`), and the E2E test kills the
    gate mutant.
  - **Why it is not a major:**
    - the ruling allows holding a pointer down;
    - the held half fails without the gate;
    - the post-lift poll can still fail;
    - a unit test that fails without the flush pins the missing-flush case.
  - **Fix:**
    - Poll tab 1's stroke count until tab 2's stroke has arrived, then assert that the overview has not changed.
    - Hold the contact with `palmContact` or a pointer that does not draw, and assert that the lift leaves the stroke
      count unchanged.
    - Check a pixel at the remote stroke's place, as the ruling words it, instead of a page-wide count.

**Nits (4):**

- **n9, Close compares 4 of the 5 `CameraState` fields (`spec:741`).**
  - **Why:** `ViewportSnapshot` (`src/engine/types.ts:488-492`) has no `xPt`, so a Close that lost only the horizontal
    offset would pass.
  - **Impact:** harmless while the state before opening is fit-width (unverified).
  - **Fix:** add `xPt` to the viewport snapshot (engine owner), then compare it.
- **n10, wet against committed compares RGB, not alpha (`spec:364-366`).** The layer poll at `:360` catches a committed
  hole, but a fainter committed pixel would pass. Add an alpha tolerance.
- **n11, "most are ink" is `inkCount > 50` of 303 samples (`spec:400`).** That is not most. The Ballpoint control in the
  same band (`:442-443`) shows the band lies inside a 12 pt body, so the paper hits are grain holes. Assert more than
  151.
- **n12, `if (dBox && pBox)` (`spec:1068`) can skip the 320 pt Pencil-segment containment check.** Both elements are
  asserted visible first, so in practice it runs. Replace the `if` with not-null expects.

### Follow-ups for KNOWN_ISSUES

- **m6 first (train-8 merge):** fill the empty `// region B3x` in `src/app/editor/tools/presets.ts:39-40` with the
  Pencil entry, add `'editor.toolPencil'` to `PresetToolNameKey`, and add the unit test.
- **Test tightening in `e2e/b3x-ink-extras.spec.ts`:** m7 (one-line Return), m8 (a tab 2 sync point, a contact that
  does not draw, and a pixel at the stroke's place), n10, n11 and n12.
- **For the engine owner:** expose `xPt` in `ViewportSnapshot`, then make the Close check compare it (n9).
- **For B4's owner:** `B4PILL`, the zoom suffix in the page indicator's accessible name. After the fix, remove the
  `exclude('[data-testid="page-indicator-wrap"]')` at `spec:852` and `:858`.
- **Still open from re-check 1:** lazy-load the Zoom Box and `TapeOptionsPanel`, plus m2 (remote mid-gesture strip,
  X4), m4, m5 and n1 to n8 as listed there.

### Unverified

- Whether the state before opening (`beforeCam`, `spec:724`) is fit-width, so that `xPt` does not matter (n9).
- How long the cross-tab hop takes on WebKit or a loaded CI runner. In three chromium runs here, m8's 300 ms wait
  covered it.
- That m8's post-lift poll fails on a leaked contact token: I checked this by reading only.
- That opening stays sliced after `reset()`: I checked it by reading `overviewRenderer.ts`; no test asserts it.
- Real iPad Pencil, palm and VoiceOver behaviour, as in re-check 1.
