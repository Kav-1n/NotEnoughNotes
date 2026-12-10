Task T14l: editor chunk headroom. Move on-demand editor features out of the editor route's static closure (TASKS T14l).
Today is 2026-12-10. You are a gemini-4-neon builder (the work touches UI components: Opus and Neon only, owner rule); a
claude-opus-5-5 worker reviews. Read AGENTS.md first. Nothing visible may change: same UI, same strings, same timing for
the user. If a split would change anything a user can see, stop and ask me first.

Where: new worktree /home/kav1nraavii/orca/workspaces/NotEnoughNotes/t14-lazy, branch Kav-1n/t14-lazy, base 1590bcc3
(train 14: train 13 plus C6). node_modules, public/models and public/ort are hard links shared with train 14; leave them.
Ports: 5960 for the queue, 5961 for direct runs (E2E_PORT). Due 15:00 UTC. If you will miss it, send an escalation by
14:40 with what is committed. Commit each split on its own, so the finished ones can merge even if a later one does not.
Line numbers below are at 1590bcc3; check every name in the code.

Why: the editor budget (scripts/check-bundle.ts:13 and :223-250: the gzip size of the static JS closure of the
src/app/editor/index.tsx chunk, at most 250 KB) is at 247.7 KB at 1590bcc3, and C6b, T14gh and T14j bring it to about
249.3 KB. The next editor feature has no room.

Read first: docs/notes/P1.md (executive summary and slice B, the library's lazy sheets); src/app/library/lazySheets.tsx
(the sheets are warmed at idle after the first render; a cold open renders nothing for the instant the chunk takes; failed
imports); the C3 and C6 kit loads in src/app/editor/installs.ts:283-292; scripts/catalogue-guards.test.ts:596-660 (the
entry guard, P1 slice B); docs/notes/C6.md §3 (the dash kit split). My bundle report at 1590bcc3:
/tmp/coordmsg/train12/t14l-report-1590bcc3.txt, and /tmp/coordmsg/train12/t14l-editor-modules-1590bcc3.txt (editor
modules by estimated gzip, with their importers). Regenerate with node scripts/bundle-report.ts --top N --json <file>
(it builds in a temp dir).

Target: at least 12 KB gz off the editor closure at your head against 1590bcc3 (247.7 KB down to 235.7 KB or less); aim
for 18. The library entry may not grow (cap +0.2 KB gz), and precache stays within its budget.

Candidates, in my order of value against risk (estimated gzip from the report; verify, measure each, and reorder if your
measurements say so):
1. Template thumbnails: src/features/templates/thumbnails.ts (4.6 KB), created as a service at install
   (src/features/templates/index.ts:99, :320-338); only the page navigator and the Paper & template sheet need it.
2. Find: src/features/search (find.ts, highlights.ts, extension.ts, sources.ts, text.ts; about 6 KB). The entry points
   (toolbar, keyboard shortcut) stay; a shortcut pressed while the chunk loads still opens Find, once. Opening a note from
   a library search result still highlights the hits.
3. Zoom box: src/app/editor/inkExtras/ZoomBoxPane.tsx (2.4 KB) and src/engine/zoomBox (controller, overviewRenderer,
   filter, extension; about 3 KB). Its filter is in the input path while it is open: input never passes through a
   half-loaded zoom box. If a note reopens with the zoom box open, say (and test) what the user sees.
4. PDF import and PDF as template: src/features/pdf/import.ts, preflight.ts, pendingImports.ts, templateImporter.ts
   (about 3.5 KB; insert.ts:14 imports helpers from ./import statically). The recovery of interrupted imports (lateBoot's
   sweep) keeps working: data safety comes first.
5. Diagnostics HUD: src/app/editor/hud/DiagnosticsHud.tsx (1.5 KB) and hud/touchDetails.ts (1.1 KB), loaded only while
   diagnostics are on.
6. ColorPicker: src/app/editor/tools/ui/ColorPicker.tsx (1.9 KB), used by ToolOptionsPopover.tsx and
   inkExtras/TapeOptionsPanel.tsx.
7. Handwriting conversion: src/features/recognition/convert.ts (1.5 KB).
8. Image insert: src/features/images/ingest.ts, header.ts and strip.ts (about 2.7 KB), if images already in a note
   render without them.
9. Only after the target is met: the PDF page glue (src/features/pdf/raster.ts, links.ts, outline.ts, docs.ts; about
   6 KB), loaded with pdf.js, which PDF pages already wait for.
Split nothing on the pen, palm, gesture, text editing or existing-content rendering paths (src/ink, src/engine/{core,
input,palm,gestures,render,tools,selection}, src/features/text). No manualChunks: dynamic imports only.

Rules for every split:
- Warm it at idle after the editor's first frame (lazySheets' approach; a small shared helper is fine), never while a
  pen or finger is down. Record what starts each load and when.
- Before its chunk has loaded, an action waits for it and then runs once: nothing the user did is lost, no spinner, no
  layout shift. A failed load behaves like lazySheets (nothing breaks; the next try loads again).
- Unit tests for each call site before and after the load (as C6 did for dashKit()), and for the failed load.
- A component's CSS moves with its chunk: check that no style changes (rule order, a shared module split across files).
  Compare a screenshot of each split UI opened on 1590bcc3 and on your head (webkit-landscape, pixel-exact, small crops
  under /tmp) and give the result in the note.
- The new chunks are precached (vite.config.ts:249-252 globs all JS): check the build's precache list, and that the
  editor works offline after one visit (e2e/pwa-shell.spec.ts, if it covers that).
- Watch Rolldown: a dynamic import started from the wrong module can split a shared chunk and cost more than it saves
  (C6.md §3: the dash kit started from compose.ts cost about 1.7 KB more than from installs.ts). Measure after each split.

Guard: a test in scripts/catalogue-guards.test.ts, in the style of the entry guard (:596-660), that fails when any split
module joins the editor route's static closure. Show it fail-first in a /tmp copy (a static import of one split module
from an editor module) and record it. C6b (in progress) adds the same kind of test for src/ink/dash.ts and
src/ink/shapes/arrow.ts. When C6b merges into train 14 I will tell you; then merge Kav-1n/train-14 into your branch (no
rebase) and fold both lists into one test.

Checks: /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3 while building. At the end,
one queued gate without E2E:
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5960 -r "$PWD" -c 'timeout 300 npm run
format:check; timeout 900 npm run lint; timeout 600 npm run typecheck; timeout 300 npm run tokens:check; timeout 1800
npm run test:coverage; timeout 900 npm run build && npm run check:dist && npm run check:bundle; timeout 300 npm run
check:deps; timeout 300 npm run audit'
E2E: the specs that cover each split feature (grep e2e/ for the components: templates, search, zoom box, PDF import,
HUD, colour picker, recognition, images) on chromium-landscape and webkit-landscape, one spec file and one project per
direct run (. scripts/env.sh && E2E_PORT=5961 timeout 900 nice -n 10 dbus-run-session -- npx playwright test <spec>
--project=<p> --workers=2 --reporter=line), or one queued run for several; then e2e/v1-visual-baselines.spec.ts on the
four WebKit projects that run it, in one queued run: no baseline may change. Perf: P-OPEN and P-COLD
(e2e/perf/ink-and-app.perf.spec.ts with NEN_PERF=1, project perf-chromium; scripts/bench.ts:1-13) on 1590bcc3 and on
your head in one queued run; neither may get worse beyond noise (say how you judged the noise). Build once with npm run
build:e2e (rebuild only after a source change).

Other workers in train 14; stay out of their files: C6b (the selection bar, the More menu, the ink render paths and its
new guard test), T14t (load flakes in e2e specs: b3e-elements, b6-images, c8-tool-lock, d4d-contrast, gestures-touch,
hf2-ink-sharpness, hf3-hold-snap, hf4d-pen-window, hf8-contact-hint, s1-security), T14gh (the palm shield and
src/features/text) and T14j (the CSS modules of the Paper & template sheet, the pen options, the Export sheet and
Settings, and SegmentedControl). If a split needs one of their files, ask me first.

Write docs/notes/T14l.md: outcome per split with its measured editor delta; what starts each load and when; the
before-load behaviour; files; fail-first evidence; runs with results; the screenshot comparison; bundle (library, editor,
precache) against 1590bcc3; P-OPEN and P-COLD; open issues; a proposed ADR-0007 amendment for the editor closure rule (I
apply it); and H1 rows for Kavin's iPad check where a first use could feel different on a device (I copy them in).
Edit only: the modules of the split features and their importers, src/app/editor/installs.ts (a new // region T14l), a
small shared lazy helper with its tests (if needed), scripts/catalogue-guards.test.ts (your new describe only), a new
e2e/t14-lazy.spec.ts (if needed) and docs/notes/T14l.md. Not yours: docs/KNOWN_ISSUES.md, STATUS, TASKS, CHECKPOINTS,
ADRs, src/ui/strings, icons, CSS modules, vite.config.ts and other e2e specs (ask first). No new dependency. Commit on
Kav-1n/t14-lazy with clear messages (perf(editor): ..., test(...): ..., docs(notes): ...); do not push or merge. Send
worker_done with the head SHA and one line per split. Ask me (a question message) before any change outside this list.

Disk: about 14 GB free at 10:58; the floor is 10 GB, and the queue refuses a run below it (exit 75): if that happens, wait
and retry. Keep test output small (one spec per run, no extra traces or videos).

Delete the copies you made under /tmp when you finish; delete nothing else.
