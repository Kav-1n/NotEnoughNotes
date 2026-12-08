# Feature task — common rules (U1, B1b, B3–B14; on top of `_build-common.md`)

Read `_build-common.md` first; everything there applies. This file adds the rules for tasks that ship
user-visible behaviour. Your own spec (`docs/task-specs/<ID>.md`) wins where it is more specific.

## Read first (after `_build-common.md`)
1. `docs/ARCHITECTURE.md`: §2 (folder owners), §6 (interface contracts — binding starting signatures), §7 (the
   flows your feature touches), §8 (status model), §10 (where does X go?), §11 (testing map).
2. The PRD features your spec lists (`docs/PRD.md`), including their acceptance criteria. Every P0 criterion is a
   test.
3. Design: `docs/design/README.md`, then `docs/design/ia.md`, the screen specs your spec names
   (`docs/design/screens/NN-*.md`), their mockups (`docs/design/mockups/*.html`, open them in a browser) and the
   matching `docs/design/shots/D2-*.png`. `components.md` and `tokens.md` for anything you build.

## How features plug in
- **Only through the contracts:** registries (`ToolRegistry`, `PageBackgroundRegistry`, `ItemKindRegistry`), the
  `ActionRegistry` and your feature's `install(deps)` (ARCHITECTURE §6.5–§6.7). `app/compose.ts` gets one `install`
  line per feature. The engine never imports a feature; a feature imports another feature only through its
  `index.ts`; features never import `sync` (sync capabilities arrive as functions in `deps`).
- **Contract changes:** you may add members and tighten types inside the module you own. A change another module
  must follow needs a short proposal in your note and the coordinator's OK before you rely on it.
- **Every command is an action** (ADR-0006 §5) with a `title` from the strings catalog. Toolbar buttons, menus,
  the radial palette, gestures, the Pencil and the keymap all invoke the same action.
- **One-tap parity:** every action reachable by a gesture or shortcut also has a visible control (ADR-0006 §9,
  D2 `ia.md`). Nothing is gesture-only or keyboard-only.

## Strings and content
- Every user-facing string lives in `src/ui/strings/en.ts`; reuse D2's wording from `ia.md` where it exists.
- `Intl` for plurals, dates and numbers; no sentences built by concatenation; logical CSS properties.
- No placeholder, lorem or "coming soon" content. Empty states use the D2 copy and artwork.

## Data safety
- Write content only through the model accessors and `DocStore`, with the correct origin (ADR-0003 §4). Never
  touch IndexedDB directly; blobs go through `BlobStore`; rebuildable data goes in the `derived` store.
- Each user operation is **one undo step** via `history.run` (ADR-0003 §7). Read paths never write defaults.
- Storage and sync failures surface through the status model (ARCHITECTURE §8); never swallow an error.

## Performance
- All background work goes through a `lib/scheduler` lane; nothing but the `visible` lane runs while a pen or
  finger is down. Slices stay ≤ 8 ms. Heavy work runs in a worker (`workers/<name>.ts`).
- Load heavy code lazily (dynamic `import()`), so the library chunk stays ≤ 200 KB gz and the editor ≤ 250 KB gz
  (`npm run ci` checks it). Respect the budgets in ADR-0002 §11 and PRD §7.1; measure with the harness where your
  spec asks.
- **Library initial JS per branch (P1, 2026-12-08):** a branch adds at most +1.0 KB gz to the library entry over
  its merge base with integration, unless its spec or a ruling names another number. Compare stage 6's "Initial JS
  (library entry, gzip)" on your head and on `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app` (once P1 is
  merged, `node scripts/bundle-report.ts --base <merge base>` shows what entered and why). Editor-only registrations
  install from `installEditor` (ARCHITECTURE §6 step 4); `compose.ts` and library code import only a feature's
  `boot.ts` (ADR-0002 §2, amended 2026-12-08 by B4-fix) or nothing, and load the rest with `import()`; import
  primitives so unused ones stay out of the entry.

## Design fidelity
- Build from the design system: tokens only (CSS variables from `src/design/tokens.css`), components from
  `src/ui`. If a component you need is missing, add it to `src/ui` following `components.md`, with its own tests.
- Match the D2 mockups for layout, spacing, states and motion. If the mockup is wrong or impossible, do the
  closest compliant thing and explain it in your note with a screenshot.
- Chrome stays minimal, contextual and collapsible; the writing surface comes first. Respect window controls,
  safe areas, the 20 pt edge bands and the width classes (ADR-0006 §6).
- Icons come from Lucide through `src/ui/icons`. A glyph you draw follows the owner icon rule
  (`docs/design/iconography.md` §0): the grid, stroke weight, caps and corner radius of the Lucide icons beside
  it, clean paths, readable at real size in light and dark. Commit its real-size sheet (16, 20 and 24 px; 1x
  and 2x; light and dark; next to its Lucide neighbours) and name it in your note: it goes to Kavin before
  the work merges.

## Tests and evidence
- A **feature → test table** in your note: PRD id → unit test(s) → E2E test(s) → screenshot(s).
- Test titles start with the PRD ids in brackets (`[TEXT-2] …`); every P0 feature has at least one E2E test.
- Accessibility in E2E: axe in light and dark; VoiceOver names for every control (from the catalog); full keyboard
  operation of the chrome; 44×44 pt targets; `prefers-reduced-motion` and `prefers-reduced-transparency` respected;
  announcements go through the app's single polite live region.
- Screenshots in `.shots/<ID>/` (never committed): light and dark at 1180×820 and 820×1180, plus the `@layout`
  widths 320, 507, 1024 and 1366 for every screen or panel you add. **Look at every screenshot yourself** and
  compare it with the D2 mockup before reporting; list them in your note.

## Dependencies
- Only dependencies listed in the ADR-0005 table, at its exact versions. Anything else: propose it in your note
  (licence, size, maintenance, alternatives) and wait for the coordinator.

## Done checklist (copy into your note and tick)
- [ ] PRD acceptance criteria for my features are tests, and they pass
- [ ] Plugged in only through registries, actions and `install(deps)`; no forbidden imports
- [ ] Every gesture- or shortcut-bound action has a visible control
- [ ] All strings in the catalog; no placeholder content
- [ ] Writes through accessors/DocStore with origins; one undo step per operation
- [ ] Background work on scheduler lanes; nothing during contact; lazy loading keeps bundle budgets
- [ ] Light/dark, 320–1366 pt, finger/Pencil/mouse/keyboard checked; screenshots inspected
- [ ] axe clean in both themes; reduced motion and transparency respected
- [ ] Any glyph I drew follows `iconography.md` §0 and its real-size sheet is committed and named in my note
- [ ] `npm run ci` green at the final commit (tail pasted in the note)
