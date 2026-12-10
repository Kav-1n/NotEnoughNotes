Task C6b: the More menu uses the room it has, the selection bar fits at 320 pt, and dashed or dotted arrows keep
solid heads. Today is 2026-12-10. You built C6; this is its follow-up for train 14. You are the Opus builder; a Neon
worker reviews. Read AGENTS.md first.

Where: the same worktree, /home/kav1nraavii/orca/workspaces/NotEnoughNotes/c6-fill-dash, now on a NEW branch
Kav-1n/c6b-menu-arrows that I created from train 14's head 1590bcc3 (train 13 c60d8fea plus your C6 merged as
1590bcc3). Your Kav-1n/c6-fill-dash branch is untouched at ca8a127b and .shots/C6 is kept; do not commit to that
branch. I hard-linked public/models and public/ort from train 14 (gitignored; leave them). package.json and the lock
file are the same as at d75cc221, so node_modules is fine; dist-e2e is stale, rebuild it. Ports: 5937 for the queue,
5938 for direct runs. Due 13:30 UTC. If you will miss it, send an escalation by 13:10 with what is committed.
Line numbers below are at 1590bcc3, checked by me; check every name in the code.

The three items (TASKS T14o, T14p, T14m). If time runs short, work in this order.

1. T14o: the More menu uses the room on its side. placeBeside (src/app/editor/selection/placeSelectionBar.ts:202)
   already caps the menu's anchor to the room on its side (SelectionMoreMenu.tsx:226-239, inline maxHeight), but the
   ContextMenu inside it keeps its own `.menu` cap, max-height: min(60vh, calc(var(--vv-height, 100dvh) - 96px))
   (src/ui/overlays/Overlays.module.css:150), 492 pt on an 820 pt screen. With a shape and an arrow selected the
   menu holds 6 rows in 3 groups plus Size, Arrowheads, Fill shape and Line style, so its last rows sit below the cap
   and only a scroll with no cue shows them (your C6 review minor 4; C6.md section 10 item 2).
   Required:
   - The More menu's height follows the room placeBeside gives it, not 60vh. `.menu` is shared by every ContextMenu
     (CanvasContextMenu, PageNavigator, which measures its menu at PageNavigator.tsx:559, the library menus): scope
     the change to the More menu, or show in tests that the other menus still fit as before.
   - Where it still cannot fit (a short window, 320x800, the keyboard up), it scrolls with a visible cue at the
     edge that hides rows: reuse the selection bar's swatch fade (data-fade with mask-image,
     SelectionActionBar.module.css:203-230, set by RecolorPalette.tsx:73-82), vertically. Tokens only, no new colour.
     Reduced motion and data-contrast="more" must still look right; the cue must not hide a row's 44 pt target.
   - Keyboard (ArrowUp/Down, Home, End) and VoiceOver reach every row; the focused row scrolls into view.
   - At 1180x820 and 820x1180, with a shape and an arrow selected and the bar where the selection puts it in your
     test, the fullest menu shows every row without scrolling when the room on its side allows it. Measure the
     menu's height at 1590bcc3 and at your head and put both in the note.
2. T14p: the selection bar fits at 320 pt Split View. C3's note (docs/notes/C3.md:559-561, item 8) saw the bar's
   More button partly past the right edge. My count, unmeasured: the bar can hold Cut, Copy, Duplicate, Recolor,
   Convert to Text, Save as Element and More (SelectionActionBar.tsx:125-146), about 326 pt with gaps and padding,
   against the bar's max-width of min(460px, 100vw - 40px) = 280 pt at 320 (SelectionActionBar.module.css .bar).
   Measure first (which selections overflow, at 320 and at 507), and put the numbers in the note. Then:
   - If the cause is placement (placeSelectionBar's clamp), fix the placement.
   - If the controls themselves do not fit: my ruling is that, only while they do not fit, Save as Element and then
     Duplicate move to a first group at the top of More, with their existing labels, icons and actions, in that
     order, until the bar fits. Decide it with a pure function (barModel.ts) from the control count and the room, with
     unit tests at 320, 507 and 1180. No control shrinks below 44 pt; the roving focus order and its tests follow.
     If your measurements point to a better fix, ask me before you build it.
3. T14m: dashed and dotted arrows keep solid heads (C3 item 11 and C6 item 12: the second to merge wires it, and C6
   merged second). The hook exists: dashOutline(stroke, { solid }) and withSolid (src/ink/dash.ts:258-288, :577-608),
   but styledOutline (:611) never passes solid. arrowKit()?.arrowHeadRanges(fit) (src/ink/shapes/arrow.ts:424, read
   through src/ink/shapes/arrowKit.ts:41) gives the head spans; it returns [] for a fit with no head.
   Required:
   - One helper computes the head spans, and every path that draws a dashed outline uses it, so they cannot
     disagree: the wet layer (pen.ts:152, including the snapped preview before lift and the tip-handle adjust), the
     builder (builder.ts:499-501), path2dCache.ts:144-145, scribbleFilter.ts:142-143, audio replay.ts:366-369, the
     thumbnails (thumbnails.ts:754-757) and the thumbnail worker (templates/worker.ts:116-117), and the export worker:
     PDF and SVG through pdf/strokes.ts:118, plus whatever renders C2's PNG (client.ts:163; check).
   - Never import src/ink/shapes/arrow.ts statically from dash.ts or any editor or library-entry module (C3 ruling
     3; C3.md:504-513). Extend the static-import guard test that covers the kits. The export chunk may import it if
     the bundle report shows the editor and library entry unchanged by that.
   - The kits stay independent: installs.ts starts both, never awaited. Dash kit loaded and arrow kit not yet: heads
     dash (the pre-C3 look, acceptable for the load window). When the arrow kit lands, the tiles and cached paths
     holding a dashed arrow redraw, as tiles.ts:169 and path2dCache.ts:122 already do when the dash kit lands. A saved
     dashed or dotted arrow opened cold ends with solid heads with no user action, and no tile stays stale.
   - Thumbnails and the worker wait for the arrow kit too when a page holds a dashed or dotted stroke with a shape
     fit, and, as C6 does for the dash kit, never cache a thumbnail drawn without a kit it needed.
   - A failed arrow kit import leaves dashes working, heads dashed, no error the user sees; the next editor open
     retries.
   - Arrowheads toggled on or off in More, Undo and Redo, a recolour or a move of a dashed arrow redraw correctly.
   - Saved bytes do not change: an arrow stays a codec v1 polyline with its line style bits (test it).

Strings and icons: none are needed. Add no UI string, icon or aria text without asking me first.

Tests: unit tests for each item: dash.test.ts cases for dashed and dotted arrows with a start head, an end head,
both and none (each head span fully inked as one solid run; the shaft's marks outside the spans unchanged; no head and
arrowKit() null give exactly today's outline), the arrow-kit-lands redraw in tiles and path2dCache, the thumbnail and
worker wait, the PDF and SVG output, the More menu's height and its cue (overlays and SelectionActionBar tests), and
the bar-fit function. A new e2e/c6b-menu-arrows.spec.ts: the fullest menu at 1180x820 and 820x1180 shows every row
(and scrolls with the cue in a short window), the bar at 320 pt fits inside the viewport with every control reachable
(tag it so it runs on webkit-slim, as other @layout @slim-only tests are tagged), and a dashed and a dotted arrow
draw solid heads, including after a cold reload. Fail-first evidence on a /tmp copy of 1590bcc3, and 2 mutants your
tests catch (for example styledOutline dropping the solid spans, and the arrow-kit-lands redraw skipped). Run
src/ink/dash.test.ts's fast-check once at NEN_FC_RUNS=1000 and say so.

Shots in .shots/C6b/ (WebKit, deviceScaleFactor 2, each under 200 KB): the menu at 1180x820 and 820x1180, light and
dark; the menu's scroll cue at 320x800; the bar at 320 pt with each selection kind that overflowed; dashed and dotted
arrows, light and dark; one data-contrast="more" shot of the menu.
Owner sheet (Kavin sees it before anything reaches GitHub): .shots/C6b/sheet/ with 3 or 4 before/after pairs of
full-viewport WebKit shots at real size (1180x820, 820x1180 or 320x800 for the bar), deviceScaleFactor 2, each under
400 KB, the before on 1590bcc3 (your fail-first copy) and the after on your head, same state and viewport: the
fullest More menu; the 320 pt bar; a dashed and a dotted arrow. Add .shots/C6b/sheet/sheet.json:
{"feature":"C6b","title":"More menu, narrow selection bar and arrow heads","summary":"<one or two plain sentences>",
"pairs":[{"caption":"<what to look at>","before":"before-01.png","after":"after-01.png"}]}.

Checks while building: /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3. At the
end, directly under nice -n 10 (no queue): npm run typecheck, lint, format:check and tokens:check; npx vitest run
--maxWorkers=2 src/ink src/engine src/app/editor src/ui src/features/templates src/features/export
src/features/audio src/design; npm run build, npm run check:bundle and node scripts/bundle-report.ts --base 1590bcc3.
Caps (hard): editor chunk +1.0 KB gz, library entry +0.2 KB gz; report the dash, arrow and worker chunk deltas and
the precache total. If you touch a per-move path, run npx vitest bench --run src/test/ink/ink.bench.ts --project
"node*" once (never npm run bench) and report the dashed and dotted P-MOVE ratios (at most 1.25x solid).
Then npm run build:e2e once and, with --workers=2, one spec file per run (E2E_PORT=5938): e2e/c6b-menu-arrows.spec.ts
on chromium-landscape, webkit-landscape, webkit-portrait and webkit-slim; e2e/{c6-fill-dash,c3-arrows,b3s-anatomy,
b3s-selection-fix,b3s-selection,c2-selection-export,q2-a11y-audit,b3e-elements,u1-geometry,d4d-geometry}.spec.ts on
webkit-landscape and chromium-landscape; e2e/v1-layout.spec.ts on webkit-slim and webkit-split; and
e2e/v1-visual-baselines.spec.ts on webkit-landscape through the queue:
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5937 -r "$PWD" -c 'timeout 900 npx playwright
test e2e/v1-visual-baselines.spec.ts --project=webkit-landscape --workers=2'
Re-baseline a V1 PNG only if your change alters it, through the queue as in your C6 brief, and list it in the note.
Known load flakes you may see, which are not yours if they pass alone: V1 [LIB-1][SYNC-1] (:450, "Failed to load
resource" on a cold first test), SEC-7, b8-audio:597, b6-images:230, hf2-ink-sharpness:497, gestures-touch:545,
hf4d-pen-window:228 and :97, c8-tool-lock:370, d4d-contrast:541, hf3-hold-snap:516. A test that passes on 1590bcc3
and fails on your head otherwise: stop and ask me.
Then one queued gate without E2E (wait for it):
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5937 -r "$PWD" -c 'timeout 300 npm run
format:check; timeout 900 npm run lint; timeout 600 npm run typecheck; timeout 300 npm run tokens:check; timeout 1800
npm run test:coverage; timeout 900 npm run build && npm run check:dist && npm run check:bundle; timeout 300 npm run
check:deps; timeout 300 npm run audit'

Write docs/notes/C6b.md: outcome; files; the measurements (menu heights, the bar's widths at 320 and 507); decisions
and why (the menu cap's scope, the cue, the bar fix, the head-span helper and where the redraw on the arrow kit's
arrival lives); commands and results with the fail-first and mutant evidence; bundle-report output; shot and sheet
paths; open issues; H1 rows for Session 3 (docs/IPAD_CHECKLIST.md is mine, I copy them); and owner retest steps
(finger and Pencil, Home Screen app and Safari tab, Split View at 320 pt).

Edit only what these three items need: src/ink/dash.ts and a helper beside it, the render, thumbnail, worker, export
and replay call sites listed in item 3, src/app/editor/selection/ (SelectionMoreMenu, SelectionActionBar, barModel,
placeSelectionBar, hooks and their CSS), src/ui/overlays/ (ContextMenu, Overlays.module.css, scoped as item 1 says),
their tests, the static-import guard test, e2e/c6b-menu-arrows.spec.ts, docs/notes/C6b.md, and a V1 PNG only as
above. Keep every `// region ...` marker exactly where it is (they are a tested design); editing inside the C3 and C6
blocks is fine. Not yours: docs/KNOWN_ISSUES.md (I add the dashed-heads and menu-cap entries on train 14 and move
them to Resolved when C6b merges), docs/IPAD_CHECKLIST.md, ADRs, STATUS, TASKS, CHECKPOINTS, strings and ia.md. No
new dependency. Commit on Kav-1n/c6b-menu-arrows with clear messages (fix(ui): ..., fix(ink): ..., test(e2e): ...,
docs(notes): ...); do not rebase, push or merge another branch (I commit docs on train 14 meanwhile and merge at the
end). Send worker_done with the head SHA, the two bundle deltas and the gate result. A Neon reviewer then reviews
1590bcc3..your head.

Delete the copies you made under /tmp when you finish; delete nothing else.

## Corrections sent after dispatch

**Correction 1 (10:38 UTC, `msg_938f52affe43`):**

Correction to the C6b brief, item 3 (static imports): there is no static-import guard test for the kits at 1590bcc3,
so "Extend the static-import guard test that covers the kits" points at nothing. Add one instead. What exists:
scripts/catalogue-guards.test.ts, describe 'entry guard (P1 slice B)' (:596-660): entryChains(host, INITIAL_ROOTS,
MUST_STAY_OUT_OF_ENTRY), with INITIAL_ROOTS = src/main.tsx and src/app/library/index.tsx (:30) and only purge.ts,
blobGc.ts and exportNotebook.ts kept out (:600). src/ink/index.test.ts (RUNTIME_EXPORTS) only pins that @/ink exports
the kit loaders, not the geometry. C6's reviewer checked isolation by git grep only (C6-review.md:117).

Required: a test in the same style that fails when src/ink/dash.ts or src/ink/shapes/arrow.ts joins the static closure
of the library entry or of the editor route's chunk (find its root: the module the router imports lazily for the
editor). Dynamic imports (dashKit.ts, arrowKit.ts, the thumbnail worker's loadDashKit) and the export chunk, which
only loads dynamically, stay allowed. Show it fail-first: in a /tmp copy, add a static import of src/ink/dash.ts, and
then one of src/ink/shapes/arrow.ts, to an editor module such as src/engine/render/tiles.ts, and record both failures
in C6b.md. The rest of the brief stands.

**Correction 2 (11:04 UTC, `msg_d3863949f148`):**

Correction to your brief, T14o (11:04 UTC). The menu my brief describes, "a shape and an arrow selected" with Size,
Arrowheads, Fill shape and Line style, cannot occur:
- showArrowheads (src/app/editor/selection/ArrowheadsRow.tsx:25-33) needs `shape`. state.ts:247-249
  (src/engine/selection/state.ts) sets it only for exactly one stroke and no items, and the row needs kind line or
  polyline.
- The Fill switch needs a closed kind, triangle to polygon (canFill, src/ink/fill.ts:22-29).
So Arrowheads and Fill never show together.

For the "fullest menu" check and the two heights in your note, use the two menus that can really appear:
(a) one Ballpoint or Fineliner line or polyline: Size, Arrowheads, Line style.
(b) one closed shape drawn with Ballpoint or Fineliner: Size, Fill, Line style.
Measure both at 1590bcc3 and at your head. The no-scroll test at 1180x820 and 820x1180 uses the taller of the two.
Everything else in the brief stands, including the 10:38 guard correction.
