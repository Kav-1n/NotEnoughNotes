# TRAIN-17: check

Date: 2026-12-27. Checked `7407f32f..6018ac7e` on `Kav-1n/train-17-check`, by a worker that built none of it
(Claude Sonnet 5.6). No app code and no test changed. All input is synthetic or Playwright's; nothing was tried on an
iPad. Nothing was pushed, merged or deployed.

## Verdict: READY TO MERGE

Every claim about the tree and the figures holds. Four low points below; none blocks.

## Findings

### 1. Low, older than this train: Tab during a stroke can move the page under the Pencil

`src/engine/core/engine.ts:950` (`revealFocused`) and `:900` (`panInsteadOfScroll`) have no `held()` guard. Only the
new `clearFocused` (`:964`) has one. Probe: the Pencil (a held mouse) down at the top of a zoomed note, then Tab to
"Add new page" after the last page: the view moved 3,410 px while the contact stayed down, on `chromium-landscape` and
`webkit-portrait`. A stroke that goes on would land elsewhere. It needs a keyboard Tab while the Pencil is on the
glass. `revealFocused` is the same on `7407f32f` (read, not run there). `docs/KNOWN_ISSUES.md` does not list it.

### 2. Low: the iPad list names the wrong button

`docs/notes/TRAIN-17.md`, iPad step 3 says **Add page**. The button after the last page is **Add new page**
(`src/ui/strings/editor.ts:48`). "Add page" is the corner button of step 1.

### 3. Low: "What changed for Kavin" says more about Tab than is true

"A button or link that Tab lands on is moved out from under the toolbar and the page number." It is not moved while the
Pencil or mouse is down, nor where no place within reach is clear (the end or start of the note, a control too tall).
`docs/KNOWN_ISSUES.md` says the second. Plain wording: "is moved out from under the toolbar and the page number where
the page can move far enough".

### 4. Low, by reading: Tab during the spring back measures the control where it is at that instant

`src/engine/core/clearOfBars.ts:92` returns when the control is clear now, also while the page is still springing back.
A control that the spring back then carries under a bar would stay there. A pan in that window also ends the animation
at once (`panBy`). The window is 300 ms, only at the start or end of the note. I did not reproduce a control that
could have been cleared and was not.

Not a finding, but the task's wording: there is one new `test.skip` since `7407f32f`, a project guard with a reason
(`e2e/focus-clear.spec.ts:358`, "WebKit only"). No new `.only` or `.fixme`.

## FOCUS-CLEAR and LEFTOVERS-17 together

Probes on `chromium-landscape` and `webkit-portrait`, held mouse for the Pencil.

| Case | Result |
|---|---|
| A control focused under the page number and toolbar, then a page added above while held, then Tab while held | Written page moved at most 0.5 px; Tab did not move the view; no change at the lift |
| Shift+Tab, Tab after that lift | The control is brought clear |
| Tab just after a stroke, link under the page number | Brought clear |
| Tab to a control off screen while held | Finding 1 |
| Tab during the spring back at the end of the note, link at six heights | On `chromium-landscape` the spring back was running at the key in 5 of 6; the view ended at the end of the note every time and did not move on a further wheel step. On `webkit-portrait` it had already ended, so nothing was tested there |

No page stayed held: after each lift the view scrolled and panned again. The link that lay under the page number at the
very end of the note stayed covered, with and without the spring back; the page cannot move further there.

## The tree

- `7407f32f`, `3a1eaa91` and `2a036f93` are ancestors of `6018ac7e`. The merge `484bd4ef` has an empty
  `--remerge-diff`: no hand edits, nothing dropped.
- After the reviewed heads (`4d8eba62`, `1d4f0359`) only notes: `FOCUS-CLEAR-check1.md`, `LEFTOVERS-17-check1.md`,
  `TRAIN-17.md`.
- `package.json`, `package-lock.json`, the Playwright and Vitest configs, snapshots, `src/model`, `src/storage`,
  `src/sync` and `src/core`: no diff since `7407f32f`.
- Three test ids of train 16 are gone: one `pen-stop` test on three projects, split into one test per input.

## The train's figures

Read from `../train14/.shots/train17/`.

- 28 reports: 2,078 tests, 1,917 passed, 161 skipped, 0 failed, 0 flaky, none retried, 8 projects.
- `playwright test --list` on `6018ac7e`: 2,078 tests in 83 files, the same set test for test as the reports. The
  other two spec files under `e2e/` outside `perf` (`d4-shots`, `u2-sheet`) are off by config unless asked for.
- The per-shard table matches the reports row by row. Visual: 19 passed, 15 skipped.
- All 161 skips carry a skip reason (project, engine or screenshot guards).
- Unit, bundle, dist, dependency, token and format/type/lint logs say what the note says.

### Shard 26: the server, not the app

The same 74 tests, summed test time:

| Run | Summed | Wall | Load |
|---|---|---|---|
| Train 16 (split differently, so these 74 came from two of its jobs) | 1,217 s | | |
| Train 17 gate, `2a036f93` | 1,661 s | 14.1 min | 8.4 at start, 13.6 at end |
| This check, `6018ac7e` | 857 s | 7.3 min (73 passed, 1 skipped) | 4.6 at start, 8.3 at end |

With less load the same code is faster than in train 16. No sign of a slower app. The slowest tests of the gate run
were `@layout` geometry and axe tests, several on Library screens that this train does not touch.

## My runs

| Check | Result |
|---|---|
| `format:check`, `typecheck`, `lint` | pass |
| All unit tests (`--maxWorkers=2`) | 447 files passed, 1 skipped; 6,000 passed, 2 expected fail, 3 skipped |
| `build`, `check:dist`, `check:bundle`, `check:deps` | pass; library entry 195.9 of 200 KB, editor 234.9 of 250 KB, precache 10.16 of 12 MB |
| `focus-clear`, `pen-stop`, `pen-stop-lower`, `pull-add-page` | 260 passed, 4 skipped, 0 failed |
| Shard 26 of 28 | 73 passed, 1 skipped |
| Probes (temporary spec, removed from `e2e/`) | 16 and 12 ran to the end; they record positions rather than assert |

Heavy turns went through `heavy.sh`, each under 15 minutes. Free disk 16 GB. A first try at the spring-back probe did
not reach the end of the note and was redone. One stray queue ticket of my own (a wrong `heavy.sh` flag) I stopped.

## Stays unproven

- A real iPad and Pencil, a hardware keyboard with the Pencil, VoiceOver.
- Finding 1 on `7407f32f` in a browser, and what the stored stroke looks like after that jump.
- Finding 4.
- The "What changed" line about a page button pressed by a finger (from `KNOWN_ISSUES.md`, found there by reading).
- The iPad list was checked against labels and code, not walked through; step 2 depends on a PDF large enough to keep
  loading while one writes.

## Logs

`.shots/train17-check/` (ignored by git): run scripts, gate and spec logs, `shard-26.log` and `.json`, probe spec
`zz-train17.spec.ts`, `probe.log`, `probe2.log`. Keep until checked.
