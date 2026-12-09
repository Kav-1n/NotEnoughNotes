# HF6 review: Export ink trace inside the note (hotfix)

Date: 2026-12-09 (UTC). Reviewer: Gemini Neon (Orca task `task_83ffe84f34d5`, dispatch `ctx_35ebe4fe3cc6`).
Branch: `Kav-1n/ipad-hotfix-6` (`68f6943..53e42e5`). Worktree: `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/hf6-trace`. Port 5957.

## Verdict: **PASS**

Zero blockers, zero majors. Ready to merge into `Kav-1n/release-hf4` for the first hotfix release.

## Findings

### H1 — Minor (informational, pre-existing `trace.ts` behavior): `viewport.pageId` reflects the first retained `down` event when switching pages within 60 s

- **Location:** `src/engine/traces/trace.ts:284-288`, `src/engine/traces/trace.ts:338`
- **Evidence:** In our 2-page E2E probe on both `chromium-landscape` and `webkit-landscape`, when events had been recorded on page 1 and the user navigated to page 2 (`?page=<pageIds[1]>`) without clearing the ring, exporting produced `viewport.pageId === pageIds[0]` (the page of the first retained `down` event in the 60 s ring). When the ring was empty on page 2 (or after drawing freshly on page 2), exporting produced `viewport.pageId === pageIds[1]`.
- **Assessment:** Intentional replay semantics (not an HF6 bug; `docs/notes/HF6.md:181-182` accurately describes it as "the viewport at the first returned `down`"). No code change needed; worth keeping in mind if Kavin switches pages within 60 s of touching an earlier page.

### H2 — Nit: Retest step 3 phrasing on the 60 s window

- **Location:** `docs/notes/HF6.md:238`
- **Evidence:** Step 3 says "Within 60 s, and without touching the page again...". As the note itself correctly documents on lines 165–166 (`src/engine/traces/trace.ts:273`), the 60 s window is anchored to the newest canvas event rather than wall-clock time, so avoiding further canvas touches is what preserves the failing moment. The wording is safe and clear for Kavin; no change needed.

## Verification summary

1. **The export is real (E2E + independent probe).**
   - Ran `e2e/hf6-trace-export.spec.ts` on `chromium-landscape` and `webkit-landscape`: **6 passed (24.9 s)**.
   - Ran an independent probe in `/tmp/hf6-review` on both `chromium-landscape` and `webkit-landscape` (**2 passed, 10.8 s**):
     - Pen stroke + 1-finger scroll (`fingerDrag`) + 2-finger pinch (`fingerPinch`) → More → Export ink trace → parsed with `parseTrace`: `viewport.pageId === pageIds[0]`, `events.length === 32`, 3 touch `down` events with `pointerType: 'touch'` and `width`/`height` ≈ 41.7, pen stroke `down` → `move`… → `up`.
     - Export twice in a row (click, then keyboard `Space`): identical `events.length` (32), same `pageId`, `ringSize` unchanged.
     - Page switch to page 2: `pageId` follows page 2 for empty/fresh traces; retains page 1 if page-1 events are still the first retained `down` in the 60 s ring (H1).
2. **Visibility.**
   - `useHudShown` (`src/app/editor/hud/traceExportRow.ts:30-34`) matches `GestureSettingsSection` (`src/app/keyboard/SettingsRows.tsx:365-367`) identically: `useDeviceSetting(device, 'diagnostics.hud') || useSyncExternalStore(subscribeHudForced, isHudForced, isHudForced)`.
   - Uses `moreExtraItems` (persistent `extraItems` path in `MoreMenu.tsx`), so it renders at 1180, 1366+, and 375 compact (`Sheet`).
   - Absent when HUD is off; live-updates without reload when `diagnostics.hud` or `isHudForced()` toggles while the editor is open (verified via ⌥⇧⌘D and `device.set('diagnostics.hud', ...)`).
3. **Download path & WebKit user activation.**
   - `saveTraceFromEditor` (`src/app/editor/hud/traceExportRow.ts:40-44`) calls the exact same `exportTrace(services.bridge, services.clock.now())` → `bridge.saveFile` (`src/platform/web.ts:396-410`) path as Settings (`SettingsRows.tsx:534-540`), with nothing new in the download mechanism.
   - Inside `ContextMenu.tsx:178-182`, `item.onSelect()` runs synchronously inside the native `click` handler; `EditorScreen.tsx:219-223` queues `setMoreOpen(false)` (batched) and synchronously invokes `saveTraceFromEditor(services)` → `anchor.click()` before React unmounts the menu or `useOverlayBehavior` restores focus. WebKit transient user activation is preserved identically to Settings.
4. **Accessibility.**
   - Target ≥ 44 × 44 pt at 1180 and 375 compact.
   - Accessible name equals visible label (`t('settings.diagnosticsExportTrace')`, "Export ink trace").
   - Keyboard operable (`End`, `Enter`, `Space`) via `ContextMenu`; focus restores to the `More options` button when the menu closes via `useOverlayBehavior` / `overlayStack.ts:32-35` (verified on both click and `Space` in Chromium and WebKit).
   - Axe clean with the More menu open at 1180 light/dark and 375 compact light.
5. **Scope, strings & bundle.**
   - Diff `68f6943..53e42e5` touches only the 5 allowed files (`traceExportRow.ts`, `EditorScreen.tsx`, `EditorScreen.test.tsx`, `e2e/hf6-trace-export.spec.ts`, `docs/notes/HF6.md`). No changes to `en.ts`, icons, ADRs, coordinator-owned docs, or gesture/palm/ink code.
   - Verified `npm run build && npm run check:bundle` in `/tmp/hf6-review`: Initial JS 193.6 KB (≤ 200 KB), Editor chunk 226.7 KB (≤ 250 KB; +676 B over base), Precache 9.95 MB / 390 files (≤ 12 MB) — all PASS, matching `docs/notes/HF6.md`.
6. **Tests, fail-first & mutants.**
   - Builder's queued gate (ticket 164, `~/.local/state/NotEnoughNotes/ci-logs/hf6-trace-20261209-215649.log`): exit 0, typecheck + lint clean, Vitest 7 files / 118 tests passed, Playwright 30 passed / 2 expected `@layout` skips.
   - Verified fail-first on `68f6943` `EditorScreen.tsx` in `/tmp/hf6-review`: **3 failed, 11 passed (14)**.
   - Verified 3 mutants in `/tmp/hf6-review` against `src/app/editor/EditorScreen.test.tsx`:
     - Row always hidden (`const moreRows = more;`): **3 failed, 11 passed (14)** — killed.
     - Export not called (`saveTraceFromEditor(services)` removed): **1 failed, 13 passed (14)** — killed.
     - Ring cleared on export (`hudEngine()?.trace.clearRing()` added in `traceExport.ts`): **1 failed, 13 passed (14)** — killed.
7. **Note's answers (item 6 of the brief).**
   - Checked against `src/engine/input/router.ts`, `src/engine/traces/trace.ts`, `src/engine/palm/shield.ts`, `src/engine/core/engine.ts`, and `src/app/editor/EditorScreen.tsx`. All three answers are accurate (ring stays on while menu is open with new touches blocked by chrome `pointerEvents: 'auto'` and active contacts still routed via `onWindowPointer`; finger touches carry `pointerType`, `width`, `height` alongside pen events; trace lacks router routes, palm shield verdicts, edge guard, pen lockout, emitted gestures, post-first-`down` camera history, and raw `TouchEvent`/WebKit `gesture*` streams).
   - Tiny precision note on `docs/notes/HF6.md:180`: for `touch`, the focused text box skip (`router.ts:1014`) applies only when `touchCount() === 0` (the first finger).
8. **Shots (`.shots/HF6/`).**
   - Inspected `webkit-landscape-hf6-more-menu-1180x820-light.png`, `webkit-landscape-hf6-more-menu-1180x820-dark.png`, and `webkit-landscape-hf6-more-menu-375x820-compact-light.png`. The row matches its neighbours in typography, icon alignment, padding, and contrast across all three views.
9. **Merges (`git merge-tree --write-tree`).**
   - `refs/heads/Kav-1n/release-hf4`: **CLEAN** (`6b52c381...`)
   - `refs/heads/Kav-1n/ipad-hotfix-4b`: **CLEAN** (`808a311e...`)
   - `refs/heads/Kav-1n/ipad-hotfix-4a`: **CLEAN** (`a1c27374...`)
   - `refs/heads/Kav-1n/ipad-hotfix-4c`: **CLEAN** (`bc551959...`)
10. **Retest steps.**
    - Clear, plain, accurate 5-step guide for Kavin on iPad (`docs/notes/HF6.md:233-243`).

Temporary copy `/tmp/hf6-review` deleted after verification.
