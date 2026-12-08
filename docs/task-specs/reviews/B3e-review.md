# B3e-review — Independent review of task B3e

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-opus-5-5 (high)**, a different model family on purpose. Today is the date in your brief. Review as the
visual thinker who lassos a hand-drawn arrow-and-box diagram once, saves it to Elements, and stamps it onto pages of
three other notebooks all term, on an iPad and a laptop that sync through Drive, with a finger and an Apple Pencil,
and as the engineer who will maintain it. B3e owns Elements (stickers, `INK-10`, P2): the library-wide `lib.elements`
collection, pure extraction and stamp helpers, the Elements popover or sheet, the selection-bar and context-menu
hooks, and the three actions `elements.open`, `selection.saveAsElement` and `elements.stamp`.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b3e-elements` (branch
  `Kav-1n/b3e-elements`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5901`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. Vitest at
  most `--maxWorkers=2`, Playwright at most `--workers=2`. WebKit only where Safari behaviour matters, under
  `nice -n 10`. No full CI from you.

## Hard rules

- **Read-only** except one file: `docs/notes/B3e-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B3e review`.
- Probe scripts go in `/tmp/nen-b3er/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary test files inside the worktree, named `__probe__*.test.ts(x)` and placed next to the code under
  test (`src/engine/elements/`, `src/app/editor/elements/`, `src/model/`), run them with `npx vitest run <file>`, and
  delete them immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B3e.md` (the contract, including "Coordinator rulings (2026-12-08)" `E1`..`E8`; the
   rulings override the text above them) and the author's note `docs/notes/B3e.md`.
3. The sections the spec names: PRD §5.3 (`INK-10`) and §5.4 (`SEL-1`..`SEL-5`); ADR-0003 §1 (the `lib` row), §2 (the
   `elements` bullet, as amended 2026-12-08: where the spec and the ADR differ, the ADR wins, `E5`), §7 and §11
   (`D3`, `D4`, `D9`); ADR-0006 §5 (action ids, amended for `E4`); ARCHITECTURE §2, §6.2, §6.5, §6.6, §7.3 and §9
   (`D3`, `D4`, `E2`, `E3`, `E4`); `B3x.md` items 17 and 18; `B3s.md` item 8 and `ruling-C1-clipboard.md` (relative
   origin); `B9b.md` (the `smartViews` pattern this task mirrors); `B11v.md` and its `importNenBackup` seam; `B2.md`
   (`lib` accessors, `observeDocHlcFields`); `03-tool-options.md` §1, `04-selection-objects.md`, `components.md`
   (`Popover`, `Sheet`, `ContextMenu`, `EmptyState`, action toast). Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/B3e.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical), and record it. If it is
   missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `E1`..`E8`, every marked
   `// region B3e` block (`src/model/library.ts`, `src/model/yHelpers.ts`, `src/model/index.ts`,
   `src/model/accessors.test.ts`, `src/app/editor/installs.ts`, `src/app/editor/toolbarItems.ts`,
   `src/ui/strings/en.ts`, and the minimal hooks in `SelectionActionBar.tsx` and B3s's `menu.context`), and every
   listed test in `B3e.md`: done, partly done or missing, with file:line evidence. Confirm nothing was edited outside
   the allowed paths and marked blocks, `toolbar-rows.json` and `scripts/eslint-plugin-nen/index.js` included.
3. **Defects, highest value first:**
   - any way a stored element, a page or another notebook can be lost, overwritten or deleted by an Elements action
     (`E2`: caps gate local creation only; synced data over a cap stays readable and nothing is ever deleted);
   - `lib.elements` stored differently from ADR-0003 §2 (field names, types, `strokes` as `Y.Array<Uint8Array>`,
     origin `(0, 0)`, audio links cleared, `bounds` positive and finite), or `CURRENT_SCHEMA.lib` changed;
   - a read that writes (`library.elements.get` or `list` producing a Yjs update) or any write while `isReadOnly('lib')`
     or a read-only page (`D4`);
   - a stamp that is not one history group, reuses a stroke id, or leaves partial strokes after Undo;
   - unknown element-map keys lost on `update` or `move`, or an unknown tool code or corrupt record that throws
     instead of being skipped (`D3`);
   - a whole-record overwrite that loses a concurrent edit (rename on one device, reorder on the other);
   - Active colour recolouring highlighter strokes, or persisting beyond the session;
   - the popover opening by itself, or a toast with no way to rename.
4. **Focus for B3e.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Schema (`E5`, ADR-0003 §2):**
     - create an element and dump the raw `lib` Yjs map: keys `name`, `order`, `createdAt`, `bounds`, `strokes`
       exactly; `name` trimmed, 1..80 UTF-16 code units (`'😀'.repeat(80)` stays whole or is clamped without splitting
       a surrogate pair; empty and whitespace names fall back to the default);
     - `bounds.w` and `bounds.h` positive and finite after a lasso of one dot and of one horizontal line (the
       `Math.max(1, …)` rule); no `NaN` or `Infinity` ever stored;
     - every stored stroke decodes with `decodeStroke`, sits at origin `(0, 0)` (minimum x and y of all points
       `≈ 0` within codec quantisation) and has no audio link;
     - `CURRENT_SCHEMA.lib` still `1`; a `lib` doc written by `smartViews`-only code loads with `elements` absent and
       `elements.list()` returns `[]` without writing.
   - **Caps (`E2`):**
     - 501 strokes, a selection over 256 KiB, the 201st element and the map over `4_194_304` bytes each refuse local
       creation with no mutation (`Y.encodeStateVector` before and after), per-element caps showing
       `elements.tooLargeNotice` and the 200-element and 4 MiB caps showing `elements.limitReachedNotice`
       (reworded "Elements is full. Delete an element to save a new one.");
     - **data safety:** apply a remote update that puts 600 strokes, 300 elements or a 6 MiB map into `lib`. Every
       element stays listable, stampable and deletable; `list()` throws on nothing; nothing is deleted or trimmed on
       load, compaction or sync; the thumbnail grid still renders (virtualised or capped without dropping records);
     - the boundary itself: exactly 500 strokes, exactly 256 KiB, exactly 200 elements succeed.
   - **Stamp (`INK-10`, deliverable 5):**
     - strokes land with new ids and strictly increasing `createdAt` HLCs, inside one
       `history.run('elements.stamp', …)`; one Undo removes every stamped stroke and the `page.ensureMeta` write, one
       Redo restores them, the element is untouched;
     - stamping twice at the same spot offsets by `+16 pt`; stamping near an edge clamps inside the page, and an
       element larger than the page clamps to `[0, pageSize]`;
     - stamp onto a page of another notebook, then delete the element: the stamped strokes remain and are editable
       (`INK-10` second Playwright line); stamp after a reload (`lib.elements` persists across IndexedDB boot);
     - the stamped group becomes the selection (`selection.set`) and arrow-nudge, resize and rotate work through B3s.
   - **Read-only and unknown data (`D4`, `D3`, deliverable 8):**
     - with the page or `lib` read-only, `selection.saveAsElement` and `elements.stamp` report `canRun() === false`,
       and forcing the handler anyway changes no doc (compare state vectors of `lib` and the page);
     - an element map with an extra unknown key and a stroke record with an unknown tool code: `update` and `move`
       keep the key byte for byte, thumbnail rendering and stamping skip the record without throwing, the other
       strokes still stamp.
   - **Save flow (`E3`):**
     - Add to Elements saves at once with `Element {index}` and shows `elements.savedAnnounce` as a toast with a
       Rename action; the popover does **not** open by itself; Rename opens the popover with that card's rename field
       focused; with `skippedNonInk` one toast carries both messages;
     - a lasso holding ink, a shape, Study Tape, a text box and an image saves only ink and shapes
       (`canRender(tool) && tool !== TOOL.tape`), and a lasso with no ink leaves `selection.saveAsElement` disabled;
     - the Original / Active colour toggle is session-only: nothing written to `prefs`, device keys or `localStorage`;
       reopening the app resets it to Original. Active colour recolours tools `1..3` and `5` and leaves highlighter
       strokes (tool `4`) alone, and keeps widths, pressure and `shape` geometry.
   - **Actions (`E4`, ADR-0006 §5):** the three ids exist exactly as named; `elements.stamp` takes an `elementId`
     argument and is absent from the Radial palette; `elements.open` may appear in Radial slots; the ADR-0006 §5 table
     and the code agree; shortcuts none; the toolbar More → Tools row and the `menu.context` row (after `image.insert`)
     use icon `sticker`.
   - **Picker UI (deliverable 4):** keyboard path (Tab, Enter and Space stamp, Escape closes and returns focus to the
     opener); Move earlier and Move later call `elements.move` with `orderBetween` keys and tie-break by id; Delete has
     a destructive style; the popover mirrors with the `hand` setting; Popover at `≥ 507 pt`, Sheet below.
   - **Sync and backup (`E6`, deliverable 7):** two `lib` peers create, rename, reorder and delete concurrently and
     converge to identical `list()` under update permutations; no 30-day Trash for elements; the B11v seam: if
     `importNenBackup` merges `lib` as a Yjs update there is no extra code and a `.nenbackup` round-trip test exists
     (export, wipe or fresh profile, import, `elements.list()` equal, strokes byte-identical). The old minting rule
     (item 7) must be **absent**. Check the seam file is touched only if B11v merged first.
   - **Property tests (`E7`):** the property tests run `numRuns ≥ 100` in CI with explicit timeouts, read the run count
     from one place, and the note records one local run at `1,000`. Run one property file at 1,000 yourself
     (`NEN_FC_RUNS` or the file's own knob, under `nice -n 10`, one file only) and record time and result.
   - **Size timing (`E2`):** the note records `lib` encode and decode time with a 4 MiB fixture; re-run the fixture
     once and compare (record the server's load average in the table); a decode of more than a second on this server is
     worth a minor issue, not a blocker.
   - **Accessibility and layout:**
     - axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt` for the popover, the sheet, the empty
       state, the card menu and the rename field;
     - all interactive targets `≥ 44×44 pt` (cards, ellipsis button, Close, Save selection, toggle);
     - VoiceOver names from the string catalog (`strings.test.ts` green, every `// region B3e` key preceded by
       `// src:`), cards named with the element name, toast announced politely;
     - zero horizontal overflow at 320 pt; no text clipped with a long 80-unit name;
     - Reduced Motion respected; focus returns to the opener on close.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B3e-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad Pencil lasso, drag from picker and stamping feel on
  hardware always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
</Parameter>
<parameter name="Overwrite">false

## Coordinator rulings for this review (2026-12-08)

- Spec rulings E9–E11 answer RT4a's questions: the toast's Rename action is `elements.renameAction` ("Rename",
  accessible name equals visible text); item 10's table includes `elements.tooLargeNotice`, `elements.renameAction`
  and the reworded `elements.limitReachedNotice`; there is no "`E4` (`NoOp` services)" test; property tests follow E7
  (at least 100 runs in CI with explicit timeouts, 1,000 once locally per the note).
- Where the spec's numbered items and rulings E1–E11 differ, the rulings win (item 3's auto-open popover and item 7's
  minting rule are gone).
