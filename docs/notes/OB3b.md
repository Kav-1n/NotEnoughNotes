# OB3b — Wave-3b Owner Blocks (2026-12-07)

## Outcome

Merged `Kav-1n/b9-library` (`4ed123a`, B9 Library) into `Kav-1n/owner-blocks` without conflicts, then added **53 empty
marked owner blocks** across 11 shared source files for wave-3b builders (`B1p`, `B3x`, `B6`, `B7`, `B8`, `B9b`,
`B10`, `B11v`, `B13`) and updated 2 unit test files (`device.test.ts`, `services.test.tsx`).

Icons `crop` (`Crop`), `square` (`Square`), and `pencil-line` (`PencilLine`) from `lucide-react@1.88.0` (ISC) were
already present in `src/ui/icons/Icon.tsx` and tested in `src/ui/icons/Icon.test.tsx` (added in U1 P5 commit
`9e6c713`), so no icon edits were required. Similarly, `src/ui/strings/en.ts` already contained empty regions for all
eight UI wave-3b tasks (`B3x`, `B6`, `B7`, `B8`, `B9b`, `B10`, `B11v`, `B13`).

## Added owner blocks (task -> file -> marker -> enclosing symbol)

| Task | File | Marker | Enclosing symbol | Source ruling / spec |
|---|---|---|---|---|
| B3x | `src/app/editor/installs.ts` | `// region B3x` | `installEditor` | `B3x.md` Allowed paths |
| B3x | `src/engine/types.ts` | `// region B3x` | `EngineStrings` | `B3x.md` Allowed paths, item 16 |
| B3x | `src/app/editor/engineStrings.ts` | `// region B3x` | `engineStrings` | `B3x.md` Allowed paths, item 16 |
| B3x | `src/app/editor/toolbarItems.ts` | `// region B3x` | `slots` | `B3x.md` Allowed paths ("row and More mapping") |
| B3x | `src/app/editor/toolbarItems.ts` | `// region B3x` | `extra` | `B3x.md` Allowed paths, items 8 & 15 |
| B3x | `src/app/services/device/keys.ts` | `// region B3x` | `DEVICE_KEY_SPECS` | `B3x.md` Allowed paths, items 7 & 10 |
| B3x | `src/test/services.ts` | `// region B3x` | `TestDeviceSettingValueMap` | Mirror of `keys.ts` (`_build-common.md`) |
| B3x | `src/test/services.ts` | `// region B3x` | `TEST_DEVICE_RULES` | Mirror of `keys.ts` (`_build-common.md`) |
| B3x | `src/engine/types.ts` | `// region B3x` | `DeviceSettings` | `B3x.md` Allowed paths |
| B3x | `src/app/editor/deviceSettingsAdapter.ts` | `// region B3x` | `createEngineDeviceSettings` | `B3x.md` Allowed paths |
| B6 | `src/app/compose.ts` | `// region B6` | `compose` (step 4) | `B6.md` Allowed paths; `rulings-B6-B8.md` S5, I2 |
| B6 | `src/app/editor/installs.ts` | `// region B6` | `installEditor` | `B6.md` Allowed paths; `rulings-B6-B8.md` S5, I2 |
| B6 | `src/app/editor/toolbarItems.ts` | `// region B6` | `slots` | `B6.md` Allowed paths; `rulings-B6-B8.md` S5, I2 |
| B6 | `src/app/editor/toolbarItems.ts` | `// region B6` | `extra` | `rulings-B6-B8.md` S5 |
| B7 | `src/app/editor/installs.ts` | `// region B7` | `installEditor` | `server-handoff.md` §5 item 5 (unruled spec -> all 7 + SlotMap) |
| B7 | `src/engine/types.ts` | `// region B7` | `EngineStrings` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/editor/engineStrings.ts` | `// region B7` | `engineStrings` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/editor/toolbarItems.ts` | `// region B7` | `slots` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/editor/toolbarItems.ts` | `// region B7` | `extra` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/services/types.ts` | `// region B7` | `AppServices` | `server-handoff.md` §5 item 5 |
| B7 | `src/test/services.ts` | `// region B7` | `TestServices` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/services/device/keys.ts` | `// region B7` | `DEVICE_KEY_SPECS` | `server-handoff.md` §5 item 5 |
| B7 | `src/test/services.ts` | `// region B7` | `TestDeviceSettingValueMap` | Mirror of `keys.ts` (`_build-common.md`) |
| B7 | `src/test/services.ts` | `// region B7` | `TEST_DEVICE_RULES` | Mirror of `keys.ts` (`_build-common.md`) |
| B7 | `src/engine/types.ts` | `// region B7` | `DeviceSettings` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/editor/deviceSettingsAdapter.ts` | `// region B7` | `createEngineDeviceSettings` | `server-handoff.md` §5 item 5 |
| B7 | `src/app/compose.ts` | `// region B7` | `compose` (step 4) | `server-handoff.md` §5 item 5 |
| B7 | `src/app/slots/index.tsx` | `// region B7` | `SlotMap` | Unruled spec -> SlotMap |
| B8 | `src/app/compose.ts` | `// region B8` | `compose` (step 4) | `B8.md` Allowed paths; `rulings-B6-B8.md` S5, A13 |
| B8 | `src/app/compose.ts` | `// region B8 step6` | `compose` (step 6) | `B8.md` Allowed paths; `rulings-B6-B8.md` A13 |
| B8 | `src/app/editor/installs.ts` | `// region B8` | `installEditor` | `B8.md` Allowed paths; `rulings-B6-B8.md` S5, A13 |
| B8 | `src/app/editor/toolbarItems.ts` | `// region B8` | `slots` | `B8.md` Allowed paths; `rulings-B6-B8.md` S5, A13 |
| B8 | `src/app/editor/toolbarItems.ts` | `// region B8` | `extra` | `B8.md` Allowed paths; `rulings-B6-B8.md` S5, A9, A13 |
| B8 | `src/test/services.ts` | `// region B8` | `TEST_DEVICE_RULES` | Mirror of existing `keys.ts` B8 block (`audio.playbackRate`) |
| B10 | `src/app/editor/installs.ts` | `// region B10` | `installEditor` | `server-handoff.md` §5 item 5 (unruled spec -> all 7 + SlotMap) |
| B10 | `src/engine/types.ts` | `// region B10` | `EngineStrings` | `server-handoff.md` §5 item 5 |
| B10 | `src/app/editor/engineStrings.ts` | `// region B10` | `engineStrings` | `server-handoff.md` §5 item 5 |
| B10 | `src/app/editor/toolbarItems.ts` | `// region B10` | `slots` | `server-handoff.md` §5 item 5 |
| B10 | `src/app/editor/toolbarItems.ts` | `// region B10` | `extra` | `server-handoff.md` §5 item 5 |
| B10 | `src/app/services/types.ts` | `// region B10` | `AppServices` | `server-handoff.md` §5 item 5 |
| B10 | `src/test/services.ts` | `// region B10` | `TestServices` | `server-handoff.md` §5 item 5 |
| B10 | `src/test/services.ts` | `// region B10` | `TEST_DEVICE_RULES` | Mirror of existing `keys.ts` B10 block |
| B10 | `src/engine/types.ts` | `// region B10` | `DeviceSettings` | `server-handoff.md` §5 item 5 |
| B10 | `src/app/editor/deviceSettingsAdapter.ts` | `// region B10` | `createEngineDeviceSettings` | `server-handoff.md` §5 item 5 |
| B10 | `src/app/compose.ts` | `// region B10` | `compose` (step 4) | `server-handoff.md` §5 item 5 |
| B10 | `src/app/slots/index.tsx` | `// region B10` | `SlotMap` | Unruled spec -> SlotMap |
| B13 | `src/app/slots/index.tsx` | `// region B13` | `SlotMap` | `B13.md` R5, Allowed paths |
| B13 | `src/model/seed.ts` | `// region B13 ids` | module top-level | `B13.md` R2, Allowed paths |
| B13 | `src/model/seed.ts` | `// region B13 reserved` | `RESERVED_CLIENT_IDS` | `B13.md` R2, Allowed paths |
| B13 | `src/app/compose.ts` | `// region B13 theme` | `compose` (before `bindThemeToDocument`) | `B13.md` R4, §12 |
| B13 | `src/app/compose.ts` | `// region B13 onboarding` | `compose` (after step-6 seams) | `B13.md` R4, §12 |
| B13 | `src/app/compose.ts` | `// region B13 screen` | `compose` (beside `registerScreen`) | `B13.md` R4, §12 |
| B13 | `src/test/services.ts` | `// region B13` | `TEST_DEVICE_RULES` | Mirror of existing `keys.ts` B13 block |

## Pre-existing blocks (verified present, left untouched)

- `src/ui/strings/en.ts`: `B3x`, `B6`, `B7`, `B8`, `B9b`, `B10`, `B11v`, `B13` already exist and are checked by
  `src/ui/strings/strings.test.ts`.
- `src/app/services/types.ts` (`AppServices`) and `src/test/services.ts` (`TestServices`): `B8` already exists.
- `src/app/services/device/keys.ts` (`DEVICE_KEY_SPECS`) and `src/test/services.ts` (`TestDeviceSettingValueMap`):
  `B8`, `B10`, `B13` already exist.
- `src/app/editor/mountEngine.ts`: `recordingClock: undefined, // B8` already exists (B1b seam 5).
- `src/ui/icons/Icon.tsx` and `src/ui/icons/Icon.test.tsx`: `crop`, `square`, and `pencil-line` (`lucide-react@1.88.0`,
  ISC) already exist from U1 P5 (`9e6c713`).

## Skipped items and reasons

- **B1p (all shared files):** `B1p.md` is pure `src/ink/**` with no UI, editor, service, or string edits.
- **B3x named exceptions 1–5 (`src/engine/tools/pen.ts`, `settings.ts`, `prefs.ts`, `eraser.ts`, `src/app/editor/tools/ui/`, B3s tap/lasso files):** builder-owned named exceptions; B3 and B3s are also not merged on this base.
- **B8 `src/model/notebook.ts` and `src/model/notebook.test.ts` (`rename` exception, A10):** builder-owned named
  exception, not listed in `rulings-B6-B8.md` S5.
- **B9b `src/model/library.ts`, `src/model/index.ts`, `src/model/accessors.test.ts`, `src/app/library/Sidebar.tsx`,
  `src/app/library/index.tsx` (R3) and `src/app/router/*` (R1):** `B9b.md` R3 explicitly states B9b writes its own
  fenced blocks in these files, and only `en.ts` is coordinator-pre-created.
- **B11v `src/sync/**` and `src/app/sync/**`:** builder-owned hooks (V11) AND neither B11 nor B11w is merged on this
  base (files do not exist yet).
- **B11v `src/features/export/index.ts`, `src/storage/blobGc.ts`, `src/storage/purge.ts`, `src/storage/index.ts`,
  `docs/KNOWN_ISSUES.md`:** builder-owned blocks and named exceptions (V2, V5, V7).
- **B13 `src/app/editor/installs.ts`:** explicitly excluded by `B13.md` R4 ("no `installs.ts` block").
- **B13 `src/app/services/boot.tsx` (R1) and `index.html` (R6):** builder-owned single marked lines (`boot.tsx` already
  has the `(loadSeed absent until B13)` comment).

## Ambiguities resolved

1. **`src/app/editor/toolbarItems.ts` had no prior regions and has two tables (`slots` and `extra`):** added empty
   `// region <T>` blocks for `B3x`, `B6`, `B7`, `B8`, `B10` at the end of both `slots` and `extra`. Left B1b's
   existing entries (`image: 'image.insert'`, `record: 'audio.record'`) untouched so there is zero runtime change; note
   for B6/B8 builders that `image` and `record` keys already appear earlier in `slots`.
2. **`src/app/compose.ts` placement for B8 (two steps) and B13 (three lines):** added `// region B8` at step 4 and
   `// region B8 step6` directly under the existing `// Seam [B8]: step 6 — AudioService` comment (preserving all
   existing seam strings checked by `services.test.tsx`). Added `// region B13 theme` immediately before
   `bindThemeToDocument`, `// region B13 onboarding` after the step-6 seams (where `services` is in scope), and
   `// region B13 screen` beside `registerScreen('editor', ...)`.
3. **`src/test/services.ts` `TEST_DEVICE_RULES`:** added empty regions for `B3x`, `B7`, `B8`, `B10`, `B13` after
   `// endregion B14` so wave-3b builders adding device keys do not collide in `TEST_DEVICE_RULES` when maintaining
   `AppServices` <-> `TestServices` mutual assignability.
4. **`src/model/seed.ts` `RESERVED_CLIENT_IDS`:** changed `new Set<number>()` to `new Set<number>([ ... ])` containing
   only `// region B13 reserved` … `// endregion B13 reserved` (still size 0 at runtime; passes `primitives.test.ts`).

## Checks

All checks run after `. scripts/env.sh` with `npm ci` complete:

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`: **PASS** (Prettier, ESLint `--cache`,
  all 4 `tsc` projects, 35/35 affected test files / 289 tests passed).
- `timeout 900 npm run typecheck`: **PASS** (all 4 TypeScript projects passed).
- `timeout 900 npm run lint`: **PASS** (`eslint . --max-warnings 0`).
- `timeout 900 npm run format:check`: **PASS** (`prettier --check .`).
- `timeout 1200 npx vitest run src/ui/icons src/ui/strings src/app/services src/app/slots src/app/editor src/model/primitives.test.ts --maxWorkers=2`:
  **PASS** (10/10 test files, 62/62 tests passed in 5.51s).
- `timeout 900 npm run build`: **PASS** (built in 1.29s; PWA SW generated, 226 precache entries).
