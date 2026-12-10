# Task Note — HF8 (Contact size helper line)

- **Date:** 2026-12-10
- **Branch:** `Kav-1n/ipad-hotfix-8` (base `4323cc33`)
- **Outcome:** Done. Added the owner-approved helper line directly under the **Contact size** slider in **Settings › Gestures › Palm rejection (advanced)**, wired to the range input via `aria-describedby`, with unit, copy-drift, layout/contrast, axe, fail-first, and mutant checks all passing. No engine files were touched.

## Files changed

- `src/ui/strings/en.ts`: added `settings.palmContactSizeHint` right after `settings.palmContactSize` with the exact owner-approved copy and `// src:` comment citing Kavin's 2026-12-10 approval and ADR-0006 §2 (HF4d pen window).
- `src/ui/primitives/Slider.tsx`: added optional `describedBy?: string | undefined` prop, forwarded to `<input aria-describedby={describedBy} />` (omitted when undefined; no other primitive change).
- `src/app/keyboard/settingsRows.ts`: added optional `hint?: StringKeyWithoutParams` to `PalmSlider`, set only for `palm.contactSizePt`.
- `src/app/keyboard/SettingsRows.tsx`: added optional `hint?: string | undefined` to `SliderRow`, rendered below `<Slider>` in the same row using `styles.sub` and linked to `<Slider describedBy={hintId} />`; wired `PalmSliderRow` to pass `slider.hint`. The other 7 palm sliders render identically to before.
- `src/ui/primitives/primitives.test.tsx`: added unit coverage verifying `Slider` omits `aria-describedby` without `describedBy` and sets it when provided.
- `src/app/keyboard/SettingsRows.test.tsx`: added unit tests verifying Contact size renders the verbatim helper line linked by `aria-describedby`, the other 7 palm sliders have neither a hint nor `aria-describedby`, and a copy-drift check against `INPUT_CONFIG.contactSizePt.max` (`112`) and `INPUT_CONFIG.penWindowMs.value` (`1500`).
- `e2e/hf8-contact-hint.spec.ts`: added E2E test verifying visibility, verbatim text, `aria-describedby` linkage, absence on the other 7 sliders, axe cleanliness in light and dark themes, WCAG AA contrast (>= 4.5:1), and clean wrapping with no clipping or overlap at 1180×820, 820×1180, and 320×820 Split View at default and 200% root text size.
- `docs/notes/HF8.md`: this hand-off note.

## Commands and results

- **Fail-first on `4323cc33`** (in `/tmp/hf8-verify/base`, removed after verification):
  - `npx vitest run src/app/keyboard/SettingsRows.test.tsx src/ui/primitives/primitives.test.tsx --maxWorkers=2` → **FAILED** as expected (3 failed / 26 passed: missing `aria-describedby` on `Slider`, missing hint and unregistered `settings.palmContactSizeHint` on `4323cc33`).
  - `E2E_PORT=5957 nice -n 10 npx playwright test e2e/hf8-contact-hint.spec.ts --project=chromium-landscape --workers=1` → **FAILED** as expected (`aria-describedby` was `null`).
- **Mutant checks** (in `/tmp/hf8-verify/base`, removed after verification):
  - Mutant A (dropped `aria-describedby={describedBy}` from `Slider.tsx`) → **FAILED** both `primitives.test.tsx` and `SettingsRows.test.tsx`.
  - Mutant B (changed `112 pt` to `110 pt` in `en.ts`) → **FAILED** both the verbatim and copy-drift tests in `SettingsRows.test.tsx`.
- **Static checks & unit tests** (directly under `nice -n 10`):
  - `npm run typecheck` → **PASS** (all 4 TypeScript projects).
  - `npm run lint` → **PASS** (0 warnings, 0 errors).
  - `npm run format:check` → **PASS**.
  - `npx vitest run src/app/keyboard src/ui --maxWorkers=2` → **PASS** (24 files, 340 tests).
- **Build & bundle check**:
  - `npm run build` + `npm run check:bundle` → **PASS** (Initial JS 193.8 KB <= 200.0 KB, Editor 229.3 KB <= 250.0 KB, Precache 9.96 MB <= 12.00 MB).
  - Settings chunk deltas vs `4323cc33`:
    - `assets/SettingsRows-*.js`: 9,169 B → 9,333 B (**+164 B raw**, 2,700 B → 2,744 B, **+44 B gzip**)
    - `assets/settingsRows-*.js`: 1,105 B → 1,141 B (**+36 B raw**, 466 B → 476 B, **+10 B gzip**)
    - `assets/SettingsRows-*.css`: 3,188 B → 3,188 B (**0 B**)
    - `assets/settings-*.js` (`src/app/settings/index.tsx`): 15,278 B → 15,278 B (**0 B raw**, 5,187 B → 5,185 B, **-2 B gzip**)
    - `assets/index-*.js` (contains `en.ts` + `Slider.tsx`): 580.72 kB → 581.07 kB (~**+350 B raw**, 180.52 kB → 180.64 kB, ~**+120 B gzip**)
- **E2E** (`npm run build:e2e`, `E2E_PORT=5957`, `--workers=2`, under `nice -n 10`):
  - `e2e/hf8-contact-hint.spec.ts` on `chromium-landscape` → **1 passed** (5.6s)
  - `e2e/hf8-contact-hint.spec.ts` on `webkit-landscape` → **1 passed** (9.0s)
  - `e2e/hf8-contact-hint.spec.ts` on `webkit-portrait` → **1 passed** (8.2s)
  - `e2e/b13/settings.spec.ts` on `chromium-landscape` → **9 passed** (26.0s)
  - `e2e/b13/settings.spec.ts` on `webkit-landscape` → **9 passed** (46.3s)
  - `e2e/b13/settings.spec.ts` on `webkit-portrait` → **9 passed** (42.6s)

## Screenshots (`.shots/HF8/`, WebKit DPR 2, all < 200 KB)

- `.shots/HF8/webkit-landscape-light-landscape.png` (67 KB) — 1180×820 light theme, open Palm rejection disclosure showing Contact size slider and helper line.
- `.shots/HF8/webkit-landscape-dark-portrait.png` (87 KB) — 820×1180 dark theme, open Palm rejection disclosure showing Contact size slider, helper line, and Pen lockout below.
- `.shots/HF8/webkit-landscape-split-320-200pct.png` (168 KB) — 320×820 Split View at 200% text size, showing clean line wrapping with no clipping or overlap.

## Decisions

- **Reused `styles.sub` without CSS changes:** `.row` is already `display: flex; flex-wrap: wrap` with `gap: var(--space-2) var(--space-3)` and `.slider` is `flex: 1 1 100%`, so placing `<span id={hintId} className={styles.sub}>` after `<Slider>` wraps it onto its own full-width line below the slider with zero CSS additions. Contrast of `--text-secondary` against `--bg-surface` is ~7.5:1 in light (`#4e545c` on `#fcfcfc`) and ~8.4:1 in dark (`#b8bbc4` on `#202025`), well above the 4.5:1 AA floor.
- **Dedicated E2E spec (`e2e/hf8-contact-hint.spec.ts`):** keeps HF8 checks isolated from `e2e/b13/settings.spec.ts` while still running both specs across Chromium and WebKit.

## Open issues

- None for HF8. (Pre-existing unrelated observation: at 320 pt width + 200% root font size, the mobile Settings top bar title and `SegmentedControl` rows elsewhere on the Gestures pane widen the document by ~100 px; our Palm rejection disclosure card and Contact size row themselves stay inside 320 pt with zero horizontal overflow.)

## Owner retest steps (iPad, finger only)

Perform the same check in both the **Home Screen web app** and a **Safari tab**:

1. Open NotEnoughNotes on the iPad (no Apple Pencil needed; finger only).
2. Tap the **Settings** gear icon (bottom-left of the Library sidebar, or top toolbar inside a notebook).
3. Tap **Gestures** in the Settings sidebar (or list in narrow Split View).
4. Scroll down to the **Advanced** section and tap **Palm rejection (advanced)** to expand it.
5. Under the **Contact size** slider (`88 pt` by default), confirm this exact helper line appears cleanly wrapped with no overlap or cutoff:
   > Touches wider than this count as your resting hand while Apple Pencil is on or near the screen, for 1.5 seconds after it lifts, and always when One-finger drag is set to Draw. At other times, flat fingers up to 112 pt can still scroll and zoom, but never tap, select or edit.
6. Confirm the other 7 sliders below it (**Pen lockout** through **Draw-mode handover**) have no extra helper text.
7. Rotate between landscape and portrait, and check both **Light** and **Dark** appearance (Settings › General & appearance) to verify readability and contrast.
