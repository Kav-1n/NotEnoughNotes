# B12-review — Independent review of task B12

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student resting
a hand on the screen while writing fast in a lecture hall, and as the engineer who will maintain the input pipeline.
B12 owns the palm rejection classifier and rollback paths (`INK-4`), touch gestures and positional actions (`GES-1`,
`GES-2`), the hardware keyboard dispatcher (`GES-3`), scribble-to-erase (`INK-5`), the diagnostics HUD (`PERF-3`),
the finger-drawing tip (`GES-4`), the Settings Test Pad and gesture/Pencil sections (`SET-3`), and the Shortcuts
cheatsheet (`HLP-1`).

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b12-gestures` (`..\b12-gestures`,
  branch `Kav1n/b12-gestures`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5883`).

## Hard rules
- **Read-only** except one file: `docs/notes/B12-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B12 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b12r\`). **Exception for probes:** to run your own tests
  against the real modules, you may create temporary test files inside the worktree (name them
  `src/engine/palm/__probe__*.test.ts`, `src/engine/gestures/__probe__*.test.ts`, `src/ink/__probe__*.test.ts`, or
  `src/app/keyboard/__probe__*.test.ts`), run them with `npx vitest run <file>`, and delete them immediately. Before
  you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B12.md` (the contract, including "Coordinator rulings (2026-12-07)") and the
   author's note `docs/notes/B12.md`.
3. The sections the spec names: ARCHITECTURE §2, §4, §5, §6, §7.2–§7.4, §7.10, §8, §9 (`D9`, `E1`–`E5`),
   §11, §12, §13; PRD §5.5 (`INK-4`, `INK-5`), §5.6 (`GES-1`–`GES-4`), §5.15 (`SET-3`), §5.16 (`HLP-1`), §5.18
   (`PERF-3`); ADR-0002 §2 (import rules are binding), §4, §5, §6, §10; ADR-0005 §1–§4; ADR-0006 §1–§11 (as
   amended 2026-12-07); ADR-0007 §2–§7; `B1b.md` §1–§11 (`config.ts`, `SelectionEnv.setPointerInterceptor`,
   `EngineTopic` `'gesture'`, `installGestures`, `editor.overlay` slot, `device.edgeProtection`); `U1.md` §5
   (`ActionRegistry`, `ActionContext`, `ShortcutsSheet`, `showToast`); `B2w.md` (`DEFAULT_GESTURES`, `GESTURE_RANGES`,
   `GESTURE_ACTION_KEYS`, `keys.ts`); `B9.md` (`EditorInstallDeps`, `installB12Editor`); `docs/design/screens/`
   (`02-editor.md`, `10-onboarding.md`, `11-settings.md` §2.3–§2.4, `12-help-splash.md` §1), `components.md`,
   `ia.md` §8. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every marked block in `compose.ts`,
   `installs.ts`, `keys.ts`, `src/ink/index.ts`, and `en.ts`, and every listed test in `B12.md`: done, partly done or
   missing, with file:line evidence. Confirm that no file outside the spec's Allowed paths changed, and that `en.ts`
   changed only inside B12's block (17 keys, each with a `// src:` comment).
3. **Defects, highest value first:** leaked `scheduler.beginContact()` tokens on pointer cancellation or
   reclassification (`E2`); palm rollback leaving phantom wet ink, stale camera transform, or an active `PointerClaim`
   (`E3`, `E4`); grazing buffer losing distance on promotion; synced gesture prefs written outside `prefs.setGesture` /
   `prefs.reset` or failing fallback on unregistered action IDs; `Space` hold or bare keys firing inside focused
   controls; ADR-0002 §2 import rules (`src/ink/scribble.ts` must pass `tsconfig.ink.json`; zero imports between B3,
   B3s, and B12).
4. **Focus for B12.** Prove each claim with your own probe, not only by reading the author's tests:
   - **8 palm rules & `E2`/`E3`/`E4` invariants:** probe each of the 8 rules in ADR-0006 §2 on both sides of its
     threshold (`penCooldownMs`, edge guard band `edgeZonePt`, `radiusThresholdPt`, `radiusRatioThreshold` × running
     `medianFingerRadiusPt`, `aspectRatioThreshold` after `grazingMs`, `lowVelocityPtPerMs` + `lowVelocityWindowMs`
     with active `pen` inside `180 pt`, multi-contact cluster within `70 pt` for `≥ 40 ms` with active `pen`, and
     Rule 8 mid-drag reclassification). Verify that `scheduler.beginContact()` tokens are released once on every exit
     (`E2`) and that a palm arriving mid-drag restores camera, wet ink (`abortWetStroke`), and a `PointerClaim`
     selection claim (`claim.onPointerCancel(p, 'palm')`) to exact pre-gesture state (`E3`, `E4`).
   - **Grazing replay & pen arrival rollback:** prove that promoting a 1-finger touch after `grazingMs` replays all
     buffered samples so zero distance is lost (`onPanBy` / `onPointerDown`+`onPointerMove` total equals full
     movement), and that a `pen` contact arriving during a pan/zoom younger than `penArrivalMs` (`120 ms`) rolls camera
     back to `cameraAtStart` (`120 ms` ease, or instant under `prefers-reduced-motion: reduce`), while a gesture
     `≥ 120 ms` old keeps its camera.
   - **Synced range boundaries & palm config mirror:** through `prefs.setGesture` then `prefs.get` on
     `createTestServices()`, probe `399`/`400`/`1200`/`1201` on `hold.delayMs` and `299`/`300`/`1000`/`1001` on
     `snap.delayMs` (in-range persists; out-of-range clamps or falls back to `DEFAULT_GESTURES`). Verify that the 8
     `palm.*` entries in `src/engine/input/config.ts` equal B2w's `keys.ts` defaults, and that `holdDelayMs`,
     `snapDelayMs`, and `highlighterLockDeg` do **not** exist in `config.ts` (`angleLockToleranceDeg` is `5`).
   - **`resolveGestureAction`, `prefs.setGesture` discipline, and `readPencilPrefs`:** prove that
     `resolveGestureAction(settings, key, actions)` falls back to `DEFAULT_GESTURES[key]` when synced settings hold a
     stale or unregistered action ID from another device; that B12 never writes any gesture preference except through
     `prefs.setGesture` or `prefs.reset`; and that `readPencilPrefs(raw)` validates `pencil.doubleTap` and
     `pencil.squeeze` against `PENCIL_ACTIONS` without writing defaults on read.
   - **Multi-finger & 1-finger gestures:** probe 2-finger tap (`edit.undo`), 3-finger tap (`edit.redo`), 2/3-finger
     double tap, 2/3-finger hold repeat (`350 ms` delay, `8 Hz` tick, polite live-region announcements, and
     `undoRepeatHud` / `redoRepeatHud` badge), 1-finger long-press (`450 ms`, `≤ 6 pt` drift, `contextmenu` suppressed
     inside `.nen-canvas-viewport`), 1-finger tap routing (`text.insertAt` when Text tool is active, else
     `selection.selectAt`) with `ctx.point` and `source: 'gesture'`, and 1-finger double tap on empty canvas (`env.hit`
     null at both taps, not `draw` or Text tool) toggling `fitWidth` ↔ previous zoom.
   - **Keymap (`src/app/keyboard/keymap.ts`):** verify chord uniqueness across the composed `ActionRegistry` and dev
     `console.error` on duplicate chords; a disabled action match returning without `preventDefault()`; IME
     (`isComposing` / `keyCode === 229`) and editable targets; native `input`/`textarea` skipping `⌘Z`/`⇧⌘Z` so
     browser text undo works while canvas `[contenteditable="true"]` runs notebook `edit.undo`/`edit.redo`;
     composite-widget bare navigation keys (`Arrow*`, `Home`, `End`, `PageUp`, `PageDown`) skipped inside
     `toolbar`/`tablist`/`menu`/`listbox`/`radiogroup`/`tree`/`grid`; Escape precedence chain (`closeTopOverlay` →
     `selection.cancel` → `text.stopEditing` → `selection.clear` → `view.focusToggle`);
     `⌘W`/`⌘T`/`⌘Q`/`⌘H` never registered; and `view.panHold` (`Space`) never stealing `Space` from a focused
     button, link, form control, widget role, or editable, and releasing pan on `keyup` and `window.blur`.
   - **Scribble-to-erase (`src/ink/scribble.ts`):** run and extend the labelled corpus (`src/ink/scribble.test.ts`) to
     confirm zero false erases on handwriting (`w`/`m`, underlines, hatching, fast script, math, Japanese/Chinese,
     small loops) and one Undo step per erase (`StrokeRemoveOp` batch with `emitGesture({ kind: 'scribbleErase' })`),
     bypassing when `snap.holdCommitted` is true or `scribble.enabled` is false. Verify that `holdShape` and
     `scribbleErase` chips arrive through `emitGesture` (`EngineTopic` `'gesture'` / `subscribeGestureEvents`).
   - **Diagnostics HUD (`src/app/editor/hud/DiagnosticsHud.tsx`):** verify `pointer-events: none` on root and
     children, `?hud=1` forcing the HUD on without writing `diagnostics.hud` in `LocalKv`, `view.toggleDiagnosticsHud`
     (`⌥⇧⌘D`) and `settings.diagnosticsHud` flipping `diagnostics.hud`, and `window.__nen.hud` absent from
     production `dist/`.
   - **Test Pad isolation (`src/app/keyboard/testPad.ts`):** prove that `createTestPadSession` uses an in-memory B2
     notebook and a private `createActionRegistry()`, never touches IndexedDB (`DocStore` / `LocalKv`), and never fires
     app-level `services.actions`.
   - **Boundaries and cleanliness:** confirm zero imports from B3 (`src/engine/tools/**`), B3s
     (`src/engine/selection/**`), `src/features/**`, or `src/app/settings/**`; confirm B12 never calls
     `bridge.setEdgeDeferral`; confirm `npm run typecheck:ink` (`tsconfig.ink.json`) passes with `src/ink/scribble.ts`;
     and confirm nothing outside Allowed paths and marked blocks was edited.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B12-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad palm biomechanics, iPadOS Safari system-gesture
  deferral, and native Apple Pencil double-tap/squeeze bridge events always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
