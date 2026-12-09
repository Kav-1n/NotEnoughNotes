VERDICT: FIX NEEDED

# B10 — Independent Review: Search, Handwriting Recognition and Convert to Text

Reviewer: Antigravity (Gemini 4 Neon, independent of builder Claude Opus 5.5).
Date: 2026-12-08 / 2026-12-09 UTC.
Spec: `docs/task-specs/reviews/B10-review.md` and `docs/task-specs/B10.md` (with rulings `R1`–`R16` and coordinator replies).

## 1. Branch, Base, Composition and Hygiene

- **Head reviewed:** `52d9b02` (`52d9b02958d1b41ea4d9c4ae9a771b69b586e3d9`, `docs(notes): B10 hand-off`) on branch `Kav-1n/b10-search`.
- **Base:** `0eabeb1` (`0eabeb192afd7d17870852904887d2a25a12c4c2`, merge train 7) — matches expected `0eabeb1`.
- **Initial `git status --short`:** clean (empty — no untracked or uncommitted leftovers).
- **Ancestry & merges:** `4447ad2` is an ancestor of `HEAD`. All four merge commits in `0eabeb1..HEAD` have integration commits as their second parents: `ce7898c` (`9a66111`), `877f987` (`d9c854a`), `1ad0d97` (`4447ad2`), `d947338` (`0eabeb1`).
- **Train 9 composition (`git merge-tree --write-tree --name-only Kav1n/train-9-stage HEAD`):** 5 conflicted files (none resolved here; coordinator resolves at train 9 merge):
  - `package.json` (both `fetch:models` and `gen:licenses` stay)
  - `src/app/compose.ts`
  - `src/app/services/device/device.test.ts`
  - `src/app/services/types.ts`
  - `src/features/README.md`
  - Plus the known semantic duplicate `'settings.recognition'` in `src/app/slots/index.tsx` (declared in B10's block per R9 and in B13's block on train 9).
- **String keys added:** **29 new keys** (`18` in `src/ui/strings/en.ts` region B10 + `11` in `src/ui/strings/editor.ts` region B10), plus `3` updated values in `en.ts` (`search.hwrOptInPrompt`, `settings.hwrPrivacyNote`, `settings.hwrDownload` with `{size}` in the same commit `93d0898` as `docs/design/ia.md` §8 per R7). Every new key has a `// src:` comment. Zero tests in B10 narrow or read properties on a `StringKey` / `EditorStringKey` / `keyof typeof en` union (no TS2590 risk).
- **Fresh checkout `npm run ci` without `fetch:models`:** `npm run ci` **would NOT fail** on a fresh checkout without `npm run fetch:models`. `scripts/ci.ts` has no `fetch:models` step; stages 1–6 do not need `public/models/` or `public/ort/`, and in stage 7 (`e2e`), `e2e/b10-search.spec.ts` checks `HAS_MODELS` and skips the 5 model cases with the R6 hint `"Model files are missing: run npm run fetch:models"` while the remaining cases pass. Therefore train 9 CI **must** run `npm run fetch:models` before `npm run ci` if it wants the 5 model cases to execute rather than skip.
- **B7 seam check:** Compared `src/features/search/sources.ts` against `git show Kav-1n/b7-pdf:src/features/pdf/text.ts`. Exact match: `derived` key `['pdfText', blobHash, String(pageIndex)]`, value `{ v: 1, pageIndex, size: { w, h }, items: [{ str, box: { x, y, w, h }, dir, eol }] }`, and `BroadcastChannel('nen-derived')` message `{ type: 'pdfText', blobHash, pageIndex }`.

## 2. Checks Run (Author's Note vs Reviewer's Runs on `52d9b02`)

### Author's note CI record
- Full CI: replaced by train 9 CI (coordinator ruling; not a finding).
- Author reported: `scripts/check-changed.sh -V` (final, 120 files) PASS; `vitest run --coverage` on `9dffc78` (34 files, 390 tests); `npm run build` + `check:bundle` (code head `5201ef1`); Playwright `b10-search.spec.ts` `chromium-landscape` (9 passed before defect 6 + `@layout results` after defect 6), `webkit-landscape` (5 passed, 4 skipped), `webkit-{pro13,1024,split,slim}` `@layout` (12 passed + 4 passed after defect 6); `b3s-selection{,-fix}.spec.ts` (`ad4fd5d`) passed; `fetch:models -- --check` no drift.

### Reviewer's runs on `52d9b02`

| Command | Exit | Tail / Result |
|---|---:|---|
| `timeout 900 npm run typecheck` | 0 | `All 4 TypeScript projects passed.` |
| `timeout 900 npm run lint` | 0 | `eslint . --max-warnings 0` (0 errors, 0 warnings) |
| `timeout 600 npx prettier --check --ignore-unknown <diff files>` | 0 | `All matched files use Prettier code style!` |
| `timeout 1800 npx vitest run --maxWorkers=2 src/features/search src/features/recognition src/app/library src/app/keyboard src/app/services src/app/editor src/ui/strings scripts/fetch-models.test.ts scripts/catalogue-guards.test.ts` | 0 | `Test Files 87 passed (87)`, `Tests 1020 passed (1020)` (66.63s) |
| `timeout 600 npm run fetch:models -- --check` | 0 | `fetch:models: manifest.ts matches the lock` |
| `timeout 900 npm run fetch:models` | 0 | All 6 model files copied `from the cache` (0 downloads); `ready, 83 MB in public/ort/1.31.1/ and public/models/trocr-small-handwritten/02bea33ca09a70e2e2d91140a7e6e1a729606a5b/` |
| `timeout 900 npm run build && npm run check:dist && npm run check:bundle` | 0 | `check:dist passed (289 files checked; CSP verified in index.html)`; Initial JS `185.4 KB`, Editor `175.2 KB`, Precache `5.81 MB` (274 files) — all PASS |
| `timeout 2400 node scripts/bundle-report.ts --base 0eabeb1 --head HEAD --out /tmp/nen-b10r/bundle` | 0 | `Initial JS gzip: 184.6 KB -> 185.4 KB (+0.82 KB real); editor: 163.1 -> 175.2 KB` |
| `timeout 900 npm run build:e2e` | 0 | `precache 296 entries (5985.05 KiB)` |
| `timeout 1800 npx playwright test e2e/b10-search.spec.ts --project chromium-landscape` | 0 | `9 passed (1.5m)` (all 5 model cases ran and passed) |
| `timeout 2400 nice -n 10 npx playwright test e2e/b10-search.spec.ts --project webkit-landscape` | 0 | `5 passed, 4 skipped (2.1m)` (all 5 model cases ran and passed; 4 skipped are the 3 `@layout` + 1 chromium-only case) |
| `timeout 900 npx playwright test e2e/b3s-selection.spec.ts --project chromium-landscape` | 0 | `6 passed (28.2s)` |
| `timeout 900 npx playwright test e2e/b3s-selection-fix.spec.ts --project chromium-landscape` | 0 | `21 passed (1.7m)` |
| `ci-slot.sh` coverage on HEAD snapshot `/tmp/nen-b10r/tree` (`/tmp/nen-b10r/coverage.log`) | 0 | `34 passed (34)`, `398 passed (398)` (74.68s); see Coverage table below |
| `uptime; timeout 1800 nice -n 10 npx vitest bench --run src/features/search/core.bench.ts` | 1 | Ran under server load `56.63, 43.26, 34.83` (both `node (bench)` and `jsdom (bench)`); see Bench table |
| `uptime; timeout 1800 nice -n 10 npx vitest bench --run --project "node (bench)" src/features/recognition/idle.bench.ts` | 0 | `1 passed (12.42s)` at load `44.58, 50.37, 41.14`; asserted p95 `3.78 ms` (`<= 4 ms` PASS) |

### Per-folder coverage (from `/tmp/nen-b10r/coverage.log`, threshold 75 % lines / 65 % branches)

| Folder | Stmts | Branches | Funcs | Lines | Status |
|---|---:|---:|---:|---:|---|
| `src/features/search` | 94.18 % | 85.03 % | 94.70 % | 96.78 % | PASS |
| `src/features/search/ui` | 95.14 % | 90.80 % | 92.72 % | 98.87 % | PASS |
| `src/features/recognition` | 95.97 % | 86.95 % | 94.65 % | 98.16 % | PASS |
| `src/features/recognition/ui` | 98.15 % | 92.94 % | 97.67 % | 100.00 % | PASS |
| **All B10 files** | **95.19 %** | **86.75 %** | **94.70 %** | **97.65 %** | **PASS** |

## 3. Probe Table

| Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|
| Note immutability | Vitest probe: compare `docStore.exportState(pgId)` byte-for-byte before and after idle recognition | Identical bytes | Identical `Uint8Array` | OK |
| Zero requests before opt-in & precache exclusion | `dist/sw.js` scan for `models/` or `ort/`; E2E case 5 on Chromium & WebKit | 0 precache refs; 0 requests | `SW_MODELS_OR_ORT_REFS: []`; E2E case 5 passed on both engines | OK |
| Own origin only & no hub in `src/` or `dist/` | `grep -rn huggingface src/ dist/`; Vitest probe with `https://evil.example/a.bin` in manifest | 0 matches; rejects before `fetch` | 0 matches; `fetchSpy` not called, threw `ModelDownloadError` | OK |
| Corrupt/truncated/404/HTML/dropped download (unit) | Vitest probe on `downloadModel` with flipped byte, 404, 200 HTML, truncated body, network throw | Cache stays empty, throws `ModelDownloadError` | `entries.size === 0` in all 5 cases | OK |
| **SW `CacheFirst` race on 200 HTML failure** | Playwright probe (`context.route` returning `200 text/html` for `encoder_model_quantized.onnx.part0` under controlling SW) | `nen-models` empty after failure and 5s later | `nen-models` still contained `encoder_model_quantized.onnx.part0` (cached by B14's `CacheFirst` route behind B10's back, surviving `deleteUrls`) | **DEFECT (#1, Major)** |
| SW race on Cancel (206 responses) | Playwright probe cancelling mid-download on `part1` with `vite preview` 206 responses; check `nen-models` immediately and after 5s | `nen-models` empty, `recognition.model === null` | `keys: []`, `devKey: null` immediately and after 5s | OK |
| **`device.set` failure after download** | Vitest probe: worker caches model files, then `device.set('recognition.model', …)` rejects with `QuotaExceededError` | Cache cleaned up or state reflects saved files | `state()` became `{ kind: 'error', reason: 'failed' }` ("Nothing was saved.") while `entries.size === 2` remained in `nen-models` | **DEFECT (#2, Minor)** |
| Failing `remove()` does not report success | Vitest probe: `search.clearHandwriting` rejects during `remove()` | Rejects with `REMOVE_INCOMPLETE`, keeps device key | Rejected with `REMOVE_INCOMPLETE`; key kept; state updated to `{ kind: 'off', missing: true }` | OK |
| Model & ORT SHA-256 + part size | Node script hashing all 11 parts and concatenated whole files in `public/` against `scripts/models.lock.json` | All hashes/sizes match, no part > 20 MB | `ALL_SHAS_OK: true`, 11 parts, `82,984,037` B, max part `20,000,000` B | OK |
| R6 skip guard | Playwright probe in `/tmp/nen-b10r/probes` pointing at nonexistent model dir | Skips with `"run npm run fetch:models"`, never fails | Skipped with exact hint | OK |
| `processText` Unicode / CJK / RTL / emoji / 200-char / empty | Vitest probe with `Intl.Segmenter` and `null` fallback on `É`, `ﬁ`, `İstanbul`, `Straße`, `Ὀδυσσεύς`, CJK, Arabic, Hebrew, emoji, 200×`a`, `''` | Total, idempotent, expected normalisations | All passed identically with and without `Intl.Segmenter` | OK |
| Search core semantics | Vitest probe: prefix, fuzzy 4+ only (`cax` vs `physicx`), AND→OR `partial`, `#tag` unknown/known, boosts (title > tag > text), trash/restore | Exact spec behaviour | All assertions passed | OK |
| Malformed seam values (`sources.ts`) | Vitest probe passing `null`, `undefined`, `42`, `'str'`, `{}`, `{ v: 2 }`, `{ v: 1, items: 'no' }` to `parsePdfTextPage` & `parseHwrLine` | Returns `null`, never throws | All returned `null` | OK |
| Web Lock `'nen-index'` | Vitest probe with fake `LockManager`: 2 tabs, follower takeover on release; `locks === undefined` | 1 holder, takeover works; `undefined` → `held === true` (per `B10.md:167`) | Matched `B10.md:167` (`held === true` when `navigator.locks` absent; note review spec prose says "two tabs never both write") | OK |
| Longtask while typing 30 chars in Library search | Playwright `PerformanceObserver` (`longtask`) typing 30 chars at 15 ms delay | No task > 50 ms | `[52, 56, 55, 53]` ms at server load `~44.6` (2–6 ms over 50 ms under heavy shared CPU load; real-iPad timing unverified) | UNVERIFIED (load) |
| Chunk isolation & dist hygiene | `find dist/assets -name '*.wasm'`, `grep -rl` for `MiniSearch` and `InferenceSession`/`onnxruntime` | No `.wasm` in `dist/assets/`; MiniSearch only in search worker/fallback; ORT only in recognition worker | No `.wasm`; MiniSearch only in `search-*.js` & `worker-*.js`; ORT only in `ort-*.js` & `ort.wasm.min-*.js` | OK |
| Git blob size & binary hygiene | `git rev-list --objects 0eabeb1..HEAD` > 1 MB; `git ls-files \| grep -E '\.(onnx\|wasm)$'` | Both empty | Both empty | OK |

## 4. Failure-Proof Table

Every mutation was applied to one clean tracked file at a time, verified to fail its named test file, then immediately restored with `git restore` and checked with `git diff --stat` (empty).

| # | Requirement | Mutation | Test file | Exit | Result |
|---|---|---|---|---:|---|
| 1 | SHA-256 checked before store | `verified()` returns `true` in `src/features/recognition/models.ts` | `recognition/models.test.ts` | 1 | KILLED (3 tests failed) |
| 2 | Cancel and failure clean-up | Skip `await deleteUrls(cache, urls)` in `src/features/recognition/models.ts` | `recognition/models.test.ts` | 1 | KILLED (3 tests failed) |
| 3 | Remove clears everything | Skip `clearHandwriting(deps.store)` in `src/features/recognition/runtime.ts` | `recognition/runtime.test.ts` | 1 | KILLED (2 tests failed) |
| 4 | Remove reaches the index | Skip `HWR_CLEARED_MESSAGE` broadcast in `src/features/search/indexer.ts` | `search/indexer.test.ts` | 1 | KILLED (`clears handwriting text...` failed) |
| 5 | Trashed notebooks never match | Drop `!state.trashed` filter in `src/features/search/core.ts` | `search/core.test.ts` | 1 | KILLED (`hides trashed notebooks and pages` failed) |
| 6 | Fuzzy only at 4+ characters | `fuzzyFor()` always returns `FUZZY_DISTANCE` in `src/features/search/core.ts` | `search/core.test.ts` | 1 | KILLED (`matches prefixes, and fuzzy only for terms of 4+ characters` failed) |
| 7a | `E4` (recognition idle) | Skip `await deps.scheduler.quiet(quietMs, signal)` in `src/features/recognition/idle.ts` | `recognition/idle.test.ts` | 1 | KILLED (`reads, recognises and writes nothing while a stroke is in contact (E4)` failed) |
| 7b | `E4` (search indexer) | Bypass `scheduler.enqueue({ lane: 'indexing' })` in `src/features/search/indexer.ts` | `search/indexer.test.ts` | 1 | KILLED (`runs nothing while a contact is held (E4)` failed) |
| 8 | Convert is one undo step | Split `apply()` into two `host.pages.edit` calls in `src/features/recognition/convert.ts` | `recognition/convert.test.ts` | 1 | KILLED (`is one page edit...` failed) |
| 9 | Own origin only | Remove origin/base check in `resolvePartUrl()` in `src/features/recognition/models.ts` | `recognition/models.test.ts` | 1 | KILLED (2 tests failed) |
| 10 | Boots stay light (search) | Add `import 'minisearch';` to `src/features/search/boot.ts` | `search/boot.test.ts` | 1 | KILLED (3 source-scan tests failed) |
| 11 | R8 `⌘F` in the editor | Drop `editorFindReady` branch in `src/app/keyboard/appActions.ts` | `src/app/keyboard/appActions.test.ts` | 1 | KILLED (2 tests failed) |
| 12 | R13 one announcement | Drop `\|\| searchProvider` early return in `src/app/library/index.tsx` | `src/app/library/searchAnnounce.test.tsx` | 1 | KILLED (announced twice) |
| 13 | Model-file guard | Accept SHA/size mismatch (`if (false)`) in `scripts/fetch-models.ts` | `scripts/fetch-models.test.ts` | 1 | KILLED (`stores nothing when a download does not match its SHA-256` failed) |
| 14 | **Own mutant #1:** Recognition boot stays light | Add `import 'onnxruntime-web';` to `src/features/recognition/boot.ts` | `recognition/boot.test.ts` | 1 | KILLED (3 source-scan tests failed) |
| 15 | **Own mutant #2:** Read-only Convert guard | Drop `\|\| host.readOnly()` in `canStart()` in `src/features/recognition/convert.ts` | `recognition/convert.test.ts` | 1 | KILLED (3 tests failed) |

## 5. Bundle Table (`bundle-report.ts` & `check:bundle`, `0eabeb1` → `52d9b02`)

| Metric | Base (`0eabeb1`) | Head (`52d9b02`) | Delta | Budget | Status |
|---|---:|---:|---:|---:|---|
| Initial JS (library entry, gz) | 184.6 KB | **185.4 KB** | **+0.82 KB** | <= 200.0 KB (+1.0 KB B10 cap) | PASS |
| Editor route JS (gz) | 163.1 KB | **175.2 KB** | **+12.1 KB** | <= 250.0 KB | PASS |
| Precache raw total (274 files) | — | **5.81 MB** | — | <= 12.00 MB | PASS |
| Lucide icons in initial set | 61 | **61** | **0** | — | PASS |

- **Initial JS delta breakdown (est. gz):** `src/ui/strings/en.ts` `+0.26 KB`, `recognition/boot.ts` `+0.19 KB`, `search/boot.ts` `+0.19 KB`, `compose.ts` `+0.13 KB`, `device/keys.ts` `+0.07 KB`, unmapped glue `+0.12 KB`.
- **Train 9 cap context:** Train 9 is at `189.5 / 183.7 KB gz` (`190.5 / 187.0` with B3e) against the `200.0 KB` library cap; B10's `+0.82 KB` keeps train 9 safely under `200 KB` (~`191.3 KB`), and zero non-ORT packages changed under R15's global `resolve.conditions`.
- **Lazy / later chunks:** `wire-*.js` (`1.5 KB` + `1.1 KB` gz), `SearchResults-*.js` (`2.84 KB` gz), `RecognitionCard-*.js` (`1.53 KB` gz), `runtime-*.js` (`4.91 KB` + `5.80 KB` gz), `search-*.js` / `worker-*.js` (MiniSearch), and `ort-*.js` / `ort.wasm.min-*.js` (ORT extern-wasm).

## 6. Bench Table

| Measure | Author's note (load 22–23) | Reviewer's run (`52d9b02`) | Budget |
|---|---|---|---|
| `core.bench.ts` load (`uptime`) | 22 / 23 | **56.63, 43.26, 34.83** (`nice -n 10`) | — |
| 1,000 pages query p95 | 19.05 / 17.52 ms | 68.53 ms (`node`), 16.75 ms p75 (`jsdom`) | — |
| 10,000 pages query p95 | **133.37 / 120.27 ms** | 606.70 ms (`node`), 288.93 ms (`jsdom`) *(heavy server load 56.63)* | <= 150 ms |
| 10,000 pages build / record bytes / load | 2,833 / 1,789 ms · 2.84 MB · 1,349 / 1,336 ms | 3,865 ms · 2.84 MB · 2,798 ms (`jsdom`) | — |
| `idle.bench.ts` load (`uptime`) | 19–24 (5 runs) | **44.58, 50.37, 41.14** (`nice -n 10`, `--project "node (bench)"`) | — |
| `idle.bench.ts` first pass p95 (100 lines) | 0.92–2.57 ms | **1.56 ms** (p50 0.16 ms) | — |
| `idle.bench.ts` open-page changed line p95 (20 edits) | 2.19–5.27 ms | **5.53 ms** (p50 1.78 ms) | — |
| `idle.bench.ts` **asserted p95** (first pass + open page, n=120) | **1.79–3.37 ms** | **3.78 ms** (p50 0.18 ms) | **<= 4 ms (PASS)** |
| `idle.bench.ts` closed page p95 (8 edits, not asserted) | 5.39–13.06 ms | **7.82 ms** (p50 3.59 ms) | — |

Note: `core.bench.ts` exceeded 150 ms under severe shared-server CPU contention (load average 56.63 with `nice -n 10`); `idle.bench.ts` uses process CPU time and passed `<= 4 ms` (`3.78 ms`) even at load 44.58. Real-iPad timings remain **unverified** (Q1).

## 7. Numbered Issues

### 1. [MAJOR] Service-worker `CacheFirst` route caches unverified `200 OK` responses into `nen-models` behind B10's back and survives failure clean-up
- **File:** `vite.config.ts:267-270` (B14's route) and `src/features/recognition/models.ts:70-75, 186, 223-226`.
- **What is wrong:** `downloadModel()` sends `Range: bytes=0-` (`WHOLE_FILE`) relying on the host answering `206 Partial Content` so B14's `CacheFirst` route (`statuses: [200]`) skips caching it. When any server, CDN, proxy, or captive portal ignores `Range` and responds with **`200 OK`** (e.g., a captive-portal HTML page or a corrupt 200 response), B14's `CacheFirst` route writes the unverified `200` response into `nen-models` asynchronously via `event.waitUntil`. That write races with and **survives** B10's `deleteUrls(cache, urls)` failure cleanup. Worse, because the route is `CacheFirst`, subsequent download retries can be served the poisoned `200` entry from `nen-models`. (Unverified bytes never reach `InferenceSession.create` because `readModelFiles` re-verifies SHA-256 on read, so this is Major rather than Blocker.)
- **Evidence:** Playwright probe `/tmp/nen-b10r/probes/b10-review.spec.ts` on `chromium-landscape` with SW controlling and `context.route` returning `200 text/html` (`<html>bad</html>`) for `encoder_model_quantized.onnx.part0`: `recognition.state().kind` became `'error'` and `recognition.model` remained `null`, yet `(await (await caches.open('nen-models')).keys())` still held `http://localhost:5891/models/trocr-small-handwritten/02bea33ca09a70e2e2d91140a7e6e1a729606a5b/encoder_model_quantized.onnx.part0` after B10's cleanup.
- **Suggested fix:** Owner is primarily B14's SW route (`vite.config.ts:267-270`, outside B10's allowed paths). Because B10 populates `nen-models` with every model and ORT file (including `ort-wasm-simd-threaded.mjs`) *only after* SHA-256 verification, the SW route for `/models/` and `/ort/` must never write unverified network responses into `nen-models` (use `CacheOnly`, or a custom Workbox strategy/plugin that returns `cache.match(request)` on hit and falls through to `fetch(request)` *without* calling `cache.put` on miss).

### 2. [MINOR] `runtime.ts` leaves 83 MB of model files in `nen-models` if `device.set('recognition.model', …)` fails, while showing "Nothing was saved."
- **File:** `src/features/recognition/runtime.ts:435-440`.
- **What is wrong:** After the worker downloads, verifies, and stores all 83 MB in `nen-models`, `downloadOutcome()` calls `await deps.device.set(MODEL_KEY, installed)`. If `device.set` rejects (e.g., IDB `QuotaExceededError`), `downloadOutcome()` returns `FAILED`, surfacing `recognition.downloadFailed` (`"The handwriting model could not be downloaded. Nothing was saved."`) with `recognition.model === null` (so no Remove button is offered), while leaving all 83 MB orphaned in `nen-models`.
- **Evidence:** Vitest probe mocking `device.set` to reject with `QuotaExceededError`: `runtime.state()` became `{ kind: 'error', reason: 'failed' }` while `entries.size` remained `2` (all downloaded parts still in cache).
- **Suggested fix:** In the `catch` block at `src/features/recognition/runtime.ts:437-440`, best-effort delete the cached files (`if (files !== null) await deleteModel(files).catch(() => undefined);`) before returning `FAILED`.

### 3. [NIT] Docs still say `≈ 76 MB` while the manifest and UI report `83 MB`
- **File:** `docs/design/ia.md` S18, screen specs, `docs/adr/0005-*.md` §6, `docs/PRD.md` vs `src/features/recognition/manifest.ts:12` (`82,984,037` B → `83 MB`).
- **What is wrong:** Existing design/architecture docs still state `≈ 76 MB` (mixing MiB/MB and omitting `tokenizer.json`), while the manifest and R7 `{size}` UI strings accurately show `83 MB`.
- **Suggested fix:** Coordinator docs follow-up to update those doc references to `83 MB` or `{size}` (already noted in B10's hand-off note).

## 8. Deliverables, Rulings and Deviations Assessment

- **Deliverables 1–13:** All 13 delivered and verified against `B10.md` and `R1`–`R16`.
  - Marked blocks (`compose.ts` moved after `// endregion B4` per R1, `installs.ts`, `toolbarItems.ts` `extra` only, `services/types.ts`, `device/keys.ts`, `test/services.ts` ×3, `slots/index.tsx` per R9, `en.ts`, `editor.ts` per R14): all exact.
  - Empty blocks (`EngineStrings`, `DeviceSettings`, `deviceSettingsAdapter.ts`, `engineStrings.ts`, primary toolbar map): all untouched.
  - Named & coordinator exceptions (`package.json` `fetch:models` only, `library/index.tsx` R13 + test, `appActions.ts` R8 + test, `vite.config.ts` R15, `en.ts` + `ia.md` §8 R7 in same commit `93d0898`, `e2e/b3s-selection{,-fix}.spec.ts`, `device.test.ts`): all exact, no unapproved files modified.
  - `THIRD_PARTY_LICENSES.md` §5 accurately records TrOCR (`Xenova/trocr-small-handwritten` @ `02bea33ca09a70e2e2d91140a7e6e1a729606a5b`, MIT, Hugging Face / Microsoft sources, noting IAM fine-tuning with no IAM data shipped) and ORT `1.31.1` Wasm/glue (MIT).
- **Author's deviations & proposals:** All reasonable and well-justified: `recognition.removeFailed` key (needed for non-silent incomplete removal), per-paper highlight tokens (`--ink-lavender` / `--ink-ochre` + `--hl-blend`, fixing dark-theme contrast), two-row compact Find bar below 507 pt, grid filter segments override at 320 pt, and whole-file `Range` requests (though incomplete for `200` responses as Issue #1 shows).

## 9. Checked and Fine

- **Security & privacy:** Zero requests before opt-in; own-origin enforcement before fetch; SHA-256 verification per part and per whole file on download and on read; `numThreads = 1`, `proxy = false`, `wasmPaths` `/ort/1.31.1/`, verified `wasmBinary`; worker idle termination (`RECOGNITION_IDLE_MS`).
- **Remove reliability:** `removeAll()` runs every clear step (`deleteModel`, `clearHandwriting`, `search.clearHandwriting`) even if one fails, resets `recognition.model` last, broadcasts `hwrCleared` to other tabs, and rejects with `REMOVE_INCOMPLETE` if anything remains.
- **Convert to Text (`SEL-3`):** Writing strokes only, disabled when read-only or busy, single `ctx.pages.edit` (one Undo restores exact strokes), offline offer sends nothing, idle blocker `'b10.convert'` always released.
- **Find bar & keyboard (`SRCH-1`, R8, R10, R13):** `⌘F` in editor invokes `find.inNotebook` without breaking Library `⌘F`; `⌘G`/`⇧⌘G` wrap with `inEditable: true`; `chevron-up` icon (R10); single announcement (R13); Escape closes only when focused and returns focus.
- **Persistence & worker recovery:** Corrupt/stale/version-mismatched records rebuild; D7 memory fallback on write failure; search worker restarts once on crash then falls back in-process.
- **Tests & coverage:** 1,020/1,020 unit tests pass; 9/9 Chromium and 5/5 WebKit model E2E cases pass; both B3s specs pass; all 4 B10 folders far exceed 75 % lines / 65 % branches; 16/16 failure-proof mutants killed.

## 10. Follow-ups for `KNOWN_ISSUES`

- **Settings-card E2E** (owner: coordinator, after B10 and B13 land): Settings → Handwriting recognition card download, progress, Cancel, Remove dialog (confirm, cancel, focus return).
- **SW `nen-models` route** (owner: B14 / coordinator): change `vite.config.ts:267-270` so `/models/` and `/ort/` never cache unverified `200` responses into `nen-models` (Issue #1).
- **Train 9 merge items** (owner: coordinator): resolve the 5 merge conflicts (`package.json`, `compose.ts`, `device.test.ts`, `services/types.ts`, `src/features/README.md`), drop the duplicate `'settings.recognition'` declaration in `slots/index.tsx`, and run `npm run fetch:models` before train 9 CI.
- **B5 `plainTextOf`** (owner: B5): replace the structural `textFragment` walk in `src/features/search/sources.ts`.
- **B1b `PagesApi.setInkLabel`** (owner: B1b): wire handwriting ink labels (R11).
- **B4 result thumbnails** (owner: B4): replace page-number paper tiles in search results with page previews.
- **Model size in docs** (owner: coordinator): update `≈ 76 MB` to `83 MB` or `{size}` in `ia.md` S18, screen specs, ADR-0005 §6, and PRD (Issue #3).
- **IAM provenance** (owner: coordinator / owner): confirm legal reading of MIT-licensed TrOCR weights fine-tuned on IAM before commercial release.
- **Q1 iPad search & HWR bench** (owner: Q1): measure 10,000-page query p95 (especially 1-char prefixes) and real-iPad per-line recognition time.

## 11. Unverified

- Real-iPad behaviour: per-line TrOCR recognition time on iPad hardware, Safari memory footprint with encoder/decoder sessions loaded, iOS eviction of `nen-models`, VoiceOver announcements and focus navigation.
- True offline reload on WebKit (Playwright WebKit `setOffline` limitation; H1).
- `webkit-split` Find bar layout (taken from author's note per review spec; `chromium-landscape` and `webkit-landscape` were run by reviewer).
- 10,000-page query p95 and Library typing `longtask` under unloaded CPU conditions (server load was 44–56 during reviewer runs).


---

## Re-check 1

**VERDICT: PASS** (0 blocker, 0 major, 0 minor, 0 nit).

- **Range reviewed:** `3f81934..f99f15f` on `Kav-1n/b10-search`, consisting of the train 9 merge `50a80a3` (merging `Kav1n/train-9-stage` at `d38dd7e`) and eight first-parent commits (`22ec03b`, `3004e65`, `b3609cd`, `3c85502`, `b00841a`, `538e532`, `56a11f1`, `f99f15f`).
- **Allowed paths:** `git diff --name-only 50a80a3 f99f15f` touched only 7 allowed files: `THIRD_PARTY_LICENSES.md`, `docs/notes/B10.md`, `e2e/b10-search.spec.ts`, `src/features/recognition/{models.ts,runtime.ts,runtime.test.ts}`, and `vite.config.ts`.
- **String keys:** **0 new string keys** added in fix round 1 (`git diff 50a80a3 f99f15f -- src/ui/strings/` is empty; B10's total remains 29 keys, no TS2590 risk).
- **Train 9 composition (`git merge-tree --write-tree --name-only Kav1n/train-9-stage f99f15f`):** **0 conflicts** against `Kav1n/train-9-stage` at `35932da` (clean tree hash `d107b7c0584f18211b242c250ae5b22addf1e999`).

### Step 0 merge resolution (`50a80a3`, `git show --remerge-diff 50a80a3`)

Only the six ordered files appeared in the remerge diff; every file kept both train 9 (`d38dd7e`) and B10 (`3f81934`) lines as ordered.

| File | Resolution | Dropped lines | Verdict |
|---|---|---|---|
| `package.json` | Keeps both `"fetch:models"` (B10) and `"gen:licenses"` (train 9) before `"ci"`, plus all other entries from both sides | None | As ordered |
| `src/app/compose.ts` | Keeps both sides in region order (`composeAudioLazily` B8, `bootSearch` B10, `bootTemplates` B4; region B10 after region B4) | Duplicate `import { registerSlotFill } from './slots'` (already imported with `resetSlots` from train 9) | As ordered |
| `src/app/services/types.ts` | Keeps `AudioService` (B8), `RecognitionClient` & `SearchClient` (B10), and all regions | None | As ordered |
| `src/app/services/device/device.test.ts` | Union of `FILLED_OWNER_BLOCKS` (B1b, B3, B3s, B4, B8, B9, B10, B12, B13, B14, B3x), `EXPECTED_OWNER_BLOCKS` (`recognition.model` & `audio.playbackRate`), and expected keys | None | As ordered |
| `src/features/README.md` | Keeps train 9's updated B8 audio row and B10's search and recognition rows | None | As ordered |
| `src/app/slots/index.tsx` | Drops B10's temporary `'settings.recognition'` + R9 comment; keeps B13's single declaration in region B13 (`:65`) and preserves region B10 markers | Only the duplicate `'settings.recognition'` declaration | As ordered |

### Issues 1–3 and Fixes 3–4

| Item | Status | Mechanism / Verification | Test name | Failure confirmed on revert/mutant? |
|---|---|---|---|---|
| Issue 1 (Major) / Fix 1: SW `nen-models` route (`b3609cd`) | **Fixed** | `vite.config.ts:276` replaces `cacheableResponse: { statuses: [200] }` with `plugins: [{ cacheWillUpdate: () => Promise.resolve(null) }]`. Verified in `node_modules/workbox-strategies/StrategyHandler.js:255,482-491` (`_ensureResponseSafeToCache` invokes `cacheWillUpdate` and skips `cache.put` on `null`) and in generated `dist/sw.js` (`nen-models",plugins:[{cacheWillUpdate:()=>Promise.resolve(null)}]`). E2E has SW in control (`isControlled`), uses `context.route`, checks `Range: bytes=0-`, checks every cache (`cachesHolding`), retries to install, and verifies cache hit with 0 network requests; offline case also passed on Chromium. | `[SRCH-2] the service worker stores no network answer: a 200 page for a part leaves no copy, and a retry installs the model` (`e2e/b10-search.spec.ts:1667`) | **Yes** — reverting `vite.config.ts` to `50a80a3` in `/tmp/nen-b10r/dist-e2e-mut` failed at `:1699` (`cachesHolding` returned `["nen-models"]`, exit 1) |
| Issue 2 (Minor) / Fix 2: `device.set` failure cleanup (`22ec03b`) | **Fixed** | `src/features/recognition/runtime.ts:440` calls `if (files !== null) await deleteModel(files).catch(() => undefined);` before returning `FAILED`. Separate reviewer Vitest probe confirmed that when both `device.set` and `deleteModel` reject, `download()` still resolves to `{ kind: 'error', reason: 'failed' }` with `recognition.model === null` (so the card offers no Remove). | `deletes the downloaded files when the key cannot be written, so nothing is saved` (`src/features/recognition/runtime.test.ts:612`) | **Yes** — reverting `runtime.ts` to `50a80a3` failed that exact test (21 passed, 1 failed, exit 1) |
| Issue 3 (Nit): Docs model size (`≈ 76 MB` vs `83 MB`) | **Fixed on main** | Fixed by the coordinator on the main branch (`a9ceae6`, "HWR download is 83 MB"), not in B10. | N/A (docs) | N/A |
| Fix 3: IAM provenance note (`3004e65`) | **Fixed** | `THIRD_PARTY_LICENSES.md` §5 adds the paragraph under the TrOCR table covering Microsoft fine-tuning on IAM (non-commercial research terms, verified at `https://fki.tic.heia-fr.ch/databases/iam-handwriting-database`), MIT weights (`https://huggingface.co/microsoft/trocr-small-handwritten`, `https://huggingface.co/Xenova/trocr-small-handwritten`), legal reach marked **(unverified)**, no IAM data shipped, and owner decision before public release using Q1's PP-OCRv5 comparison (ADR-0005 §6). | N/A (docs; Prettier pass) | N/A |
| Fix 4: Settings-card E2E (`3c85502`) | **Fixed** | Drives the real UI from Library gear → Settings → Handwriting search (`#/settings/recognition`), clicks by role/name, checks progress text & `progressbar`, asserts focus with `toHaveFocus()` on Cancel / Download / Remove / Dialog Cancel / Escape (dialog closes, Settings stays open), checks `nen-models` & `recognition.model` after Remove, passes axe in both themes, and sits under `test.skip(!HAS_MODELS, FETCH_HINT)`. No `test.fixme` needed. | `[SRCH-2] [SET-2] the Settings card downloads with progress, Cancel stores nothing, and Remove asks first` (`e2e/b10-search.spec.ts:1726`) | **Yes** — mutating `RecognitionCard.tsx` (`client.cancel()` no-op) in `/tmp/nen-b10r/dist-e2e-mut` failed at `:1783` (`data-state` stayed `"downloading"`, exit 1) |

### Assessment of B13-related Find-bar test fixes (`b00841a`, `538e532`)

- **Tips off (`b00841a`):** Right test-only fix. `⌘F` triggers B13's one-time shortcuts tip toast, which hits the already-known U1/Q2 `region` axe issue (toast host outside landmark); disabling `tips.enabled` matches `gestures-keyboard [GEST-4]` on train 9.
- **Reduce Transparency via `appearance.reduceTransparency` (`538e532`):** Right test-only fix, **not a B13 product finding**. `bindThemeToDocument` re-applies root attributes from `themeStore` on `prefers-color-scheme` changes; in production, Settings → General writes `appearance.reduceTransparency`, which persists into `themeStore` and survives system theme switches (now asserted across dark and light toggles). The old test helper mutated `document.documentElement` directly behind `themeStore`'s back.

### Checks Run on `f99f15f`

| Command | Exit | Result |
|---|---:|---|
| `npm run fetch:models -- --check` | 0 | `fetch:models: manifest.ts matches the lock` |
| `timeout 900 nice -n 10 npm run typecheck` | 0 | `All 4 TypeScript projects passed.` |
| `timeout 900 nice -n 10 npm run lint` | 0 | `eslint . --max-warnings 0` (0 errors, 0 warnings) |
| `timeout 900 nice -n 10 /home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -b d38dd7e -V` | 0 | `120 changed files since d38dd7e, 107 of them code`: Prettier, ESLint, all 4 `tsc` projects PASS |
| `timeout 1800 nice -n 10 npx vitest run --maxWorkers=2 src/features/search src/features/recognition src/app/services/device src/app/slots src/app/settings src/ui/strings scripts/fetch-models.test.ts scripts/catalogue-guards.test.ts` | 0 | `Test Files 47 passed (47)`, `Tests 472 passed (472)` (143.68s) |
| `timeout 900 nice -n 10 npm run build && npm run check:dist && npm run check:bundle` | 0 | Initial JS **`190.4 KB`** gz (`+0.9 KB` vs train 9's `189.5 KB`, cap `<= 200.0 KB` / `+1 KB` B10 cap); Editor **`195.7 KB`** gz (`+12.0 KB` vs train 9's `183.7 KB`, cap `<= 250.0 KB`); Precache **`6.37 MB`** raw (341 files, cap `<= 12.00 MB`) — all PASS |
| `timeout 900 nice -n 10 npm run build:e2e` | 0 | Clean E2E build succeeded (4.75s) |
| `SHOTS=1 NEN_TASK=b10-recheck1 timeout 1800 nice -n 10 npx playwright test e2e/b10-search.spec.ts --project chromium-landscape` | 0 | **11 passed, 0 skipped** (2.5m; includes Fix 1 and Fix 4 cases) |
| `timeout 2400 nice -n 10 npx playwright test e2e/b10-search.spec.ts --project webkit-landscape` | 0 | **5 passed, 6 skipped** (3.8m; all 5 WebKit model cases ran and passed; 6 skipped are 3 `@layout` + 3 Chromium-only cases) |
| `timeout 900 nice -n 10 npx playwright test e2e/b13/settings.spec.ts --project chromium-landscape` | 0 | **7 passed** (1.2m) |
| `timeout 900 nice -n 10 npx playwright test e2e/b3s-selection.spec.ts --project chromium-landscape` | 0 | **6 passed** (43.6s) |
| `timeout 900 nice -n 10 npx playwright test e2e/b3s-selection-fix.spec.ts --project chromium-landscape` | 0 | **21 passed** (1.9m) |

### Screenshots Inspected (`.shots/b10-recheck1/`)

Visually inspected all five Settings-card screenshots rendered inside B13's Settings modal (`chromium-landscape`):
- `chromium-landscape-settings-card-downloading.png` & `chromium-landscape-settings-card-downloading-dark.png`: Card fits cleanly inside Settings → Handwriting search in both themes; shield-check icon, privacy note ("83 MB download · Runs on this iPad…"), progress text, progressbar, and Cancel pill button (>= 44 pt target) have clean spacing and WCAG AA contrast.
- `chromium-landscape-settings-card-installed.png`: Circle-check icon, green-tinted `Installed · 83 MB on this iPad` badge, and red-outlined `Remove handwriting model` danger pill align cleanly with no clipping or overflow.
- `chromium-landscape-settings-card-remove-dialog.png` & `chromium-landscape-settings-card-remove-dialog-dark.png`: Alert dialog centres cleanly over the dimmed Settings modal in both light and dark themes; Cancel and destructive `Remove handwriting model` buttons are crisp and high-contrast.

### New Findings

None.

### Known issues

- **Train 9 CI model fetch (owner: coordinator):** Run `npm run fetch:models` before train 9's `npm run ci`, or the model E2E cases in `e2e/b10-search.spec.ts` will skip under R6.
- **B5 `plainTextOf` (owner: B5):** Export `plainTextOf` to replace the structural `textFragment` walk in `src/features/search/sources.ts`.
- **B1b `PagesApi.setInkLabel` (owner: B1b):** Wire handwriting ink labels once the engine setter lands (R11).
- **B4 result thumbnails (owner: B4):** Replace ruled-paper page-number tiles in Library search results with page previews.
- **IAM provenance decision (owner: owner / coordinator):** Confirm whether IAM Handwriting Database terms reach MIT-published TrOCR weights before any public release, using Q1's PP-OCRv5 comparison (ADR-0005 §6).
- **Q1 iPad search & HWR bench (owner: Q1):** Measure 10,000-page query p95 (especially 1-char prefixes) and real-iPad per-line TrOCR time, Safari memory, `nen-models` eviction, VoiceOver, and WebKit true offline reload (H1).
