# LEFTOVERS-17: check of fix 1

Date: 2026-12-26. Checked `14551c2c..1d4f0359` and `484bd4ef..1d4f0359`. Branch `Kav-1n/leftovers-17-check1`. No app code
and no test changed. All input is synthetic or Playwright's; nothing was tried on an iPad.

## Verdict: READY

Review findings 1 to 3 are gone. Three low points below; none blocks.

## Findings

### 1. Low: fit width stays off after a wider page arrives under the Pencil

`src/engine/camera/camera.ts:290`. Tried with a landscape Insert PDF and with a write straight into the notebook
document, as a sync pull does. The zoom and the stroke stay right. After that:

- the page pill shows the percentage ("2 of 4 · 127%"), which is the only sign;
- rotation and reopening the note do not bring fit width back. After turning from landscape to portrait the page is
  1,092 px wide in an 820 px window, cut off on the right;
- **Fit width** (`view.zoomFit`) brings it back.

On `7407f32f` fit width stays on, but the page is rescaled under the Pencil: the stroke is stored in the wrong place
(for example y from -452 to 71, where a level line at 71 was drawn) and is off screen. The new behaviour is much better.

### 2. Low: after a page above is deleted, the view moves once after the lift

`camera.shift` leaves the view past the start of the note, and it springs back when the Pencil lifts (the written page
moves 200 px up on both projects). This is documented in `LEFTOVERS-17.md`. The stored stroke is right.

### 3. Low (by reading, not tried): a smooth scroll begun during a stroke can override the shift

`src/engine/camera/camera.ts:302`. `restore` used to cancel a running scroll; `shift` leaves it running with its old
start and end. It needs a finger page key or page button while the Pencil is down, and a change above within the
scroll's duration. Such a jump already moves the page under the stroke (`KNOWN_ISSUES.md`).

## Claims and questions

"Both" is chromium-landscape and webkit-portrait.

| Question | Result |
|---|---|
| Pencil on the lower page: add after, Duplicate, Insert PDF, delete above | Page stays, stroke stored within 1.5 px (builder's tests, which I also ran on repeat) |
| Same: sync write, redo, undo of an add above, zoomed in and panned (my probes, both) | Page moved at most 0.5 px; stored points exact; ink on screen |
| Undo restores a page above; another window | The builder's tests pass, also 10 times over |
| Stale anchor after lift, cancel, blur, tab hidden, pen and mouse together | None: the next insert again leaves the **top** page put (both) |
| Stale anchor after lost capture | None, with a real mouse and `releasePointerCapture` (both) |
| Written page removed | View unchanged, no jump on the next add. I did not check the builder's "stroke is not stored" |
| After the lift: scroll, relayout, rotate and back | No jump beyond the 5 px wheeled and the refit of a widened page |
| Rotation with the Pencil down | Refits and moves the page, exactly as on `7407f32f` |
| Undo and Redo without a contact | Scroll to the changed page, same positions as on `7407f32f` |
| Announcement, ordinary add, Duplicate, insert before, Insert PDF | No page count (Insert PDF keeps its own progress text) |
| Announcement, view stayed: add twice, Duplicate, insert before, Insert PDF | Once each, the number the pill shows |
| Touch, pinch, glide, jump to fit, first ink | The diff changes none of their paths; their specs pass. `heldPageId` is called only on a relayout. First ink was not timed |
| `pen-stop-lower.spec.ts` on `99b66f16` app code | 16 of 16 failed; the 18 announcement cases of `pen-stop-add` failed too |
| 10 repeats of `pen-stop-lower` (chromium-landscape, webkit-landscape, webkit-portrait) | 240 of 240 |
| Swipe test, 40 runs on webkit-landscape | 40 of 40 |

## Part 2

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`--maxWorkers=2`) | 447 files passed, 1 skipped; 6,000 passed, 2 expected fail, 3 skipped |
| `build`, `check:bundle`, `check:deps` | pass; library entry 195.9 of 200 KB, editor 234.9 of 250 KB |
| 24 spec files on their projects, 8 queued shards | 722 passed, 70 skipped, 0 failed |
| Visual baselines (in the shards) | No failure, no snapshot file changed |

The specs: `pen-stop-add`, `pen-stop`, `pen-stop-lower`, `pull-add-page`, `focus-clear`, `b4-pages`, `b7-pdf`,
`hf7-add-page-card`, `b3s-selection`, `editor-camera`, `type-scroll`, `v1-visual-baselines`, `b3-ink`,
`b3x-ink-extras`, `editor-ink`, `hf2-ink-sharpness`, `hf4a-ink-necks`, `editor-lifecycle`, `storage`, `b2w-boot`,
`library-core` and the three `b11w-sync-*`. No full browser run.

## Stays unproven

- A real iPad and Pencil.
- A sync pull through the real sync code with the Pencil down (I wrote into the document directly).
- Finding 3.
- Writing in the zoom box while a page is added: it does not hold the page (unchanged, not tried).

## Logs

`.shots/leftovers-17-check1/` (ignored by git): probe specs (`c1*.spec.ts`), turn scripts, probe, repeat, gate and
shard logs, screenshots. Keep until checked.
