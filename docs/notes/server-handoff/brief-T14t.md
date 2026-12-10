Task T14t: test hygiene for train 14 (TASKS T13a, T14b, T14e, T14f, T14n and T14q).
Today is 2026-12-10. You are a Sonnet builder; a Carbon worker reviews. Read AGENTS.md first. This is non-UI work:
tests, test helpers, two audio files and two old notes. No product UI changes.

Where: worktree /home/kav1nraavii/orca/workspaces/NotEnoughNotes/t14-tests, branch Kav-1n/t14-tests, base 1590bcc3
(train 14: train 13 plus C6). node_modules, public/models and public/ort are hard-linked from train 14; leave them.
Ports: 5950 for the queue, 5956 for direct runs (E2E_PORT). Due 13:30 UTC. If you will miss it, send an escalation by
13:10 with what is committed. Line numbers below are at 1590bcc3 (checked); check every name in the code.

Do, in this order:
1. T13a (docs/notes/T12a-review.md, written at 265ff9e; re-find the lines at 1590bcc3):
   - m2 (:40-47, the mutation table :96-110, the proposed test :109-113): add the unit test that fails on mutations
     2, 5 and 6 (identity without Math.round in src/features/audio/chunks.ts; no claim after a seal in
     src/features/audio/recovery.ts; segmentPosition always 0 for an appended segment). Show each mutant failing in a
     /tmp copy and record it.
   - n1 (:49-52): remove the redundant claimedPositions.add inside the findIndex callback (recovery.ts) only if the
     audio tests and your m2 test stay green and still catch mutation 5; else keep it and say why.
   - n2 (:54-57): capture segmentPosition before the two awaits, or explain in a comment why it is safe where it is.
2. T14e: e2e/hf8-contact-hint.spec.ts:317 scrolls the slider to 'start'; use 'center' (docs/notes/HF8-review.md,
   nit 2).
3. T14f: e2e/b6-images.spec.ts:230 [IMG-1]: its strict locator `.text-layer [contenteditable="true"]` can meet a
   second, empty contenteditable. Scope it to the box the test edits.
4. T14n: e2e/b3e-elements.spec.ts:748-750 (RC3-1) waits for the toasts to clear before its hit tests. Check whether
   Q2c keeps sheet menus clear of toasts now; if so remove the wait and prove it with repeats at 320 pt, else keep it
   and write why in a comment.
5. T14b: e2e/gestures-touch.spec.ts:798-810 settledTopPt() waits a fixed time; wait on the rollback itself (poll a
   stable position or a state the app exposes), not a timer (docs/notes/HF4e-review.md, HF4f finding 8). Fix the HF4f
   log line refs in docs/notes/HF4e.md that are off by 2 to 4 (finding 9), and in docs/notes/HF4c.md:302 the
   NEN_PROP_SEED cite (no code reads it) and the stale ADR line cites (docs/notes/HF4c-review.md, finding 21).
6. T14q, load flakes. Each failed under load and passed alone: e2e/c8-tool-lock.spec.ts:370 [TXT-1] R11,
   e2e/hf4d-pen-window.spec.ts:97 [GEST-1] (and its poll at :228), e2e/s1-security.spec.ts:1022 [SEC-7],
   e2e/hf2-ink-sharpness.spec.ts:497 [HF2], e2e/hf3-hold-snap.spec.ts:516 [HF3-2] on webkit-landscape (the tip
   pulse's 280 ms removal timer ran about 330 ms late: 607 ms against a 600 ms bound; give the bound room under load
   while it still proves one pulse that goes away), e2e/d4d-contrast.spec.ts:541 on webkit-portrait,
   e2e/gestures-touch.spec.ts:545, e2e/b8-audio.spec.ts:597, and e2e/v1-visual-baselines.spec.ts:450
   [LIB-1][SYNC-1] on webkit-landscape ("Unexpected console.error: Failed to load resource" on the first test of a
   cold run; find which resource fails and why). The evidence is in docs/KNOWN_ISSUES.md, the "(CI)" entry for train
   13's final CI and "(B14, tests)", and in the TASKS T14q row. For each: find the timing assumption (a fixed wait, a
   tight bound, a race with a load) and replace it with a wait on the event, or a bound that holds under load,
   without weakening what the test proves. If a flake comes from a real product bug, stop and ask me before you
   change product code. If you cannot find a cause for one, leave it and say what you checked.

Rules: never weaken an assertion just to pass; filter a console error only by its exact resource and reason, with a
comment. Change a shared helper in e2e/support only if you re-run every spec that uses it (list them). No snapshot
changes. Repeat runs prove each E2E change: through the queue, one spec file per run, --workers=2, on the project
where it flaked, for example:
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5950 -r "$PWD" -c 'timeout 1200 npx playwright
test e2e/hf3-hold-snap.spec.ts --project=webkit-landscape --workers=2 --repeat-each=5 -g "HF3-2"'
Batch several -g titles of one spec file into one queued run where you can; the queue is shared with another
project, so keep each run short. Single runs without repeats may go directly under nice -n 10 with E2E_PORT=5956.
Build once with npm run build:e2e (rebuild only after a source change).

Checks: /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3 while building; at the
end npm run typecheck, lint and format:check, npx vitest run --maxWorkers=2 src/features/audio, and every spec file
you changed once on chromium-landscape and webkit-landscape (webkit-portrait too for d4d-contrast, webkit-slim for
the 320 pt test of T14n). No full queued gate: train 14's full CI covers the rest.

Write docs/notes/T14t.md: outcome per item; files; for each flake the cause you found (or what you checked), the fix
and its repeat results; the mutant evidence for m2; open issues. Edit only: the spec files named above and the
e2e/support helpers they need, src/features/audio/{chunks,recovery}.ts and their tests, docs/notes/HF4e.md,
docs/notes/HF4c.md and docs/notes/T14t.md. Not yours: docs/KNOWN_ISSUES.md (I move its entries at the merge),
STATUS, TASKS, CHECKPOINTS, ADRs, any UI source. No new dependency. Commit on Kav-1n/t14-tests with clear messages
(test(e2e): ..., fix(audio): ..., docs(notes): ...); do not push or merge. Send worker_done with the head SHA and a
one-line result per item.

Delete the copies you made under /tmp when you finish; delete nothing else.

## Corrections sent after dispatch

**Correction 1 (11:19 UTC, `msg_00e916c1b1bd`):**

Correction to your brief, verification (lines 55-56). webkit-slim never runs the T14n test:
- RC3-1 (e2e/b3e-elements.spec.ts:730) has no @layout tag.
- webkit-slim runs only @layout tests (playwright.config.ts:190-193).
- RC3-1 sets its own 320, 375, 506, 507 and 1024 pt viewports.
Prove T14n with RC3-1 repeats on webkit-landscape and chromium-landscape, and skip webkit-slim for it (a webkit-slim run
finds no tests). The rest of the brief stands.
