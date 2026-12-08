# B9b-review — Independent review of task B9b

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-hydrogen (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is the date in your brief. Review as the
student who keeps "#exam + starred + edited this week" one tap away in the sidebar, opens it on an iPad and a laptop
that sync through Drive, renames it on one device while editing its tags on the other, and travels across time zones,
and as the engineer who will maintain it. B9b owns Smart Views (`LIB-5`, P1 half): saved filters in the synced `lib`
document, a live evaluator over B9's library snapshot, the sidebar section, the result view and the route
`#/view/<id>`.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b9b-smart-views` (branch
  `Kav-1n/b9b-smart-views`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters, under `nice -n 10`.

## Hard rules

- **Read-only** except one file: `docs/notes/B9b-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B9b review`.
- Probe scripts go in `/tmp/nen-b9br/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary test files inside the worktree (name them `src/app/library/smartViews/__probe__*.test.ts(x)`),
  run them with `npx vitest run <file>`, and delete them immediately. Before you commit, `git status --short` must
  show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B9b.md` (the contract, including "Coordinator rulings (2026-12-07)" `R1`..`R8`) and
   the author's note `docs/notes/B9b.md`.
3. The sections the spec names: PRD §5.1 (`LIB-3`, `LIB-5`), §7.2, §7.3; ADR-0002 §4 and ADR-0003 §§1, 2, 4, 8 as
   amended 2026-12-07; ARCHITECTURE §§2, 6, 9 (`D3`, `D4`); `B9.md` (seams, projection, Out of scope), `B2.md` (`lib`
   accessors, migrations, owner blocks), `B11v.md` V6 and R7 here (backup import copies Smart Views);
   `01-library.md` §3, `components.md` §6, `ia.md` §1.1 and §8. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/B9b.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical), and record it. If it is
   missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `R1`..`R8`, every marked
   `// region B9b` block (`src/model/library.ts`, `src/model/index.ts`, `src/model/accessors.test.ts`,
   `src/app/library/Sidebar.tsx`, `src/app/library/index.tsx`, `src/ui/strings/en.ts`), the R1 router lines, and every
   listed test in `B9b.md`: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:** any write to a notebook, folder or tag from a Smart View action (`LIB-5`: delete
   removes the view only); a read that writes (`doc.getMap('smartViews')` or a default producing a Yjs update, or any
   write while `isReadOnly('lib')`, `D4`); unknown keys on a view entry lost on `update` or `move` (`D3`); a
   whole-record overwrite that loses a concurrent edit (rename on one device, tags or dates on the other); any
   `docStore.open` of an `nb:` or `pg:` document during evaluation; wrong days across time zones and DST;
   `CURRENT_SCHEMA.lib` changed; edits outside the allowed paths and marked blocks.
4. **Focus for B9b.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Accessor and CRDT (deliverable 1, R4):**
     - two `Y.Doc`s exchanging `Y.encodeStateAsUpdateV2` updates: a rename on A and a tag add/remove plus date change
       on B both survive; concurrent tag adds on both survive; an unknown key written by a "newer" peer survives
       `update` and `move`;
     - `list()` order follows `compareOrderAndId`; `move` rejects an invalid order key;
     - every bad field (blank name, bad order key, non-boolean `starred`, unknown `tagMode`, `dateFrom: '2026-13-40'`,
       a non-string date) reads as its default, and reading creates no update (observe the doc's `update` event);
     - `LibraryChange.smartViews` reports added, updated (including nested `tags` changes) and deleted ids, and is a
       required field;
     - the accessor shape B11v will copy (R7) is documented in the note.
   - **Evaluator (deliverable 2, R4, R5):**
     - tag `any`/`all`, starred `true`/`false`/`null`, each date preset, and their AND; trashed and purge-valid
       notebooks never match; a filter with no active predicate matches every active notebook; a deleted tag id is
       evaluated as stored;
     - run your own time-zone matrix (`UTC`, `America/Los_Angeles` on both DST change days, `Asia/Tokyo`,
       `Pacific/Auckland`) with timestamps a minute either side of local midnight; `last7d` is 7 local calendar days
       including today; custom bounds are inclusive, and a `null` bound is open;
     - `nowMs` comes from `services.clock.now()`; the view re-evaluates on `visibilitychange` to visible and at the
       next local midnight with exactly one timer, cleared on unmount (fake timers; count `setTimeout` handles).
   - **Route and missing view (R1, R2):**
     - `#/view/<id>` parse and format round trip with percent-encoding; an empty or malformed id normalises to `#/`;
       `screenKindForRoute` gives `'library'`; Back from a view goes to `#/`; Editor Back returns to the view; reload
       and deep link work;
     - an unknown id shows the R2 empty state (strings, **All notebooks** action) and never redirects by itself; the
       view arriving later by sync replaces the empty state live; deleting the open view on this device navigates to
       `#/` with `replace: true`; there is no `activeSmartViewId` state.
   - **UI (deliverables 3 and 4):**
     - sidebar rows navigate, show `aria-current="page"` when active and a live count; the row menu (button,
       long-press, right-click) offers Edit filter, Rename, Delete;
     - the sheet's Save is disabled with an empty name, no active predicate or an inverted custom range; only valid
       `YYYY-MM-DD` strings are stored; a deleted tag shows as a removable chip (`library.smartViewDeletedTag`);
     - the delete dialog is an `alertdialog` with initial focus on Cancel and says notebooks are not deleted;
     - the result view reuses B9's grid/list, sort, search narrowing and batch bar; the empty result state offers
       Edit filter;
     - every write goes through B9's `commit(label, write)`: library Undo and Redo restore a created, edited, moved and
       deleted view, with the new `en.ts` undo labels;
     - read-only `lib` disables create, edit, rename and delete.
   - **Accessibility and layout:** axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt`; all
     targets `>= 44×44 pt`; VoiceOver names from the string catalog; zero horizontal overflow at 320 pt (the `@layout`
     test, R8); every new `en.ts` key in the `// region B9b` block carries a `// src:` comment; no package added to
     `package.json`.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B9b-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The CI result you took, with the head it ran on.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (VoiceOver and Scribble on a real iPad always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
