# D2f — Design fixes from the D3 review

You are a **senior product designer and accessibility engineer** finishing the design of **NotEnoughNotes**
("Made by Kav1n"), an iPad note-taking PWA built around Apple Pencil handwriting, with Google Drive sync.
**UI/UX quality is the project's highest priority.** D1 (design system) and D2 (IA, 12 screen specs, HTML mockups,
42 shots) are accepted; an independent reviewer (D3, other model family) rated them 7.5/10, FIX NEEDED, in
`docs/notes/D3.md`. Your job is to apply the D3 findings exactly as the coordinator ruled below, so U1 (UI kit and
app shell) can build pixel for pixel from the design. Today is 2026-12-06 (iPadOS 27.2).

## Where you are
- You have **your own worktree and branch** (created for you from the coordinator's branch
  `Kav1n/feat-notenoughnotes-ipad-app`). Commit there with clear messages (`docs(design): …`). Do not merge, rebase
  onto other branches, push, or create remotes.
- **Allowed paths:** `docs/design/**` (ia.md, components.md, tokens.json, tokens.md, iconography.md, README.md,
  screens/*.md, mockups/**, specimen/**, tools/**, shots/**, brand/glyphs only if an icon change needs it),
  `docs/notes/D2.md` (only to fix the wrong references and mismatches in D3 issues 29–30), and your note
  `docs/notes/D2f.md`. Nothing else: no ADR, PRD, ARCHITECTURE or AGENTS edits (propose changes in your note), no
  `src/**`, no `scripts/**`, no package files, no coordinator files (STATUS, TASKS, CHECKPOINTS, MODEL_ROUTING).
- Tools: Python 3.12 + Python Playwright (Chromium and WebKit in `%LOCALAPPDATA%\ms-playwright`). axe-core is at
  `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b0-scaffold\node_modules\axe-core\axe.min.js` — **read-only**,
  inject it with `page.add_script_tag(path=...)`; never modify the b0-scaffold worktree. Scratch files go to
  `$env:TEMP\nen-d2f\`, never into the repo.
- Windows PowerShell 5.1: no `&&`/`||` (use `;`), no heredocs, no POSIX tools.
- No logins, no deploys, no network fetches from the mockups. Never use ChatGPT, Codex or GitHub Copilot.

## Read (in this order)
1. `AGENTS.md`; `docs/design/reference/visual-direction.png` (binding: mood, palette, header lockup
   "NotEnoughNotes" + small muted "Made by Kav1n").
2. **`docs/notes/D3.md` in full — it is your work list.** Then `docs/notes/D2.md`.
3. All of `docs/design/` (README, tokens.md/json, components.md, iconography.md, ia.md, screens/*.md, mockups,
   tools/shoot_d2.py, tools/contrast.py).
4. Contracts: `docs/adr/0004-drive-sync-and-auth.md` §4 and §7 (quarantine), §10 (deletion, recovery, account
   binding), §11 (versions), §12 (error classes), §13.1 (sign-in, Reconnect), §14 (status and UI contract);
   `docs/adr/0003-document-model-storage-history.md` §8 (read-only newer schema) and §10 (trash, versions, backups);
   `docs/adr/0006-input-gestures-platform-bridge.md` §2 (palm thresholds), §6 (width classes, safe areas), §9
   (accessibility), §10 (settings); `docs/ARCHITECTURE.md` §8 (status model); `docs/PRD.md` §5 for the feature IDs a
   screen serves, §6 gestures, §7.3 accessibility, §8 branding.

## Coordinator rulings (binding)
Apply every D3 issue (1–36) and the "Mockup artefacts" list. Where a ruling below differs from D3's suggested fix,
the ruling wins. UI copy is **US English** ("color", "favorite"). The word **"sync" is reserved for Google Drive**.

**R1 — Sync vocabulary (D3 1, 28).** `ia.md` §4 gets the ADR-0004 §14 table: `off | syncing | synced | offline |
reconnect | error`, each with trigger, indicator per width class, action, and announcement, plus the precedence line
`error > reconnect > offline > syncing > synced`. One string per state:
- `off`: no chip anywhere in the editor; Settings → Sync shows "Sync is off" with a **Turn on sync** button.
- `syncing` "Syncing…"; `synced` "Synced"; `offline` "Offline · {count} changes saved on this iPad" (plural forms per
  ARCHITECTURE §6.9; plain "Offline" when nothing is pending); `reconnect` "Reconnect Google Drive" (quiet chip, never
  a modal; tap runs sign-in; writing never blocked); `error` "Sync needs attention" (popover lists each problem with
  its action).
- `error` triggers are only: sync folder trashed or deleted, Google Drive full, app update needed, quarantined files
  not tied to one notebook, failures for > 30 min. 5xx, 429, rate limits, network errors and timeouts are retried
  silently. A revoked, expired or non-renewable token is `reconnect`, never `error`.
- Quarantined files and read-only newer-schema notebooks tied to one notebook are **notebook badges** (R2c) plus a
  problem row in the popover — not a global error (coordinator clarification of ADR-0004 §14).
- Announcements: transitions to `error`, `reconnect` and `offline`, and every undo/redo, go through the app's single
  **polite** live region; `syncing` flicker is not announced. D3's "`error` via `alert`" is rejected.
- **"Saved"** = committed on this iPad; **"Backed up"** = confirmed on Google Drive. Define both once in the ia.md §7
  glossary and never mix them (popover: "All changes saved on this iPad" / "Backed up to Google Drive {time}").
- Popover (ADR-0004 §14): account, last backup time, pending changes and files, current activity, problems with
  actions, **Sync now**. Primary actions are 44 pt filled buttons, never text links.

**R2 — Missing states (D3 2, 34).** Add each as a numbered state in the right screen spec and on the states board,
with trigger, copy, action, VoiceOver announcement and string keys:
a. Account binding (ADR-0004 §10), title verbatim "Merge this iPad's notes into {email}'s Google Drive?",
   *Merge* / *Cancel*, one accurate body line (nothing is deleted; Cancel keeps sync off).
b. "Your Google Drive is full" problem (retried every 30 min): body "Your notes stay safe on this iPad." and action
   **Manage Google Drive storage**. Distinct from the iPad **Storage full** sheet (R2l).
c. Per-notebook badges on library cards and list rows (plus the existing editor banner): read-only newer schema
   "Update NotEnoughNotes to edit this notebook"; newer sync format "Update NotEnoughNotes to sync this notebook";
   quarantined file (copy must match ADR-0004 §4/§7: what happened, that nothing was lost, what to do).
   Badges use text + icon, never color alone.
d. One-time toast "{title} was moved to Trash on another device" with **Restore**.
e. Banner "NotEnoughNotes was updated in another tab" with **Reload**; stays until reload.
f. Non-modal **Resume recording** banner after an interrupted recording.
g. Missing-blob placeholders for images and PDF pages: "Downloading…", "Available when online",
   "Not uploaded yet from {device}".
h. Recovered content as library items "Recovered {title}", "Recovered notebook", "Recovered recording – {date}",
   with one one-time label and **one** button label (D3 16).
i. Settings → Sync: the `off` state, the signed-in state, and sign-out confirmation stating consequences
   ("Your notes stay on this iPad. Sync stops until you sign in again.").
j. First run / empty library: a secondary entry to the existing SYNC-2 sign-in for people who already have notes in
   Google Drive (not a new feature, just the entry point).
k. Trash: single-item **Delete now** confirmation; restore copy for "restored to its folder" and "restored to
   Library because its folder was deleted"; the trash row button shows visible text "Delete now" at ≥ 744 (D3 33).
l. **Can't save** banner with **Export notebook** (after 2 s of save errors; writing stays possible) and the
   **Storage full** sheet with guidance (user data is never deleted to make room) — ARCHITECTURE §8.
m. Missing `drive.file` grant: "NotEnoughNotes needs access to its own Drive folder" with **Try again**
   (ADR-0004 §13.1).
n. Small states: search indexing, delete-folder confirmation, rename dialog, empty multi-select, tag editor,
   handwriting-model download (its own card, not inside "Import error") and recognition progress.

**R3 — Editor at narrow widths (D3 3, 15, 24).** Width classes are **compact 320–506, medium 507–743, regular
744–1023, expanded 1024–1365, wide ≥ 1366** (ADR-0006 §6); use these names everywhere.
- Sync indicator whenever signed in: text chip at ≥ 860 (as now); an icon-only 44×44 status button at 507–859 (a
  distinct icon shape per state, accessible name starting with the state text, e.g. "Synced, sync details"); at
  compact, no chip — the More button gets a badge for `reconnect` and `error`, and the first row of the More sheet
  shows the current state with its action. `off` and `syncing` never badge.
- Below 860 the notebook title appears as the header of the More sheet/popover.
- Redo is visible from 507 up, with an **8 pt gap** between Undo and Redo.
- Compact row by priority, filled left to right as width allows (every target ≥ 44×44, none in the 20 pt band or the
  top-left 72×44 zone): **Back, Pen, Eraser, Undo, More** (always) → Lasso → Highlighter → Redo. Report the exact row
  at 320, 375, 414 and 506 in your note. **Previous tool** moves to the top of More at compact (X key and Pencil
  double-tap are unaffected); D3's "move it to long-press" is rejected.
- One-tap **add page** at ≥ 744 (in or beside the page pill at 744–1023).
- Zoom stepper in the page-pill popover as well as in More.
- Compact More sheet: medium detent ≈ 45% of height (expandable), grouped **Tools / Page / Share**, with Zoom and Find
  rows; no "FAVORITES PRESETS" (use "Favorite presets"), no abbreviations ("Bottom", not "Btm").

**R4 — Library header (D3 4).** Compact header: `[sidebar toggle] [title, truncating] [… (Sort, View, Select)]
[New]`; the title is "All notebooks" or the folder name. The lockup "NotEnoughNotes" + muted "Made by Kav1n" is on
the library root at **every** width; at compact it is a 2-line lockup above the title row that collapses on scroll.
When signed in, the library header shows the sync indicator at every width (icon-only at compact). The brand stays
hidden in the editor (PRD §8).

**R5 — ARIA and structure (D3 5, 25).** In mockups and in components.md / each screen spec's accessibility notes:
radial = `menu` with `menuitem`s (roving focus); folder tree = `tree`/`treeitem` with `aria-expanded`,
`aria-level`, `aria-selected` (or a plain list of buttons); paper/template choices = `radiogroup`/`radio`;
decorative elements `aria-hidden`; informative ones get a correct role; no nested interactive controls; no roles on
the wrong elements. One `main` and one `h1` per screen (visually hidden is fine); a **skip link** visible on focus
("Skip to page" in the editor, "Skip to notebooks" in the library); floating bars are `role="toolbar"` with a name;
the canvas has a focus stop.

**R6 — Label in name (D3 6).** Add to components.md: *the accessible name begins with the visible text.* The page
pill shows "3 of 8" (name "3 of 8, page navigator"); the status chip "Synced" (name "Synced, sync details"); the
reconnect chip "Reconnect Google Drive". Wrap numerals in `<bdi>`.

**R7 — Reduced transparency and increased contrast (D3 7).** In kit.css and tokens.md: `@media
(prefers-reduced-transparency: reduce)` **and** a root `[data-reduce-transparency]` attribute (the PRD's in-app
"Reduce transparency" toggle — the reliable path, since WebKit support for the media query is unverified) both switch
every translucent surface to its opaque tinted fallback with no `backdrop-filter`. `@media (prefers-contrast: more)`
and a root `[data-contrast="more"]` hook (for the platform bridge; there is no in-app contrast toggle) give 2 px ink
borders, text on solid surfaces and a stronger focus ring. tokens.md lists the opaque fallback of every translucent
token. Add URL params to the mockups to force both modes for shots.

**R8 — Plain language (D3 8, 28).** Remove every piece of implementation jargon from user-facing text and sample
content: Yjs, CRDT, 5xx, 429, QuotaExceeded, "stroke logs", `sync/v1/`, monospace folder paths, "1-hour web
sign-in", One Euro, Okabe-Ito, "Protected (Persistent)", mono "Aa" theme chips, dev badges such as `role="alert"`,
"Local-First", "Never mid-stroke", "Orphan Re-link", "Newer App", "Zero Silent Data Loss". Library names appear only
in Settings → About → Open-source credits. Use D3's replacements where they read well ("Pen smoothing",
"Color-blind safe palette", "Light" / "Dark"). Storage protection uses the PRD SET-2 words **Protected** /
**May be cleared** with a one-line accurate explanation (check ADR-0001 and `docs/research/web-pencil-platform.md`
on what Safari clears and when; mark anything unverified). The audio playback pill must not use the word "sync".

**R9 — Contrast (D3 9).** Fix the three failures (warning text on warning tint, danger text on danger tint, PDF slide
badge in dark) and the onboarding decorative nodes (fix or `aria-hidden`). Extend `contrast.py` to test every
text-on-tint pair of every status color in light and dark, the slide badge, and any new pair you introduce: text
≥ 4.5:1 (≥ 3:1 only for large text), non-text UI ≥ 3:1. Keep tokens.json, tokens.md, `specimen/tokens.css` and
kit.css consistent. List every token change in your note (old → new value, contrast before → after) — the
coordinator regenerates `src/design/tokens.css` from tokens.json later.

**R10 — Targets and an honest gate (D3 10).** All inputs `min-height: 44px`. Change `shoot_d2.py` so the target,
20 pt edge-band and 72×44 checks cover **every visible interactive element** (`button, a[href], input, select,
textarea, summary, [role=button], [role=menuitem], [role=radio], [role=tab], [role=switch], [role=checkbox],
[role=treeitem], [tabindex]:not([tabindex="-1"])`), not just `[data-hit]`; inline links in running text are the
only allowed exception and must be listed. Compute canvas % as the viewport minus the union of every visible element
whose computed `position` is fixed, absolute or sticky and that is not part of the page/canvas itself — not
self-tagged `[data-chrome]` boxes. Canvas % applies to resting writing states only (writing, docks, left-handed,
focus, PDF, audio bar). Thresholds: ≥ 90% at regular and wider, ≥ 95% in Focus Mode; compact and medium are
reported honestly with a target of ≥ 85%. Report real numbers even when they are lower than D2's.

**R11 — Toasts and timing (D3 11).** Toasts with an action stay ≥ 8 s, pause while hovered or focused (including
VoiceOver focus), and every toast action has a permanent equivalent elsewhere (Undo button, Trash → Restore, …), so
a toast is never the only path. D3's "Recent activity" list and "Longer message times" setting are rejected. The
"Back to page" pill has no timeout; it goes away on the next navigation.

**R12 — Handedness and palm safety (D3 12, 22).** One rule: the page pill, the Focus exit puck and the audio controls
sit in the bottom corner on the **non-writing side** — bottom-left for right-handed (the default), bottom-right for
left-handed (P1 device setting, default right, ADR-0006 §10). Popovers open toward the non-writing side when there is
room. The toolbar dock (Top/Bottom/Left/Right) stays the user's choice. No onboarding question (rejected: keeps
onboarding short; Handedness is P1). Make screens/02 §3.2, screens/11 and D2.md §4 item 3 say exactly this; re-shoot
the left-handed shot without the annotation card. Specify a **palm guard** in components.md and screens/02: chrome
ignores touch activations while a pen contact is active and during the post-pen touch lockout (ADR-0006 §2), keyed
off a root attribute (for example `data-pen-active`) that the input layer sets; audio controls need a deliberate tap.

**R13 — Minor and nit fixes (D3 13–21, 23, 26, 27, 29–36).**
- Previous tool: name and tooltip "Switch back to previous tool".
- Onboarding step 1 accepts any stroke ("Pen strokes work ✓"); the pressure line shows only when pressure is
  detected. Help → **Gestures & shortcuts** in the library overflow menu and in the editor's More. Spec three
  one-time tips (radial palette, Focus Mode, Previous tool), each shown once on first relevant use, for B13.
- Version history (P1) has two sections: **On this iPad** (ADR-0003 §10 retention) and **On Google Drive**
  (ADR-0004 §11 retention); restore is always "Restore as copy".
- `.nen` = "NotEnoughNotes notebook (.nen)"; `.nenbackup` = "Library backup (.nenbackup)"; "backup" is never used for
  a single notebook.
- Glossary in ia.md §7: Notebook (never "Note" in headers: "All notebooks"), Page, Google Drive (first mention on a
  screen) then Drive, "Last edited", "Recent", Saved vs Backed up, Trash.
- Every string used on any screen or mockup is in ia.md §8 (no inline literals). Remove **Lock/Unlock** and **Alt
  Text** from the lasso menu (no PRD feature); list them as proposals in your note.
- Eraser and highlighter options use the string-table copy; one width scale (pt) with a live preview for all tools.
- Popovers anchor to their trigger, max height 60% of the viewport, scroll inside; no pin (D3's pin is rejected).
- All type in `rem`; at ≥ 150% text size the sidebar becomes an overlay, the lockup wraps to two lines, chevrons use
  `margin-inline-start`.
- CSS logical properties in kit.css; directional icons (Back chevron) flip under `:dir(rtl)`; page content keeps its
  LTR coordinate space. No further RTL work in P0.
- kit.js sets `data-width` (compact/medium/regular/expanded/wide) on the root; new or changed width rules key off it
  (existing media queries may stay).
- sync.html uses the same toolbar as editor.html (one shared builder in kit.js).
- Icon stroke weight per iconography.md everywhere (library cards included).
- Faux traffic lights stay only as a mockup frame: `aria-hidden`, marked mockup-only, and README says U1 never ships
  them. Same for the other D3 "Mockup artefacts" items 8–9.
- Remove from the mockups: the app-like page header text drawn inside the page (sample content must look like the
  user's own notes), typed text that reflows at narrow widths (the page scales uniformly), "Per-page Yjs CRDT docs"
  sample content, dev badges, "Pressure detected ✓".
- Fix the D2.md references (ia.md is §4 States, §5 A11y, §6 Motion, §7 Voice, §8 Strings) and the two mismatches in
  D3 issue 30 (the specs are right).

Do not add features beyond the PRD. If a ruling seems to contradict an ADR or the PRD, follow the ADR/PRD, record the
conflict in your note, and ask the coordinator (`orca orchestration ask`) if it blocks you.

## Shots
Re-shoot every shot whose screen changed, keeping file names. Add new shots (light unless stated; pick the width that
shows the state best and combine small states on board shots where sensible): sync indicator at 590 (icon) and 375
(More badge + More sheet first row); compact library root (lockup + header) and compact library inside a folder at
375; reduced transparency — editor and library, light and dark; increased contrast — editor and library, light and
dark; library at 200% text size at 1180 and 744; account-merge dialog; Drive full problem; per-notebook badges in the
library grid; moved-to-Trash toast; another-tab reload banner; Resume recording banner; missing-blob placeholders;
recovered item; Settings → Sync off and sign-out confirmation; first-run empty library with the sign-in entry; Trash
Delete-now confirmation; Can't save banner; Storage full sheet; the R2n small states; compact More sheet at its medium
detent. Each PNG < 400 KB; total of all D2/D2f shots ≤ 22 MB (update the script's limit).

## Verify (all must pass; paste the summaries in your note)
1. `python docs/design/tools/contrast.py` → 100% pass, including the new tint pairs.
2. `python docs/design/tools/shoot_d2.py` with the stricter gate → every shot passes; WebKit cross-checks pass; zero
   network requests; zero horizontal overflow; honest canvas % table.
3. New `docs/design/tools/axe_d2f.py`: runs axe-core (tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa) on every
   mockup state in the shot table, light and dark → **zero critical and zero serious** violations; moderate/minor
   listed with a reason. It takes the axe path from an environment variable `AXE_PATH`, defaulting to the b0-scaffold
   path above.
4. Look at every new and changed shot yourself; fix anything that looks wrong, cramped or inconsistent.
5. `git diff --stat <base>..HEAD` touches only allowed paths.

## Hand-off
Write `docs/notes/D2f.md`: outcome; a table **D3 issue # → resolution (or ruling) → files → evidence (shot names,
spec sections)**; the compact toolbar rows (R3); token changes (R9); strings added/changed (count + keys); gate,
contrast and axe summaries; proposals (ADR/PRD changes, Lock/Unlock, Alt Text, anything else); open issues and what
stays unverified until a real iPad; final commit hash. Commit everything on your branch, then send `worker_done`
with a short summary (verdict on each R-ruling, gate numbers, commit hash).
