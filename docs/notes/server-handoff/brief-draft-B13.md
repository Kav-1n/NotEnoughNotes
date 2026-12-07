TASK: draft ONE spec: docs/task-specs/B13.md (Settings, onboarding, the Welcome notebook and themes). Wave 3b. B13
builds after B3, B5, B9, B11w and B12 merge. It mounts what other tasks export. It must not need unmerged wave-3b code
(B1p, B3x, B6, B7, B8, B9b, B10, B11v): their Settings content arrives by registration when they merge.

STATUS (overrides older wave facts anywhere): see the common brief below. Use the fixed names given here only after
checking them in the spec or code they come from; where a name differs, the spec or merged code wins and your report
says so.

=== B13 — Settings, onboarding, Welcome notebook, themes ===

HEADER FACTS
- Build agent `gemini-4-neon` (high); reviewer `claude-sonnet-5-5` (high), review file `reviews/B13-review.md`;
  worktree `b13-settings`, a new child branch of Kav1n/feat-notenoughnotes-ipad-app; E2E port 5892.
- Depends on B3, B5, B9, B11w and B12 merged (and so B1a, B1b, B2, B2w, U1, B14). Blocks Q2, V1 and H1; list
  anything else that names B13 as a blocker.

SCOPE (PRD ONB-1 P0, ONB-2 P0, SET-1 P0, SET-2 P0; ARCHITECTURE section 2 `app/settings/**` and `app/onboarding/**`,
section 10 Settings ownership, the SettingsSlot note in section 12, the Welcome-content item in section 13)
- Settings screen and routes: `#/settings/<section>` (B9 links `#/settings/general`, B12 expects
  `#/settings/gestures`), registered through U1's router with a literal import() (B0-fix). Sections and order per
  11-settings. Assemble them from what earlier tasks export, and name each mount:
  - B3 (item 17): `ToolbarPresetsSection`, `HoverPreviewRows`, `WritingHandRows`.
  - B12: `OneFingerDragRowGroup`, `PencilActionRows`, `GestureSettingsSection`, `createTestPadSession` (the
    `GestureTestPad` UI is B13's) and `subscribeGestureEvents`.
  - B5: `TextToolOptions` through `loadTextUi()`.
  - B11w: `SyncSettingsSection` and `registerSyncSettingsLink` (B11w.md section 7).
  - B14: `InstallCoachMark` (B13 mounts it in onboarding and Settings) and the copy for `checkForUpdate()` results.
  - B2w: `DeviceSettings` (your keys.ts owner block), `requestPersistence`, and the storage feeds behind the Local
    storage card (`storage.estimate()`, `storage.persisted()`: Protected or May be cleared).
  - B4: new-notebook defaults (size, template, paper; SET-1). Find what B4 exports or stores; if nothing fits,
    propose the seam "(coordinator: confirm)".
- SettingsSlot: define its contract (ARCHITECTURE section 12 note; A4x) so wave-3b tasks add content without editing
  B13 files: B10's handwriting-model card, B8's Settings and Help audio references (B8.md), B11v's versions and
  backups section, and anything B7 needs. Say which use the slot and which export a named section that B13 mounts
  later in a marked block.
- Appearance (SET-1): System, Light and Dark with the `theme-color` update and AA contrast across reloads, the
  in-app Reduce transparency switch, and (P1) handedness (check whether B3's `WritingHandRows` already covers it).
  Use U1's theme mechanism; name it.
- About (SET-2): "NotEnoughNotes", "Made by Kav1n", version, and an Open-Source Licenses viewer. Say where the
  licence list comes from (generated at build time from the installed packages, or a checked-in file) and who
  keeps it current.
- ONB-1: a clean first run opens the editable "Welcome to NotEnoughNotes" notebook (zero lorem; content from
  10-onboarding and ia.md section 8), seeded through B2w's `loadSeed` at boot steps 3-4, strokes through the B1a
  codec and text through B5's `buildTextContent` (ARCHITECTURE section 13). Five exercises (write, 2- and 3-finger
  undo and redo, scribble-to-erase, hold-to-snap shape, pinch zoom) check off live through B12's
  `subscribeGestureEvents` and engine or B3 events. A persistent "Skip & Start Writing"; reopenable from Settings;
  keyboard and single-pointer parity for every exercise except freehand writing (the WCAG 2.1.1 exception).
- ONB-2: one-time tips through `services.idle` (B14). Never mid-stroke and never while recording: B8 is parallel,
  so use the idle gate's blockers, not B8 code. A Settings switch turns all tips off. B12's fallback toast
  (`onboarding.tipFingerDraw`) gives way when B13 registers its ONB-2 scheduler (B12.md); B12 owns the ⌘/ shortcut
  sheet and B13 the three post-onboarding tips.
- Help: what 12-help-splash gives B13 (B14 owns the splash and the pre-JS shell).
- Strings come only from ia.md section 8; list new keys as proposals for your en.ts block.

READ (in addition to the common brief)
- PRD sections 5.13 (TOOL-2), 5.14 (GEST-3), 5.15, 5.16, 5.17 (install tip), 7.3; ADR-0003 section 9 (device-only
  prefs) and ADR-0006 (the settings and keyboard sections); ARCHITECTURE sections 2, 5 (boot, `loadSeed`), 6, 8,
  10, 12 and 13.
- U1.md (shell, router, slots, theme), B2w.md (`DeviceSettings`, keys.ts blocks, `loadSeed`, `requestPersistence`),
  B3.md item 17, B4.md (defaults), B5.md (B13 lines), B9.md (routes, the sidebar Settings row), B11w.md section 7,
  B12.md (B13 lines, Test Pad, the ONB-2 fallback), B14.md (`InstallCoachMark`, `checkForUpdate`, services.idle),
  B8.md and B10's role in the PRD (what they put in Settings), docs/notes/A4x.md (SettingsSlot).
- Design: 10-onboarding, 11-settings and 12-help-splash (all), components, tokens.md (themes), ia.md section 8;
  mockups/onboarding.html, settings.html, splash.html and shortcuts.html.

B13 is large: up to 340 lines is fine if every line carries weight. Write only docs/task-specs/B13.md. One report
with worker_done, as the common brief says (under 80 lines).

==== COMMON BRIEF ====
