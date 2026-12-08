# B14p-fix — coordinator rulings on the B14p review (2026-12-08)

Review: `docs/notes/B14p-review.md` (`94bebc7` on `Kav-1n/b14p-review`), by claude-opus-5-5, of the code at
`c78536f`. Verdict PASS: 0 blockers, 0 majors, 7 minors (issues 1 to 7) and 5 nits (8 to 12). The coordinator
accepts issues 1 to 6 and 8 to 12 with the rulings below; issue 7 goes to `docs/KNOWN_ISSUES.md` (coordinator).
This is the only round: after the confirmation, findings below major go to `docs/KNOWN_ISSUES.md`.

The fixer is gemini-4-neon, the B14p builder, in its worktree on `Kav-1n/b14p-laser` (port 5904); claude-opus-5-5,
the reviewer, confirms. Paths: B14p's allowed paths (`docs/task-specs/B14p.md`) plus these named exceptions:

- `src/ui/toolbar/EditorChrome.tsx` for ruling 1 only, and one new case in `src/ui/toolbar/toolbar.test.tsx`;
- `src/ui/icons/Icon.tsx` and `src/ui/icons/editorIcons.ts` for the merge conflict only (see "Merge first");
- `src/ui/strings/editor.ts` for B14p's five keys only.

## Merge first

1. Ticket 125 is already cancelled. Queue no full CI: a merge train is B14p's merge CI.
2. Merge, in this order: `Kav-1n/b14p-review` (the review note), then `9a66952`, the head of merge train 3
   (integration `a080f17`, P1, B3-fix3 and B3-fix4, the lasso work, T1's E2E hardening and the 15 s expect
   timeout). Merge that commit, not the `Kav1n/train-3` branch. Two files conflict:
   - `playwright.config.ts`: take `9a66952`'s side whole (the 60-minute `globalTimeout` and
     `expect: { timeout: 15_000 }`). Your own `globalTimeout` commit `28a6a38` is superseded.
   - `src/ui/icons/Icon.tsx`: take `9a66952`'s side. P1 moved editor-only icons to `src/ui/icons/editorIcons.ts`
     (`EDITOR_ICON_MAP`, registered when the editor chunk loads), so import `Presentation` there and add
     `presentation: Presentation` to that map, next to `laser`. The core map in `Icon.tsx` gains nothing.
3. P1 split the strings: editor-only keys live in `src/ui/strings/editor.ts`, and
   `scripts/catalogue-guards.test.ts` checks it. Move the five keys of `// region B14p` (`editor.laserPointer`,
   `editor.present`, `editor.exitPresentation`, `editor.presentationOn`, `editor.presentationOff`) from `en.ts` into
   a `// region B14p` block in `editor.ts`, each with its `// src:` line. The guards and
   `src/ui/strings/strings.test.ts` pass.

## Rulings

1. **Issue 1, focus after the puck exit.** Granted as the named `EditorChrome.tsx` exception. Add one
   `useLayoutEffect` on `focusMode`, placed above the `if (focusMode)` early return: when `focusMode` turns from
   true to false and `document.activeElement` is `document.body` or null, focus the toolbar's Focus toggle
   (`[data-item-id="focus"]` inside the chrome), or the More button when Focus sits in the overflow. If focus is
   anywhere else, leave it. Nothing else in the file changes. Tests:
   - `toolbar.test.tsx`: the toggle gets focus with Focus in the row and More gets it with Focus in the overflow;
     focus held by another element stays put;
   - `present.test.tsx`: `document.activeElement` after the puck exit;
   - the E2E exit test: the focused element after the puck exit, in Chromium and WebKit.
2. **Issue 2, the `K` fixme.** Assert the tool through `__nen.editor.snapshot('tool').activeId`: `'laser'` after
   the first `k`, the previous tool after the second.
3. **Issue 3, the ⌘. and 4-finger fixmes.**
   - ⌘.: add a local `keymapMod(page)` in `e2e/b14p-present.spec.ts` that mirrors B12's (`Meta` when the browser
     looks like Apple to `detectKeymapPlatform`, `Control` otherwise; B12's is at
     `e2e/gestures-keyboard.spec.ts:115-122` on `Kav-1n/b12-gestures`), and press `${mod}+.`.
   - 4-finger: tap with `fingerTap` (`e2e/support/fingers.ts`) and four points; assert the puck is gone and the
     previous tool is back.
   - Keep `test.fixme` on K, ⌘., Escape and 4-finger until B12 merges. Whichever of B12 and B14p merges second
     lifts them and may switch to a shared helper.
4. **Issue 4, exit idempotence.** Add two cases to `present.test.tsx`, each asserting the live-region `seq` delta:
   mount and unmount without presenting leaves `seq` unchanged; an exit (through `setFocus(false)` and through the
   puck) and then an unmount announce exactly one "off". Mutant M9 (no `if (!presentStore.exit()) return;`) must
   fail them.
5. **Issue 5, the mounted-engine `tools.state` check.** Flush first
   (`getToolsRuntime(handle.services.actions)?.settings.flush()`), or advance `handle.services.clock` past
   `TOOLS_STATE_DEBOUNCE_MS` (150 ms), before reading `device.get('tools.state')`. The test must fail without the
   `recordActiveTool` guard.
6. **Issue 6, E2E gaps.**
   - Replace the `isVisible()` conditionals with asserts on `__nen.editor.snapshot('tool').activeId`.
   - Leave the editor in-app with `location.hash = '#/'` and assert the cleanup (no overlay or puck left, wake lock
     released where the test can see it).
   - Draw a trusted-pen stroke after the exit and after the laser toggle, checking `strokeIds()` and `probe()` at
     the first sample. Lift probes B and D from `.shots/B14p-review/probe.spec.ts` in the `b14p-review` worktree.
   - Read `strokeCount` after a frame.
7. **Issue 7, menu semantics.** No change in B14p. The coordinator files it in `docs/KNOWN_ISSUES.md` for U1 and Q2
   (`menuitemcheckbox` with `aria-checked`, and `aria-keyshortcuts`). List it under follow-ups in your note.
8. **Nit 8.** Remove both redundant engine subscriptions in `PresentOverlay.tsx`.
9. **Nit 9, the trail.** Stroke the core opaque and taper it by width only, stroke the translucent glow as one path,
   and interpolate `t` across coalesced samples. Recapture the five trail shots in `.shots/B14p/` and inspect them.
   Cap this at 45 minutes; past that, keep the current trail and say so in the note.
10. **Nit 10.** Draw the hover dot whenever `hoverPoint` is set; the trail fades behind it.
11. **Nit 11.** Record the measured bundle deltas in the note (library and editor), against the base below.
12. **Nit 12.** Add `expect(helpRow).toBeDefined()`.

## Done means

- Each ruling is met. Show in the note that the new checks for rulings 1, 4 and 5 fail without their fixes.
- While building, use `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`. Run
  `npm run build:e2e` after source changes, before a single-spec run.
- Green before worker_done:
  - typecheck and ESLint;
  - Vitest at `--maxWorkers=2` of `src/app/editor/present`, `src/app/editor/tools`, `src/ui/toolbar`,
    `src/engine/tools`, `src/ui/icons`, `src/ui/strings` and `scripts/catalogue-guards.test.ts`;
  - `npm run build`, `check:bundle` and `check:dist`. Library initial JS stays within +1.0 KB gz of the `9a66952`
    build: take that figure from stage 6 of the train-3 CI log
    (`~/.local/state/NotEnoughNotes/ci-logs/train3-20261208-125111.log`), or build your merge commit before the
    fix commits;
  - single-spec Playwright at `--workers=2`: `b14p-present` on `chromium-landscape` and `webkit-portrait`, and
    `b3-toolbar` on `chromium-landscape`.
- No CI ticket: a merge train runs the full CI.
- Add a "Fix round" section to `docs/notes/B14p.md`: the rulings with commits, the commands with results, the
  failure evidence and the bundle numbers. Commit with clear messages, do not push, then send worker_done with the
  head.
