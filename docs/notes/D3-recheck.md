VERDICT: FIX NEEDED (small, bounded: fix F1 and F2 below, then merge; everything else can go to U1 or a follow-up)

# D3-recheck: independent re-check of D2f (branch `Kav1n/d2f-design-fixes` @ f75028f, base dfa38e9)

Reviewer: the D3 reviewer, judged against my own `docs/notes/D3.md` (36 issues + "Mockup artefacts") and the coordinator rulings R1-R13 in `docs/task-specs/D2f.md`.
Read-only review. All scripts ran from copies in `%TEMP%\nen-d3r`; no repo file changed except this note; no commit, no network.

## 1. Summary

D2f delivered the large majority of what D3 asked for, and delivered it well: R1-R13 are all substantively present, the sync vocabulary is now one set, the ARIA structure is clean (axe 0 on every state I could throw at it), the compact editor/library keep status and title, reduced-transparency and high-contrast modes really exist, jargon is gone from shipped screens, and the author's gates reproduce on my machine.

Two things stop me from saying PASS:

- **F1 (major, pre-existing, missed by me in D3, not fixed by D2f):** at editor widths of about 860-1175 pt the right island (Share, Focus, More, and Add page at 1024) is clipped off the viewport. That is the 10.2" iPad landscape (1080x810), iPad mini landscape (1133x744) and many Split View / Stage Manager windows. `scrollWidth` stays 0 so the author's overflow gate and `README.md` ("zero controls clip") cannot see it. The width-class table promises 13 centre buttons at 1024+, which physically cannot fit below ~1175 pt. U1 builds "pixel for pixel" from this table, so it must be settled now.
- **F2 (minor-major, D2f regression):** Library at 320 pt now overflows horizontally: the search scene (field + "Done") is 62 px too wide and the small-states dialogs are 31 px too wide. dfa38e9 had none of this (I ran the same probe on the baseline). Slide Over is exactly this width.

Plus a bundle of copy-drift and polish minors (section 4). None of them blocks U1 except where they change a spec table.

**Rating: 8.2 / 10** (D2 was 7.5). The gain is real; the remaining 1.8 points are F1/F2, copy drift between `ia.md` §4.2 / §8 / specs / mockups, and a few visual polish items at compact widths.

## 2. Gates (my own runs, not the author's logs)

| Gate | Result |
|---|---|
| `contrast.py` | 294/294 PASS (D2 had 244) |
| `shoot_d2.py` (Chromium) | 72/72 OK, horizontal overflow 0 px, network requests 0 |
| WebKit cross-check | 7/7 OK |
| Shot weight | 13.75 MB (limit 22 MB) |
| Author's `axe_d2f.py` | 128 checks, critical 0, serious 0, moderate 0, minor 0. Reproduced exactly |
| My axe matrix (`probe3`, 560 cases = 280 x light/dark): editor 15 states x 5 widths, sync variants x 10 widths, overflow-sheet variants, library, settings, sync, pages, tool-options, export, shortcuts, splash, states, index, onboarding | 3 serious `color-contrast` + 2 serious `scrollable-region-focusable`, 0 critical (see M3, m5) |
| Axe under `reduce-transparency` / `contrast: more` / 200 % text / RTL | 0 violations on every probed page |
| Touch targets (`small` < 44 pt, all interactive, all 560 cases) | 0 |
| Network / fatal | 0 / 0 (the 560 "errors" are one console line each: Chromium refusing a `file://` XHR for `kit.css` from the page; harmless, it fires on baseline too) |

Honest canvas share (my own measurement, identical to the author's):

| Shot | 1180 | 820 | 744 | 1366 | 590 | 320 | 375 | 414 | focus | pdf | audio-record | audio-play | dock-left |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Canvas % | 93.95 | 95.84 | 95.49 | 95.47 | 94.65 | 93.67 | 93.91 | 93.75 | 99.80 | 93.97 | 91.90 | 90.07 | 93.92 |

Limits of the author's gates (why F1/F2 slipped through): `axe_d2f.py` covers only its TARGETS states (no editor Find, page popover, sync-variant states, or most widths) and the overflow check is `scrollWidth`, which does not detect content clipped by absolutely positioned islands or by the board scenes in `library.html`.

## 3. Findings

Tags: **design-fix** = fix in the design files before U1 starts; **route-to-U1** = specify the rule in the note/spec, U1 implements.

### Blocker
None. (F1 is the closest; it is rated major because the cure is a table plus a threshold, not new design, and it was already in D2.)

### Major

**F1. Editor right island clipped at ~860-1175 pt, and the spec table cannot be built** (**design-fix**, pre-existing; D2f narrowed it but did not close it)
- Evidence (my `probe5`, step 16 plus real iPad widths, `state=writing`): buttons with right edge beyond the viewport at widths 872-1144 (synced, offline) and 872-1160 (reconnect). 872: More at 832-876 > 872. 1024: Add page 964-1008, Share 1008-1052, Focus 1052-1096, More 1096-1140 > 1024. 1080 / 1133 (real iPads): More ends 1140 / 1151 > 1133. Islands at 1024: left 80-303, centre 309-909, right 915-1145.
- Baseline dfa38e9 is worse (clipped from 744 to past 1288), so D2f improved it; it is still broken on the base iPad and the mini. 1180 and 1366 shots are fine (More right edge 1155 <= 1160).
- Spec rows ("expanded 1024-1365" = Left island + 13 centre + 5 right) need ~1175 pt.
- Fix: either raise the "expanded" threshold to >= 1180 and define a new band 860-1179 that moves Add page, Share, Focus (or the favourite-preset dots, Previous tool, Text and Image) into More; or let the centre capsule drop presets / Previous tool / Text / Image first. Update `ia.md` §2, `components.md` toolbar table, `screens/02-editor.md`, `kit.js` width classes, `shoot_d2.py` (add shots at 1024 and 1133), and add a real gate: every `button` rect must satisfy `0 <= left` and `right <= viewport` in the editor at a sweep of widths. Also correct the README sentence "zero controls clip".
- I missed this in D3 (I read the 1180/1366 shots and the table, not a width sweep). That is my miss, recorded here for honesty.

**F2. D2f regression: Library at 320 pt overflows** (**design-fix**, small)
- `library.html?state=search` at 320: `scrollWidth` 382 (field right 326, "Done" 338-382). `?state=small-states` at 320: 351 (mini dialog cards 20-351: Delete folder, Rename notebook, Edit tags). Baseline: 320 and 320. `pages.html?state=navigator` at 375 is 426 (`main.canvas-stage` 0-426) on both baseline and D2f, so that one is pre-existing.
- Fix: `min-width:0` on the search field row and let "Done" wrap under the field (or shrink the field), `max-width:100%` on `.mini-dialog-card`, and `min-width:0` on the navigator stage. Add 320 shots for these two states (the current 320 shot set does not include them) and make the overflow gate run over the same state x width matrix I used.

### Minor

**m1. Copy drift between `ia.md` §4.2, §8, screen specs and mockups** (**design-fix**, one pass; R14 "all strings come from §8" is not yet true)
- Storage full: §4.2 "iPad storage is full"; §8 `state.storageFullTitle` "Storage is full"; mockups (`states.html:175`, `sync.html:373`) "This iPad is out of storage".
- Delete folder: §8 `library.deleteFolderTitle` `Move "{folder}" to Trash?`; §4.2 and `01-library.md:68` "Move '{folder}' and its {count} notebooks to Trash?"; mockup `Delete folder "Fall 2026"?` with a "Move to Trash" button.
- Recording resume: §4.2 "Your recording was saved when you left the app." vs §8 `audio.resumeBannerTitle` "Recording paused when you left the app" vs `components.md:301` "...when you switched apps".
- "Recognition progress" / "Updating search index…": in ia.md and `library.html`, not on the states board (the board shows the model download only).
- Quarantine/S9 "Retry now", library badge body ("Update NotEnoughNotes to pull newer changes from Drive") and badge card text are not in §8 or differ from §8 (`sync.quarantined*`, "Update NotEnoughNotes to sync this notebook").
- Drive Trash wording differs between S16, `library.deleteNowBody` and `emptyTrashConfirmBody`; "Remove handwriting model" vs `settings.hwrRemove` "Remove model".
- Fix: choose one string each, update §8 first, then the specs and mockups. D3 issue 20 is therefore only partly closed.

**m2. Highlighter and Lasso are unreachable at 320-374 pt** (**design-fix**). The overflow sheet at 320/375/414 lists Shapes, Text box, Insert image, Radial palette, presets, Zoom, Redo, Add page, Find, Record, Focus, Share, Gestures & shortcuts and the dock radiogroup, but not the tools that were hidden from the bar (Highlighter at 320-374; Lasso is still on the bar). Add the hidden tools to the sheet's Tools grid. The sheet also shows an "X" keyboard hint on a touch sheet (hide hints below the pointer: fine media query).

**m3. Dark-theme thumbnail contrast** (**route-to-U1**). Axe: `.paper-dot.nb-preview[data-paper="lavenderMist"] > span` contrast 2.03 (#544f66 on #222129, 11 px) in library grid / new-notebook / trash-toast, dark, 320. The preview is decorative; mark `aria-hidden` content as `inert`, or raise the dot colour. Keep the axe rule on in U1 tests.

**m4. Notebook cards have no open target in the mockup** (**route-to-U1**; I missed it in D3). `article.nb-card` has an `aria-hidden` preview and a plain-text title; Tab reaches only "Options for ...". `components.md` §4.2 and `01-library.md` say "primary click opens notebook, aria-label starts with the title", so the spec is right, the mockup is wrong. U1 must build a stretched link/button (`::after { inset: 0 }`) with the options button above it.

**m5. `sync.html?state=connect` at 375: scrollable region without focusable content** (**route-to-U1**). `.nen-sheet-body` scrolls but has no focusable child; add `tabindex="0"` + `role="region"` + name, or avoid the scroll.

**m6. Compact library header at 375** (**route-to-U1**, give the rule): the title elides to "All note..." because sidebar toggle, sync icon, "..." and New share the row, and card meta wraps ("8 pages · 12m / ago"). Rule: at compact the title row keeps priority (`flex: 1 1 auto; min-width: 8ch`), the sync icon moves to the lockup row, and card meta uses `white-space: nowrap` with a shorter relative time. The compact folder view also shows a title "Fall 2026" and a breadcrumb "< All notebooks > Fall 2026" (redundant; drop the breadcrumb when the title row is the folder).

**m7. Residual jargon** (**design-fix**, copy only; R8 is 95 % delivered): `settings.html` About credits "Yjs & TipTap — Conflict-free CRDT sync & rich text" (library names are allowed by R8, the description is not); "offline-first" in `sync.html` connect lead ("free, private, and offline-first", "Offline-first with no lost edits") and in the About tagline. Suggest "Works without a connection" / "Keeps every change, even offline". `index.html`/`tool-options.html` "Color-blind safe" is fine as a user-visible label (US spelling, plain). `screens/07-search.md:16` still says "recognised" (UK) and `screens/11-settings.md:52` has "Favorites Presets Manager ... stabilizer combos": spec-only.

**m8. Canvas focus stop** (**route-to-U1**). R5 says "the canvas has a focus stop". In the mockup `#editor-main` is `tabindex="-1"` with a label and is reached only through the "Skip to page" link, not in the Tab order. Acceptable, but say so in `screens/02-editor.md` ("programmatic focus target via skip link; Tab continues to the page navigator") so U1 does not add a second tab stop that traps keyboard users.

### Nit

- **n1.** Skip link, when focused, overlaps the toolbar at x 532, y 20. Give it a spot above the toolbar or push the chrome down 44 pt while focused. (route-to-U1)
- **n2.** At 200 % *font-size* (not zoom) the editor toolbar pushes More off-screen at 1180 (right 1211). Real zoom shrinks the CSS viewport and the width classes cope, so not a defect; U1 should still test at 200 % zoom at 744 and 1024 (D3 recommendation 12). Library, settings and sync are clean at 200 %.
- **n3.** Badge-card thumbnails put text over ruled-paper lines and dot patterns; give the caption a solid chip. (route-to-U1)
- **n4.** `states.html` uses "Syncing..." (three dots) while the ruling and §8 use the ellipsis character; `library.html`, `sync.html` and `states.html` each carry several `<h1>`s because they are boards (8, 6, 6): fine for a mock, but the shipped screen has one. State it in README "Mockup-only artefacts".
- **n5.** `docs/notes/D2f.md` is unreliable as an index: its issue-mapping table is numbered against a different list (its "7" is skip links, its "14" is the Trash toast) and it quotes `ia.md` §8 keys that do not exist (`state.cantSave`, `state.storageFull`, `state.tabReload`, `state.resumeRecording`, `sync.savedLocal`, `sync.backedUp`, `sync.mergeTitle`; the real keys are `state.cantSaveTitle`, `state.storageFullTitle`, `sync.savedOnIpad`, `sync.backedUpAt`, `sync.accountMergeTitle`, ...). Correct it or ignore it; do not use it for traceability.
- **n6.** Specimen/tokens docs still say "CRDT" (`specimen/index.html`), "Okabe-Ito", "Colorblind": developer-facing, never shipped. HTML comments in `library.html:917` mention CRDT (invisible).
- **n7.** Onboarding welcome at 390: the toolbar illustration and "3 of 5 done" pill extend past the viewport (clipped by an ancestor, `scrollWidth` 390); present on baseline too.

## 4. R1-R13 verdict table

| Ruling | Verdict | Evidence / remaining |
|---|---|---|
| R1 Sync/save vocabulary (`off/syncing/synced/offline/reconnect/error`, precedence, chips) | PASS | Strings match the ruling in ia §2/§4.1, components §5.1, screens 01/02/08/11, states.html, sync.html and the editor/library chips; "reconnect, never error"; off shows no chip. Copy drift only in m1 |
| R2 (a-n) Missing states | PASS with gaps | a-n present in ia, specs and mockups. Gaps: c "Update NotEnoughNotes to sync this notebook" has no mockup (doc only); j (first-run restore) copy is correct (`Restore from Google Drive`); k is a doc-only toast (fine); n recognition progress has no board tile (the board shows model download only). All under m1 |
| R3 Compact/narrow editor | PASS at 320-743 | Toolbar sweep: 320-360 Back, Pen, Eraser, Lasso, Undo, More; 375-413 + Highlighter; 414-506 + Redo with an 8 pt Undo/Redo gap (holds at every width); 507+ sync icon; 560+ Highlighter; 640+ Previous tool. Sync icon/dot present. See m2 and F1 above 860 |
| R4 Library header | PASS with polish | Lockup + title + Sort/View/Select at all widths, sync icon at every width; 375 title elides (m6) |
| R5 ARIA and structure | PASS | Radial `menu`/`menuitem`; tree/treeitem; radiogroup; skip links; named toolbars; axe 0 critical on all 560 cases. Canvas not a Tab stop (m8); notebook card not openable in the mockup (m4) |
| R6 Label in name | PASS | Names: "Synced, sync details", "3 of 8, page navigator", "Reconnect Google Drive"; `<bdi>` present |
| R7 Reduced transparency / contrast more | PASS | `@media` and `data-` hooks present; under both modes no `backdrop-filter` and no translucent surface remains except the scrim; axe 0 in all modes; HC shots look right |
| R8 Plain language | PASS with residue | m7 |
| R9 Contrast | PASS | contrast.py 294/294; one axe hit on a decorative dark thumbnail (m3) |
| R10 Targets and honest gate | PASS | 0 targets < 44 pt across my 560 cases (inputs included) |
| R11 Toasts and timing | PASS (spec) | >= 8 s, pause on hover/focus in components.md:109 and 01-library:86; "Back to page" is in the specs only; behaviour is not testable in static mockups (unverified, see section 7) |
| R12 Handedness and palm safety | PASS | One rule in components, screens/02, screens/11, D2.md; `data-pen-active` + `nen-palm-guarded` in kit.js and mockups; left-handed shot re-shot without the annotation card and the page pill sits bottom-right |
| R13 Minor/nit bundle | PASS with residue | See the table below |

## 5. D3 issue-by-issue (D3.md numbering)

| # | Sev | Verdict | Note |
|---|---|---|---|
| 1 | Major | RESOLVED | One state set, one copy per state, precedence documented (m1 for drift) |
| 2 | Major | RESOLVED, gaps | Account merge, Drive full, can't-save, storage full, read-only, tab reload, resume recording, missing blobs all have states; c/n gaps in R2 |
| 3 | Major | RESOLVED (320-743) | Sync + title kept; Redo on the bar from 414; Highlighter/Lasso not reachable at 320 (m2); wider-band clipping is F1 |
| 4 | Major | RESOLVED | Lockup and sync at every width; compact title elision (m6) |
| 5 | Major | RESOLVED | axe clean; roles correct |
| 6 | Major | RESOLVED | Names begin with the visible text |
| 7 | Major | RESOLVED | CSS present and exercised in both modes |
| 8 | Major | RESOLVED, residue | Yjs/CRDT/5xx/Quota gone from user screens except Settings credits and "offline-first" (m7) |
| 9 | Major | RESOLVED | Three fails fixed; one new decorative dark thumbnail hit (m3) |
| 10 | Major | RESOLVED | All interactive >= 44 pt; the gate is honest now |
| 11 | Major | RESOLVED (spec) | >= 8 s, pause on hover/focus; static mockup cannot prove behaviour |
| 12 | Major | RESOLVED | Contradiction removed; screens/02, screens/11, D2.md and components agree; shot re-shot |
| 13 | Minor | RESOLVED | "Switch back to previous tool" name and tooltip |
| 14 | Minor | RESOLVED | Help -> Gestures & shortcuts in library and editor More; three one-time tips specified |
| 15 | Minor | RESOLVED (spec) | One-tap equivalents specified |
| 16 | Minor | RESOLVED | "Recovered from this iPad" vocabulary aligned to ADRs |
| 17 | Minor | RESOLVED | Version history split: On this iPad / On Google Drive, "Restore as copy" |
| 18 | Minor | RESOLVED | `.nen` / `.nenbackup` vocabulary fixed in ia.md |
| 19 | Minor | RESOLVED | Glossary added to ia §7 |
| 20 | Minor | PARTIAL | Strings added to §8 but not all strings in screens/mockups come from §8 (m1) |
| 21 | Minor | RESOLVED (spot-check) | Eraser/highlighter naming consistent in the specs I read |
| 22 | Minor | RESOLVED | Non-writing-side placement and palm guard |
| 23 | Minor | RESOLVED (spot-check) | Popover sizing reduced in the compact shots I viewed |
| 24 | Minor | PARTIAL | Compact More sheet has Zoom/Find now, but is missing the hidden tools (m2) |
| 25 | Minor | RESOLVED | Skip links, landmarks, one `main`, named toolbars; board pages carry several `h1` (n4) |
| 26 | Minor | RESOLVED | rem-based; 200 % clean except editor font-only scaling (n2) |
| 27 | Minor | RESOLVED | RTL: 0 axe, no overflow; logical properties used (flip of directional icons spot-checked) |
| 28 | Minor | RESOLVED | No monospace folder path, no "1-hour" jargon on the popover |
| 29 | Nit | RESOLVED | Section references corrected in the design docs (n5: D2f's own note is unreliable) |
| 30 | Nit | RESOLVED | D2 note and spec agree on the points I checked |
| 31 | Nit | RESOLVED | Shared toolbar between `editor.html` and `sync.html` |
| 32 | Nit | RESOLVED | `kit.js:99` sets `data-width` |
| 33 | Nit | RESOLVED | Trash button labelled |
| 34 | Nit | RESOLVED | Small-states board exists (but see F2) |
| 35 | Nit | RESOLVED (spot-check) | Stroke weight unified in shared icons |
| 36 | Nit | RESOLVED | Faux traffic lights are `aria-hidden`; listed as mockup-only in README |

Mockup artefacts: 1 traffic lights = `aria-hidden` and documented (RESOLVED); 2 page header text drawn in the page = the only remaining hit in `editor.html` is "Lecture 14 · 12:44" (line 1415), which I read as the audio player's recording label, not page content (not confirmed visually); 3 reflowing page text at 320 = RESOLVED (no reflow, `D2-editor-writing-dark-320x820`); 4 left-handed annotation = removed; 5 "Yjs CRDT" sample content = removed from library/states (settings credits remain, m7); 6 sync.html toolbar = shared; 7 mono chips/Okabe/Btm/FAVORITES = gone from mockups (0 hits; specimen docs keep "Okabe-Ito"); 8 `[data-hit]` gate = replaced by the all-interactive gate; 9 canvas percentage = honest table (section 2); 10 "Pressure detected" success = gone (0 hits).

Evidence level for the table: issues 1-12 were re-tested with my own probes or direct inspection. Issues 13-19, 28, 30, 33 and 36 were confirmed by reading the specs and grepping the design files (RESOLVED means present and consistent in the docs; I did not exercise them in a browser). Those marked "spot-check" were looked at in a few shots only.

## 6. Do-before-U1 checklist

1. F1: choose the 860-1179 toolbar band and update ia §2, components table, screens/02, kit.js, README, shoot_d2 (add 1024 and 1133 shots) plus a real clipping gate.
2. F2: fix the 320 overflow in library search / small-states and add the two 320 shots.
3. m1: one pass to align storage-full, delete-folder, resume, quarantine and Drive Trash strings; §8 first.
4. m2: list the hidden tools in the compact More sheet.
5. Route the rest (m3-m8, nits) into the U1 notes as written.

## 7. Unverified (cannot be checked from static mockups on this machine)

- Real iPad with Apple Pencil: palm guard timing, pen/touch lockout, hover.
- Real WebKit/Safari media-query behaviour for `prefers-reduced-transparency` and `prefers-contrast: more` (verified through the data-attribute hooks and Chromium; WebKit run covered only 7 shots).
- VoiceOver announcements and rotor order (checked ARIA structure and names only); live-region wording.
- Toast >= 8 s and pause-on-hover/focus behaviour (static mockups).
- Real browser zoom at 200 % on the iPad (I scaled font-size and checked layout, not zoom).
- Contrast of translucent surfaces over arbitrary user ink.

## 8. Method note

Counts above come from my own runs: probe3 (axe + layout over 560 cases), probe4/5 (toolbar and clipping sweeps, 320-1420), probe6 (overflow culprits, baseline comparison), `contrast.py`, `shoot_d2.py`, `axe_d2f.py`, and visual review of the shots. Baseline comparisons used a `git archive` of dfa38e9. Nothing in either worktree was edited.
