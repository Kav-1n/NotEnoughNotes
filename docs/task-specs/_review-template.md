# Review template (the coordinator copies this to `docs/task-specs/reviews/<ID>-review.md` and fills the {placeholders})

# {ID}-review — Independent review of task {ID}

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **{AUTHOR}**; you are a different model family
on purpose. Today is 2026-12-06. Review as the student who will rely on this app in every lecture, and as the
engineer who will maintain it.

## Where you are
- You run in the author's worktree: `{WORKTREE}` (branch `{BRANCH}`). The author has finished and is idle.
- Base: `{BASE}`. The change under review is `git diff {BASE}...HEAD` plus `git log {BASE}..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root (Linux, bash).
- Other worktrees run Playwright at the same time. Use the `E2E_PORT` your brief gives you.
- Server CPU rules (owner; full text in `_build-common.md`): heavy runs (full CI, full or multi-spec Playwright
  suites, coverage, repeat loops) only through the wrapper of the shared server queue (at most 2 heavy runs at once):
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`.
  Reviews rely on focused runs: one spec file, `E2E_WORKERS=2`, `--project chromium-landscape` unless the check
  needs Safari behaviour; WebKit runs and loops under `nice -n 10`. The author's CI log is the full-suite evidence;
  run a full CI only if the log is missing or stale.

## Hard rules
- **Read-only** except one file: `docs/notes/{ID}-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): {ID} review`.
- Probe scripts, probe specs and screenshots go in the OS temp dir or the gitignored `.shots/`, never in tracked
  paths.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (and `_feature-common.md` for feature tasks): the bar the
   author had to meet.
2. The task spec `docs/task-specs/{ID}.md` (the contract) and the author's note `docs/notes/{ID}.md`.
3. The ADR/ARCHITECTURE/PRD/design sections the spec names. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable and listed test: done, partly done or missing, with file:line
   evidence. Check the note's feature → test table against the real tests.
3. **Defects, highest value first:**
   - correctness and edge cases (empty, huge, unicode, NaN/∞ coordinates, zero-length strokes, rapid input, two
     tabs, crash mid-write, clock skew, partial failure, replay, offline);
   - **data safety:** can any path lose or corrupt notes? Is every write atomic and durable as ADR-0003 says?
   - security and privacy (CSP, injection, token handling, user content in logs, third-party requests);
   - ADR-0002 §2 import rules and edits outside the spec's allowed paths;
   - test quality: tests that cannot fail, weak property generators, missing negative cases, coverage gaps on risky
     branches, E2E that skip WebKit;
   - API/version misuse: verify library calls against `node_modules/…` or official docs;
   - UI: matches `docs/design/`; light and dark; 1180×820, 820×1180 and 320–1366 widths; WCAG 2.2 AA (run axe
     yourself), VoiceOver names, keyboard, 44×44 pt targets, reduced motion; no placeholder text;
   - icons: every new or changed glyph follows `docs/design/iconography.md` §0; render it next to its Lucide
     neighbours at 1x and 2x in light and dark yourself and report stray nodes, uneven radii or stroke
     weights, and details that blur at 16 px;
   - input: pen vs finger vs mouse routing, palm contacts, `pointercancel`, empty coalesced lists.
4. {FOCUS}
5. Where you claim a bug, prove it: a failing input, a quoted line, a screenshot path, or a short script you ran.

## Output: `docs/notes/{ID}-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is).

Time box: 45–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
