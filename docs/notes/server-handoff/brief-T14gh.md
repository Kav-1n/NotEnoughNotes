Task T14gh: two palm shield fixes for train 14 (TASKS T14g and T14h).
Today is 2026-12-10. You are an Opus builder; a gemini-4-neon worker reviews (gesture work: owner rule, Opus and Neon
only). Read AGENTS.md first. This changes engine and gesture behaviour only; nothing visible changes, so there is no
owner sheet, but Kavin checks it on his iPad later, so your note drafts the device rows.

Where: worktree /home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf4e-palm (HF4e's old worktree, reused), branch
Kav-1n/t14-palm, base 1590bcc3 (train 14: train 13 plus C6). node_modules, public/models and public/ort are hard links
shared with train 14; leave them. Its dist-e2e and test-results are HF4e's: rebuild before your first E2E run.
Ports: 5957 for the queue, 5958 for direct runs (E2E_PORT). Due 13:45 UTC. If you will miss it, send an escalation by
13:25 with what is committed. Line numbers below are at 1590bcc3 (checked); check every name in the code.

Do, in this order:
1. T14g (docs/notes/HF4e-review.md:252, docs/notes/HF4e.md:104-106). arrive() in src/engine/palm/shield.ts:372-394
   (the pen touched down or hovers) moves every touch in `touches` into `palms` (:380), including a held touch that
   has already lifted (`ended` is set only on held touches, :531). The trailing rule (:452) then still counts that
   lifted finger as a palm. HF4e's item 17 fixed the same thing on the chord-cancel paths (:442 and :654 add to
   `palms` only `if (!k.ended)`). Apply that guard in arrive(), keep everything else arrive() does for such a touch
   unless you show it is wrong, and decide (and say why) whether onPalm('pen', id) should still fire for a finger
   that already left the glass. Unit tests in src/engine/palm/shield.test.ts (or shieldEngine.test.ts if it needs the
   engine): a held touch that lifted before the pen arrived is not a palm afterwards, so a new finger inside the
   trailing window is judged on its own once the real palms lift; a held touch still down and a live touch still
   down both become palms. Show the new tests failing on 1590bcc3's shield.ts.
2. T14h (docs/KNOWN_ISSUES.md "(B5, HF4d review, HF4e)" at :1260-1269; docs/notes/HF4e.md:129-134;
   docs/notes/HF4d-review.md:120-124). While a text box is edited and its move grip or a resize pill is armed, a
   quick single touch on the same page (lifted within 0.5 s, moved under 10 px), even a palm brushing the glass,
   moves the box there or sets its width. Armed placement listens to raw capture-phase document pointer events and
   never asks the palm shield (src/features/text/controller.ts:469-482 and :519-526, consumeTap at :526, listeners
   at :549-551; src/features/text/handles.ts:292-303). My ruling: a touch the shield judges a palm (any reason: size,
   pen arrival, the trailing rule, rejectRelaxed) and a relaxed touch (one that survived only under the relaxed
   limits outside the pen window, which may scroll or pan but never tap: shield.ts:9-10, :104-107, isRelaxed at :647)
   never place or resize the box and are otherwise ignored: the handle stays armed, and nothing else changes. A finger
   tap the shield accepts places it as today; Pencil and mouse taps are unchanged; one Undo still puts the box back.
   - Give features/text only a narrow, typed way to ask (for example a palm verdict for a pointer id, exposed by the
     engine's gestures extension or the shield's deps); no reach into shield internals.
   - Mind the order: the document capture listeners run before the engine's canvas listeners, the shield deletes an
     id from `palms` when it lifts (:527, :542), and arrive() can make a touch a palm after its down. Read the verdict
     when the tap ends and keep it correct for a touch judged a palm at any point of its life (for example a short
     record of ids judged palm since their down). A touch the shield never saw keeps today's behaviour.
   - Tests: unit tests for the decision (palm at down, palm made by pen arrival mid-tap, accepted finger, mouse), and a
     new E2E file e2e/t14-palm.spec.ts: arm a text box's move grip, send a palm-sized touch (use the contact-size
     helpers the existing palm specs use; find them in e2e/support and e2e/hf4d-pen-window.spec.ts), check the box
     does not move and the handle stays armed; then a normal finger tap moves it, and one Undo restores it. Run it on
     chromium-landscape and webkit-landscape; if WebKit cannot send a contact size, say so and skip only there. Show
     the E2E failing on a /tmp copy of 1590bcc3 (copy only the files you need into a fresh git worktree or archive).
3. Your note drafts H1 rows for Kavin's iPad check (I copy them into docs/IPAD_CHECKLIST.md): for example, with a
   text box's grip armed, rest the side of the hand on the page and lift it: the box stays; then tap with a finger:
   it moves; and a pen touch-down with a finger just lifted does not block the next finger tap.

Checks: /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b 1590bcc3 while building. At the end,
one queued gate without E2E:
/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5957 -r "$PWD" -c 'timeout 300 npm run
format:check; timeout 900 npm run lint; timeout 600 npm run typecheck; timeout 300 npm run tokens:check; timeout 1800
npm run test:coverage; timeout 900 npm run build && npm run check:dist && npm run check:bundle; timeout 300 npm run
check:deps; timeout 300 npm run audit'
and, directly, one spec file per run (. scripts/env.sh && E2E_PORT=5958 timeout 900 nice -n 10 dbus-run-session --
npx playwright test <spec> --project=<p> --workers=2 --reporter=line), on chromium-landscape and webkit-landscape:
e2e/t14-palm.spec.ts, e2e/hf4d-pen-window.spec.ts, e2e/hf4c-notes-gestures.spec.ts, e2e/gestures-touch.spec.ts,
e2e/b5-text.spec.ts and e2e/c2b-text-canvas.spec.ts. Build once with npm run build:e2e (rebuild only after a source
change). Coverage: report src/engine/palm and src/features/text. Bundle: report the editor chunk and library entry
deltas against 1590bcc3 (cap +0.3 KB gz each).

Another worker (T14t, branch Kav-1n/t14-tests) is editing e2e/hf4d-pen-window.spec.ts and e2e/gestures-touch.spec.ts
for load flakes: do not edit those two files; put your E2E tests in e2e/t14-palm.spec.ts. A third (C6b) edits the
selection bar, the More menu and the ink render paths; stay out of those.

Write docs/notes/T14gh.md: outcome per item; files; the decisions and why (the onPalm choice, how features/text asks,
the order of events); fail-first evidence; runs with results; coverage and bundle; open issues; the H1 rows; and, if
the shield's documented rules change, proposed ADR-0006 wording (do not edit the ADR). Edit only: src/engine/palm/*,
src/engine/gestures/* (only the narrow verdict you add) and their tests, src/features/text/{controller,handles}.ts and
their tests, e2e/t14-palm.spec.ts, e2e/support helpers only if needed (then re-run every spec that uses them and list
them), docs/notes/T14gh.md. Not yours: docs/KNOWN_ISSUES.md (I move the entry at the merge), docs/IPAD_CHECKLIST.md,
STATUS, TASKS, CHECKPOINTS, ADRs, UI strings, icons, any visible UI. No new dependency. Commit on Kav-1n/t14-palm with
clear messages (fix(palm): ..., fix(text): ..., test(e2e): ..., docs(notes): ...); do not push or merge. Send
worker_done with the head SHA and a one-line result per item. Ask me (a question message) before any change outside
this list or if the ruling in item 2 does not fit what you find.

Disk is tight (about 11 GB free at 10:47; the floor is 10 GB, and the queue refuses a run below it with exit 75):
if that happens, wait and retry; keep test output small (one spec per run, no extra traces or videos).

Delete the copies you made under /tmp when you finish; delete nothing else.
