# B13-review — Independent review of task B13

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-neon (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is the date in your brief. Review as the
student who opens the app for the first time on a new iPad, and again on a second device and after a reload, who
learns by writing in the Welcome notebook, dismisses every hint without losing a stroke, switches to dark mode in a dim
lecture hall, and changes a setting expecting it to work now, and as the engineer who will maintain it. B13 owns the
first-run experience and Settings: the Welcome notebook and exercises (`ONB-1`), contextual tips (`ONB-2`), themes and
defaults (`SET-1`), About and licences (`SET-2`), and the Settings screen with its `SettingsSlot` contract, across
`src/app/settings/**` and `src/app/onboarding/**`. First-run safety and settings that really change behaviour come
first.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/b13-settings` (branch
  `Kav-1n/b13-settings`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5892` for B13), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters (the theme hint and metas, Test Pad touch), under `nice -n 10`.

## Hard rules

- **Read-only** except one file: `docs/notes/B13-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): B13 review`.
- Probe scripts go in `/tmp/nen-b13r/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary test files inside the worktree (name them `src/app/settings/__probe__*.test.tsx` and
  `src/app/onboarding/__probe__*.test.tsx`), run them with `npx vitest run <file>`, and delete them immediately.
  Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B13.md` (the contract, including "Coordinator rulings (2026-12-07)" `R1`..`R13`) and
   the author's note `docs/notes/B13.md`.
3. The sections the spec names: PRD §5.13 (`TOOL-2`), §5.14 (`GEST-3`), §5.15 (`ONB-1`, `ONB-2`), §5.16 (`SET-1`,
   `SET-2`), §5.17, §7.3; ADR-0003 §9 and `prefs.defaults`; ADR-0006; ARCHITECTURE §2, §5 (step 4: seed rows), §6, §8,
   §10, §12 (SettingsSlot), §13 and `docs/notes/A4x.md`; `U1.md` (router, slots, theme, toasts), `B2w.md`
   (`DeviceSettings`, `loadSeed`, `requestPersistence`), `B4.md`, `B9.md` (`restoreTrashedNotebook`,
   `notebookDefaults`), `B11w.md` §7, `B12.md`, `B14.md`; `10-onboarding.md`, `11-settings.md`, `12-help-splash.md`,
   `components.md` (GestureTestPad), `tokens.md` (themes), `ia.md` §8. Accepted ADRs and rulings are binding.
4. The diff. Read every changed file, tests included.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/B13.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical), and record it. If it is
   missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `R1`..`R13`, the three
   `// B13` lines in `src/app/compose.ts` (R4), the line in `src/app/services/boot.tsx` (R1), the marked blocks
   (`src/app/services/device/keys.ts`, `src/ui/strings/en.ts`, `src/app/slots/index.tsx`, `src/model/seed.ts` blocks
   `// region B13 ids` and `// region B13 reserved`), `public/theme-hint.js` and its `index.html` line (R6), and every
   listed test in `B13.md`: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:**
   - the Welcome notebook created twice (two devices, a reload, a failed seed retried, sync pulling the seed from
     another device) or the seed marking a document dirty, `local` or `userEdit` (ARCH §5 step 4, D9, ADR-0003 §4, R1);
   - an exercise, a tip, the overlay or the progress pill that blocks, delays or swallows a stroke, or a tip shown
     mid-stroke, while recording or in Focus mode (`ONB-2`);
   - a setting that does not persist across reload, does not take effect live, or writes a default into a synced or
     device key it should not (`defaults never written`, `prefs.defaults` shape, R3);
   - a theme flash on first paint (R6), a wrong `theme-color`, or a contrast failure in light or dark;
   - a licence list that misses a production dependency or is hand-edited (`SET-2`, R8);
   - an import of unmerged wave-3b code (R13), or `data-contrast`, `installs.ts`, `check-deps.ts` or `ci.ts` edited;
   - edits outside the allowed paths and marked blocks, or a package added to `package.json`.
4. **Focus for B13.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Welcome notebook and seed (`ONB-1`, R1, R2, §10):**
     - `loadSeed` default-exports one `SeedBundle` built by `buildSeedBundle`; it builds byte-identically twice and the
       checksum constant in the test matches; origin is `seed`, rows are `local: false` and `userEdit: false`, never
       dirty for push (ARCH §5 step 4, D9);
     - apply is idempotent: boot twice, reload mid-boot, and apply with the `meta['seed.<id>']` marker present, and the
       result is one Welcome notebook with unchanged bytes; only a clean first run seeds (§10.1), and a boot with the
       marker present does not;
     - two devices that both boot clean and then sync end with **one** Welcome notebook (same `WELCOME_NOTEBOOK_ID`,
       reserved seed client id; `isReservedClientId` true; no user-origin write may use it); a device where the user has
       trashed or purged Welcome does not get it back from a reload, and a new device shows it in Trash (or not at all
       when purged) after its first sync, with R15's unit test present;
     - a seed failure reports `storage.seedFailed`, starts unseeded and leaves the Library empty state working;
     - the constants live only in the `// region B13 ids` and `// region B13 reserved` blocks, and
       `WELCOME_NOTEBOOK_ID` is accepted by `parseDocId`;
     - content has zero lorem, strings only from `ia.md` §8 or proposed keys with `// src:`, the text boxes use B5's
       `buildTextContent` and the strokes B1a's `encodeStroke` written with `setStroke(id, bytes, SEED_ORIGIN)`.
   - **Reopen Welcome (`reopenWelcome`, R7, §10.4):** test the four paths in order: live `WELCOME_NOTEBOOK_ID` opens it;
     trashed goes through `restoreTrashedNotebook` then opens; a live id in `onboarding.welcomeCopies` opens the newest;
     otherwise a fresh copy with new ids and origin `local` is built and recorded, dead ids dropped. A purged
     `WELCOME_NOTEBOOK_ID` is never re-created. Reopening twice does not make two copies; `onboarding.progress` carries
     across copies; the Help row calls it and navigates.
   - **Exercises and overlay (§11.1–11.3, `ONB-1`):**
     - the overlay renders only on `WELCOME_NOTEBOOK_ID` or an id in `onboarding.welcomeCopies`, never on a normal
       notebook; the pill and **Skip & start writing** are clear of the 72×44 window controls and 20 pt edges and
       mirror for left-handed;
     - the overlay is pointer-transparent over the page: a stroke begun over or under the pill, the zones or the list
       is still committed (probe with synthetic pointer events through the real engine if the harness allows); the
       overlay adds no pointer or touch listener that calls `preventDefault` on the canvas;
     - detection is event-driven with no polling: write (non-zero pressure only for the pressure line), `undo2`,
       `redo3`, `scribbleErase`, `holdShape` from `subscribeGestureEvents`, and pinch zoom only after the scale changes
       by at least 25 % inside the zoom zone; each completion writes `onboarding.progress`, announces politely and
       survives a reload; a duplicate event does not double count;
     - the parity buttons (**Try Undo** `ex2TryUndo`, **Zoom in** `ex5ZoomBtn`, the erase and snap equivalents or their
       shortcut hints) run the registered actions, are focusable, at least 44×44 pt and reachable by Tab from the
       editor chrome; the exercise list is a labelled `<ol>` in the pill's disclosure panel; the strokes' DOM mirror is
       `aria-hidden`;
     - Skip sets `onboarding.completed`, navigates to `#/` and survives reload; finishing five exercises shows a calm
       line, never a modal; in read-only the overlay does not write a document.
   - **Tips (`ONB-2`, §11.4):** `createTipScheduler` shows a tip only if `tips.enabled`, `idle.isIdle()` (no contact for
     150 ms, no unsaved status, no editable focus, no busy blocker), not in Focus
     (`actions.get('view.focusToggle')?.checked?.(ctx)`), and the id is absent from `tips.shown`; probe each gate alone
     and the exact 150 ms boundary with a fake clock; a non-idle moment defers with `whenIdle` and never fires
     mid-stroke or with B8's recording blocker busy (use a fake blocker; B13 must not import B8); at most one tip per
     session start and one at a time (FIFO); each of the six triggers (`tipUndo` after 3 taps, `tipShortcuts`,
     `tipFingerDraw`, `tipRadial`, `tipFocus`, `tipPreviousTool`) fires once and writes `tips.shown`; turning
     `tips.enabled` off stops all tips live; B12's `registerTipDispatcher` receives the scheduler's `show`; no tip uses
     a modal or a per-tip "Don't show again".
   - **Settings contract and persistence (`SET-1`, §1, §3, §12):**
     - every setting persists across a reload and takes effect live without one: theme, reduce transparency, tips
       switch, `settings.lastSection`, and the new-notebook defaults (B9's `notebookDefaults(services)` and Quick note
       read them); each key in the `// region B13` block of `keys.ts` is validated on read, falls back to its default on
       an invalid value, and never writes a default;
     - `prefs.defaults` holds exactly `NotebookDefaults` (`{ size: { w, h }, template, paper }`, no `pageSize` key, no
       preset id stored; Custom stores numbers; R3); `parseNewNotebookDefaults` yields the same value as B9's reader for
       an invalid size, a missing template and an unknown paper; a read-only accessor disables the rows; two devices
       editing defaults concurrently converge;
     - `#/settings` redirects to the last section else `general`; an invalid section falls back to General; Recognition
       is hidden from the list and the route until a fill exists and appears live when one registers; section changes
       replace the hash (back goes out of Settings, not through every section); exactly one `<h1>`; `Done` and the
       stack back behave per U1 §9; Settings opens as a sheet at width ≥ 744 pt and a stack below.
   - **`SettingsSlot` contract (R5, §2):** `SlotMap` declares the eight `'settings.*'` slots with props
     `Record<string, never>`; `SETTINGS_SLOTS` is typed against `SlotName`; each pane renders its slot **after** the
     built-in cards; `hasSettingsFill(section)` is `useSlotFills(slot).length > 0`; a fill registered from outside
     (a test fill with `registerSlotFill`) appears, orders by `order`, a throwing fill is isolated by U1's boundary and
     does not break the pane; unregistering removes it live; the primitives' importers respect the lint folder table
     and the note lists which folders.
   - **Themes (`SET-1`, R6, §3.1):**
     - System, Light and Dark: `data-theme`, `data-reduce-transparency` and both `theme-color` metas are right after
       each change and after a reload; a `prefers-color-scheme` change re-applies only while the theme is `system`;
     - `hydrateTheme` runs before `bindThemeToDocument` (the check named after the ARCH id in the test title);
       `persistTheme` mirrors light or dark into `localStorage['nen.themeHint']` and removes it for `system`; the device
       key stays the source of truth and `hydrateTheme` re-syncs a stale hint;
     - `public/theme-hint.js` is a classic same-origin script (no inline script, CSP `script-src 'self'`), runs from
       `<head>` after the `theme-color` metas and before the splash `<style>`, and does nothing on a throwing
       `localStorage` or an unknown value; `check-dist`, `check-bundle` and the service-worker precache include it;
     - the `[SET-1]` E2E with the OS light and the app dark records that `data-theme` is never `light` and the splash
       never paints light (run on WebKit too);
     - measure contrast for text, icons, chips, the meter, the progress pill, the exercise states and the licence rows
       in **light, dark and system-dark** against WCAG 2.2 AA (4.5:1 text, 3:1 non-text); light text accent is
       `#7151B8`, never `#9373D1` on `#F8F7FC`; success and warning states are never colour-only; B13 never sets
       `data-contrast`.
   - **Licences and About (`SET-2`, R8, R9, R14, §9):**
     - `SET-2` is met by the whole screen (R14): check the mount points of Sync (B11w's section), the Storage rows (§8),
       `settings.recognition` (hidden while empty; a missing B10 fill is not a B13 defect) and About;
     - run `npm run gen:licenses` into a scratch copy and diff against the checked-in `licenses.json`: identical, under
       200 KB, each distinct licence text stored once and referenced by key;
     - cross-check the list against `package-lock.json` yourself: every non-dev package (transitive included) is present
       with the same version, dev-only packages are absent, and the entries from `scripts/licence-exceptions.json` and
       vendored code (perfect-freehand) are present; delete one entry in a scratch copy and `licenses.test.ts` fails
       with "run npm run gen:licenses"; bump a version and it fails too;
     - the viewer loads `licenses.json` through a literal `import()`, searches by name, shows name, version, SPDX and
       the full text in an expandable row, rows are `role="list"` items at least 44 pt, and no link opens silently;
     - About shows the 64×64 icon, **NotEnoughNotes**, **Made by Kav1n** and the version from `__NEN_APP_VERSION__`
       through `src/app/settings/version.ts`; `package.json` is never imported into the bundle and `VITE_APP_VERSION` is
       unused; `scripts/ci.ts` and `scripts/check-deps.ts` are untouched; the generator uses `node:fs` only.
   - **Sections that only mount (R13, §4–8):** Pencil composes only the four exports in the stated order, each in its
     own card, and adds no device key; Gestures mounts B12's section and `GestureTestPad`, which writes to no document,
     and shows keyboard and button equivalents beside the display-only chips (R10); Toolbar mounts B3's presets and
     B5's `TextToolOptions` in `Suspense` with the `Text defaults` skeleton; Sync mounts `SyncSettingsSection` first and
     calls `registerSyncSettingsLink` once, unregistering on dispose; the Local storage card shows usage with
     `role="meter"` (never colour-only), a **Protected** or **May be cleared** badge, and **Request protection** with
     granted and denied paths; **Check for updates** writes the four results in a polite live region, not a toast;
     Help runs B12's `help.shortcuts` action and invents no What's new or Privacy row; B13 renders no Backups row.
   - **Scope and strings (R4, R11, R13):** exactly three `// B13` lines in `compose.ts` and one in `boot.tsx`; the
     `main.tsx` file is untouched; no import of B1p, B3x, B6, B7, B8, B9b, B10 or B11v code (grep the imports); every
     user-visible string comes from the catalog and each new key has a `// src:` comment; the hold-delay slider is
     400–1200 ms (R11); no lorem; section modules are lazy with literal `import()` paths and the Settings chunk stays
     inside the `check-bundle` budget.
   - **Accessibility and layout:**
     - axe clean in light and dark themes at `320`, `507`, `1024` and `1366 pt` on every section, the onboarding
       overlay, the Test Pad and the licences viewer, plus `744 pt` where the sheet and the stack switch;
     - all targets `>= 44×44 pt` (rows at least 52 pt), VoiceOver names from the string catalog, a keyboard-only run
       completes every exercise except freehand writing, focus moves into the Settings layer and returns on close;
     - zero horizontal overflow at 320 pt (the `@layout` test) in portrait and landscape;
     - no package added to `package.json` other than the one `"gen:licenses"` script line.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B13-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The CI result you took, with the head it ran on.
- A **probe table**: property -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**. A duplicated Welcome notebook, a blocked or lost stroke, or a setting that
  silently fails to persist is at least major.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad behaviour always is: Apple Pencil and multi-finger
  gestures, the Safari theme-color bar, standalone install, VoiceOver). Wave-3b content is not verified here.

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
