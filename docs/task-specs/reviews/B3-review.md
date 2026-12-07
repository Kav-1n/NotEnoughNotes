# B3-review — Independent review of task B3

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-opus-5-5 (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
writes a whole lecture with one pen, a highlighter and the eraser without looking at the toolbar, and as the
engineer who will maintain it. B3 owns every writing tool after the ballpoint (fountain, fineliner, highlighter,
erasers, draw-and-hold and the shape tool), colours, tool options, presets, the toolbar binding (docks, reorder,
mirroring, Previous tool), the radial palette, hover preview, Focus Mode and their persistence (ADR-0006 §10).

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b3-tools`
  (branch `Kav1n/b3-tools`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. B3's E2E port is **5881** (`$env:E2E_PORT = 5881`); B3s uses
  5882 in parallel, so never take that one.

## Hard rules
- **Read-only** except one file: `docs/notes/B3-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B3 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b3r\`). **Exception for probes:** to run your own tests
  against the real modules, you may create temporary test files inside the worktree (name them
  `src/engine/tools/__probe__*.test.ts` or `src/app/editor/tools/__probe__*.test.ts`), run them with
  `npx vitest run <file>`, and delete them immediately. Before you commit, `git status --short` must show nothing
  but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B3.md` (the contract, including "Coordinator rulings (2026-12-07)") and the
   author's note `docs/notes/B3.md`. The rulings note `docs/notes/rulings-B3-B3s.md` explains each ruling.
3. The sections the spec names: `B1b.md` as amended 2026-12-07 (Seams, `installs.ts` blocks, `ToolsEnv`,
   `ToolContext.emitGesture`, `INPUT_CONFIG`, SlotMap); `B2.md` §2 (prefs per-entry writes, `GestureSettings`);
   `U1.md` §6 and amendments 5–8; `B12.md` (joint J rulings only); PRD §5.3, §5.5, §5.13; ADR-0002 §5–§9;
   ADR-0003 §2, §3, §7, §9; ADR-0006 §3–§5, §10, §11; ADR-0007 §3–§5, §9; ARCHITECTURE §6.4–§6.6, §9;
   `docs/design/screens/02-editor.md` §2–§3, `03-tool-options.md` §1–§4, `11-settings.md` §2.2–§2.4,
   `toolbar-rows.json`, `components.md` 1.1–1.6 and D2.6, `ia.md` §8. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable (1–18), every acceptance checkbox, every marked block
   (`installs.ts`, `SlotMap`, `EngineStrings`, `en.ts`, `keys.ts`, `ToolSettingsApi`, `EngineTopic` /
   `EngineSnapshots`, engine `DeviceSettings`) and every listed test in `B3.md`: done, partly done or missing,
   with file:line evidence. Confirm that no file outside the spec's Allowed paths changed (the named ballpoint
   exceptions aside) and that `en.ts` changed only inside B3's block, each key with a `// src:` comment.
3. **Defects, highest value first:** lost or duplicated ink (wet ≠ committed, `E1`); a gesture that leaves more
   or fewer history entries than the spec says; synced prefs written in a way that drops another device's
   entries; a tool that keeps drawing after blur, hide or lost capture (`E2`) or after a palm cancel (`E3`);
   writes in read-only (`D4`); toolbar clipping or targets under 44×44; test quality (fakes hiding real
   behaviour, tests that cannot fail, missing negative cases).
4. **Focus for B3.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Per-entry prefs writes, no whole-map write (S2):** `git grep -nE "set\('(presets|palette)'"` over
     `src/engine/tools` and `src/app/editor/tools` finds nothing. With a spy accessor, save, rename, reorder and
     delete a preset and add and delete a custom colour: only `setPreset` / `deletePreset` / `setPaletteColor` /
     `deletePaletteColor` are called, and a reorder writes only the moved entry's `order`. Two-doc probe: device
     A adds a preset while device B reorders; after merging both updates, both entries survive. The author's
     test asserting no whole-map write exists and fails if you add one.
   - **Only `snap.enabled` among gesture keys (S2/J2):** `git grep -n "setGesture("` lists only
     `'snap.enabled'` (the Shapes popover switch); no snap delay slider exists in B3's UI; `ToolSettingsApi` has
     no snap members; `parsePalette` and `readSnapPrefs` do not exist; no B3 code clamps or writes a gesture
     default.
   - **Config and live prefs (B3-3/J1):** `snapDriftPt`, `snapMorphMs`, `angleLockToleranceDeg` and
     `longPressMs` are read from `INPUT_CONFIG`, never repeated as literals (grep for `450`, `120`, `4`, `5` in
     the tools); `config.ts` is untouched by the diff. Probe: set `snap.delayMs` to 300, then 1000, without
     reload, and confirm the snap fires at exactly that hold time; set `snap.enabled` false and confirm no snap.
   - **Draw-and-hold history and events:** a snap leaves two `history.run` entries both written at `pointerup`
     (undo 1 restores raw, undo 2 removes, same `strokeId`), never offers the stroke to `strokeEnd`, and calls
     `ctx.emitGesture({ kind: 'holdShape', at })` exactly once; an unrecognised hold emits nothing.
   - **One history entry per gesture:** an eraser drag over many strokes (stroke and precise modes) is one undo
     step through `history.group`, and a palm cancel mid-drag leaves zero entries; the shape tool is one run (raw
     ink when nothing is recognised); `page.clear` is one run and asks U1 Dialog only above 20 items.
   - **Chord table (J12):** dump every action B3 registers with its group, title key, shortcut, `inEditable` and
     enabled rule, and diff it against item 13's table. `P` → `tool.select:pen`; `tool.select:ballpoint` (B1b)
     declares no shortcut; no action declares Escape or Space; composing the registry with B1b's actions yields no
     duplicate chord.
   - **`ctx.point` for positional ids (J10):** `palette.radial` reads `ctx.point` and opens at the viewport
     centre without one; no B3 action reads a point from `args`.
   - **Ballpoint move (B3-15):** `src/engine/builtin/ballpoint.ts` and its test are gone, the moved tests are
     unchanged in substance, and exactly one ballpoint registration line exists, in B3's `installs.ts` block.
   - **S1 names:** `installTools(env: ToolsEnv): ToolsInstall | null`, the `toolSettings` topic,
     `toolsState`/`setToolsState`, the B3 `EngineStrings` block, `editor.overlay` and `editor.toolOptionsPanel`
     with the fixed props are used as named; any different shipped name is recorded as a mapping in the note.
   - **No U1 fork (B3-17):** `git diff <base>...HEAD --stat -- src/ui` shows only B3's `en.ts` block. The chrome
     binding passes EditorChrome's shipped props (`items`, `dock`, `onDockDragEnd`, `puckCorner` omitted for
     `'auto'`, `onPuckDragEnd`, `longPressMs` = `focusLongPressMs` = `INPUT_CONFIG.longPressMs`, `onActivate`,
     `onItemMenu`, `onExitFocus`, `onOpenFocusMenu`, `moreExtraItems` with Radial palette, Toolbar dock, hidden
     tools and the kept Help row); no FocusPuck `corner`/`badge`/`onDragEnd`, ToolbarCapsule `orientation` or
     ContextMenu `header` is invented; `puckAccessory` is unset; `toolbar.dockOptions` opens the dock popover
     (single-pointer alternative, WCAG 2.5.7).
   - **Layout persistence (B3-4/B3-5):** `prefs.toolbar` is written whole (LWW) on dock change and reorder;
     `tools.state` and `toolbar.puckCorner` live only in B3's `keys.ts` block; reorder never changes slot counts
     or widths at any row of `toolbar-rows.json`; hidden tools appear in More's Tools group.
   - **No cross-imports:** `git grep -nE "engine/selection|app/editor/selection|app/keyboard"` over B3's paths
     finds nothing; the lasso dot reads `filtersActive` from the `selection` topic snapshot only.
   - **Settings exports (B3-14/B3-19):** `ToolbarPresetsSection` (with the Radial palette row group and puck
     corner), `HoverPreviewRows` and `WritingHandRows` exist with component tests; there is no `DrawAndHoldRows`
     and no `settings.drawHold*` key.
   - **Ports:** every B3 E2E run uses 5881; `playwright.config.ts` is unchanged or changed only as the spec
     allows.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B3-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad Pencil feel, hover on a real Pencil, squeeze
  and haptics always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
