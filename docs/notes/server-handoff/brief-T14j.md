Task T14j: reflow fixes at 320 pt and 200 % text, and Q2's last re-check notes (TASKS T14j).
Today is 2026-12-10. You are a gemini-4-neon builder (UI work: Opus and Neon only, owner rule); a claude-opus-5-5 worker
reviews. Read AGENTS.md first. Owner UI rules: no new or changed UI strings, icons or glyphs (ask me first if a fix
seems to need one); Kavin sees a real-size before/after sheet before this reaches GitHub.

Where: worktree /home/kav1nraavii/orca/workspaces/NotEnoughNotes/c2b-text-canvas (C2b's old worktree, reused; keep
its untracked .shots/C2b), branch Kav-1n/t14-reflow, base 1590bcc3 (train 14: train 13 plus C6). node_modules,
public/models and public/ort are hard links shared with train 14; leave them. Its dist-e2e and test-results are C2b's:
rebuild before your first E2E run.
Ports: 5933 for the queue, 5936 for direct runs (E2E_PORT). Due 14:00 UTC. If you will miss it, send an escalation by
13:40 with what is committed. Line numbers below are at 1590bcc3 (checked); check every name in the code.

Read first: docs/notes/Q2-review.md, the Q2d re-check findings D1 to D5 (:2250-2331), "Outside this round (Q2d)"
(:2424-2433) and "Outside this round (Q2c)" (:2167-2177); docs/notes/Q2.md:772-779.

Do, in this order:
1. Fix these overflows (WCAG 2.2 1.4.10 Reflow and 1.4.4 Resize text). Each is seen at 320 pt Split View (the
   webkit-slim project, 320x800) with the app's text size at 200 %. The bar for each: no text cut off or broken
   inside a word, no sideways scroll of a sheet body, every touch target still at least 44x44 pt, and nothing changes
   at 100 % text on full-width screens. Prefer CSS fixes in the components' own modules.
   a. Paper & template sheet: the "Line spacing" stepper ends 99 px past the body (`.stepper` has flex-shrink 0,
      src/ui/primitives/Forms.module.css:214-223; `.stepperVal` has min-width 56px and the monospace face, :257-260).
      The review's idea (not tried): let it shrink and wrap, or put it under its label in narrow rows.
   b. Pen options: the swatch grid, six 44 px swatches and five 4 px gaps (284 px), ends 3 px past a 278 px body
      (src/app/editor/tools/ui/ToolsUi.module.css:33-39). Keep the 44 pt swatches; for example a gap that shrinks.
   c. Pen options with a custom pen at 200 %: the body overflows by 26 px. Find the cause and fix it.
   d. Export sheet, Format: "NotEnoughNotes notebook (.nen)" breaks inside the word ("NotEnoughN" / "otes";
      Q2-review.md:1986, :2363, :2376). Words must not break inside; for example the stacked segment gives its label
      the full width. If the choice is not obvious, put the options you tried on the sheet.
   e. Settings: in the compact header at 320 pt and 200 %, the short section titles are cut to "Ge…" and "Syn…" (seen on
      Q2's owner sheet; the header is Q2-review.md issue 10, :375-400). Titles must show in full (two lines are fine).
   f. Only after a to e pass, if time allows (say which you did): the FaceRadio font picker at 200 %, the toolbar slot
      button that ends 7 px past its pane at 320 pt, the truncated "System setting" selects at 200 %, and the library
      shell that makes the document 49 or 100 px wider than the viewport behind Settings at 320 pt and 150 or 200 %
      (Q2-review.md:2169-2175).
2. Q2d's D1 to D5 (Q2-review.md:2250-2331):
   - D1: the probe observer in src/ui/primitives/SegmentedControl.tsx (:80-112, :124-129) writes to the element it
     observes. Observe a separate sentinel (or give the probe its type from CSS) so a text-size change alone
     re-measures and no "ResizeObserver loop" page error fires. Add the review's test: freeze a group's container,
     change the text size, expect a re-measure and no page error.
   - D2 and D3: in e2e/q2-a11y-audit.spec.ts (:1686-1687, :1704-1707, :1717-1725), once item 1 fixes the overflows,
     assert no overflow (or the real residual, with a message that matches the bound) and assert the pan
     (`scrollLeftAfterPan`) as the other cases do; correct the causes named in docs/notes/Q2.md:772-779.
   - D4: cover the custom pen at 200 % in the audit.
   - D5: reword the stale comment at src/ui/primitives/SegmentedControl.a11y.test.tsx:136.

Owner sheet: .shots/T14j/sheet/ with a sheet.json in the format of .shots/C6/sheet/ in the c6-fill-dash worktree (read
how C6 built it); title "Large text on a narrow iPad: nothing cut off or scrolling sideways". Before = 1590bcc3, after =
your head, real iPad size (1 CSS px = 1 pt), at 320x800 with 200 % text: one pair per fixed item in light, plus one
pair in dark. Keep each image small enough for a phone.

Tests: fail-first on 1590bcc3 for each fixed overflow (a /tmp copy; record it). Put E2E checks in
e2e/q2-a11y-audit.spec.ts under its existing tags, or in a new e2e/t14-reflow.spec.ts tagged @layout so webkit-slim
and webkit-split run it. Run e2e/v1-visual-baselines.spec.ts on the four WebKit projects that run it (one queued run).
If a baseline changes because of your fix, update only that snapshot, list it in the note and show it on the sheet;
any other diff is a regression to fix.

Checks: /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3 while building. At the end,
one queued gate without E2E:
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5933 -r "$PWD" -c 'timeout 300 npm run
format:check; timeout 900 npm run lint; timeout 600 npm run typecheck; timeout 300 npm run tokens:check; timeout 1800
npm run test:coverage; timeout 900 npm run build && npm run check:dist && npm run check:bundle; timeout 300 npm run
check:deps; timeout 300 npm run audit'
and e2e/q2-a11y-audit.spec.ts plus your new spec on webkit-landscape, webkit-portrait, chromium-landscape, webkit-slim
and webkit-split, plus the specs that cover each screen you change (find them by grepping e2e/ for the components):
one spec file and one project per direct run (. scripts/env.sh && E2E_PORT=5936 timeout 900 nice -n 10
dbus-run-session -- npx playwright test <spec> --project=<p> --workers=2 --reporter=line), or one queued run for
several. Build once with npm run build:e2e (rebuild only after a source change). Bundle: report the library entry and
editor chunk deltas against 1590bcc3 (cap +0.3 KB gz each).

Other workers in train 14, stay out of their files: C6b (the selection bar, the More menu, the ink render paths), T14t
(load flakes in e2e specs, including e2e/d4d-contrast.spec.ts and e2e/b3e-elements.spec.ts) and T14gh (the palm
shield and src/features/text).

Write docs/notes/T14j.md: outcome per item; files; the cause of each overflow and the fix; fail-first evidence; runs
with results; any snapshot you updated; bundle; open issues; and H1 rows for Kavin's iPad check (I copy them in).
Edit only: the CSS modules and components of the screens named above (no copy change), src/ui/primitives/
SegmentedControl.* and its tests, e2e/q2-a11y-audit.spec.ts, e2e/t14-reflow.spec.ts, the V1 snapshots your fix changes,
docs/notes/Q2.md (the cause lines only), docs/notes/T14j.md and .shots/T14j/. Not yours: docs/KNOWN_ISSUES.md, STATUS,
TASKS, CHECKPOINTS, ADRs, src/ui/strings, icons, other e2e specs (ask first). No new dependency. Commit on
Kav-1n/t14-reflow with clear messages (fix(a11y): ..., test(e2e): ..., docs(notes): ...); do not push or merge. Send
worker_done with the head SHA and a one-line result per item. Ask me (a question message) before any change outside
this list.

Disk is tight (about 11 GB free at 10:47; the floor is 10 GB, and the queue refuses a run below it with exit 75):
if that happens, wait and retry; keep test output small (one spec per run, no extra traces or videos).

Delete the copies you made under /tmp when you finish; delete nothing else.
