VERDICT: PASS (re-check)

# B11w review: sign-in, sync wiring and sync UI (independent reviewer)

- **Commit reviewed:** `2fedc63` on `Kav-1n/b11w-sync-ui` (code at `4f81a53`; `2fedc63` updates only `docs/notes/B11w.md`).
- **Review base:** `d703d9a` (`Kav1n/b11w-review-base`, integration `d42cd70` merged with B11 `20ffa82`). B11w's own diff is `git diff Kav1n/b11w-review-base HEAD`: 106 files, +20,512 lines. B11's own engine/drive/format/testing files are out of scope (reviewed separately).
- **Reviewer:** Gemini 4 Neon (a different model family from the builder, Claude Opus 5.5). Review date: 2026-12-08.
- **Method:** Read every B11w production file, seam diff, and key test/E2E specs; measured the production bundle on both `d703d9a` and `2fedc63` and diffed Rolldown sourcemaps; checked `git merge-tree` and all five B11 fix-round rulings against `Kav-1n/b11-drive-sync` (`672029b`); ran B11w's Vitest suite (33 files), independent unit/property/race/CSP-mutation probes (temporary files deleted afterwards), and Playwright sync specs against `dist-e2e/` on port `5920`.

**Summary:** The architecture, security hygiene, data-safety invariants, and test coverage are strong. Zero token leaks were found across URL, history, console, diagnostics, Cache Storage, revoke requests, and `__nen.sync`; zero local data is deleted or hidden across sign-out (including failing revoke), S7 Cancel/Merge, S8 missing permission, *Use a new folder*, and failed renewal; and `git merge-tree` against `Kav-1n/b11-drive-sync` has zero conflicts. Two **major** findings require fixes before merge:
1. **Bundle (+3.2 KB gz over base, above the +2.0 KB gz target):** `src/sync/auth/redirect.ts` (~1.5 KB gz) and U1's `SyncStatusIndicator`/`ReconnectChip` (~1.1–1.3 KB gz, hoisted via `@/ui/status`) land in the eager `index` chunk despite not being needed before first paint. Concrete moves bring the delta to **~0.5–0.8 KB gz** (or **~1.7 KB gz** from the `bootRedirect.ts` move alone).
2. **Silent-renewal race during `leave()`:** `renewSilently()` checks `isSafeMoment` before `await leave()` (`docStore.flush()` + `beforeLeave()` IDB write) and `await storePendingRedirect()`, then calls `nav.assign()` without re-checking `isSafeMoment`, `signedOut`, or `disposed` — so a Pencil stroke started while flush is in flight is interrupted by a top-level redirect.

## CI status (ticket 129)

- **CI pending (ticket 129):** checked `~/.local/state/NotEnoughNotes/ci-logs/b11w-sync-ui-20261208-115133.log` at 12:31 UTC — still queued at position 6 in line (5 ahead, 2/2 heavy slots occupied by other tasks). No full CI was run by this reviewer (per server CPU rules).
- **Local targeted verification run by reviewer:**
  - Vitest B11w suites (`src/sync/auth`, `src/app/sync`, `scripts/csp-sync.test.ts`, `scripts/check-dist.test.ts`, `--maxWorkers=2`): **33/33 files passed** (380 passed, 1 expected `it.fails` for E4 / B11-fix ruling 17, 16.12 s).
  - Production build + `check:bundle` + `check:dist` on `2fedc63`: exit 0 (`check:dist` passed, 232 files checked, CSP verified in `index.html`; `grep` found 0 forbidden tokens in `dist/`).
  - Playwright (`dist-e2e/`, `E2E_PORT=5920`, `E2E_WORKERS=2`, one spec at a time):
    - `e2e/b11w-sync-sign-in.spec.ts` (`chromium-landscape`): **4/4 passed** (11.5 s).
    - `e2e/b11w-sync-status.spec.ts` (`chromium-landscape`): **10/10 passed** (25.5 s).
    - `e2e/b11w-sync-layout.spec.ts` (`chromium-landscape`): **2/2 passed** (22.8 s).
    - `e2e/b11w-sync-sign-in.spec.ts` (`webkit-portrait`, `nice -n 10`): **4/4 passed** (57.5 s).

## Bundle measurement (base `d703d9a` vs head `2fedc63`)

Measured with `npm run build && npm run check:bundle` on `2fedc63` and on a clean temporary worktree at `d703d9a` (`Kav1n/b11w-review-base`, removed afterwards):

| Metric | Base (`d703d9a`) | Head (`2fedc63`) | Delta | Target / Cap |
|---|---:|---:|---:|---:|
| Initial JS (library entry, gzip) | **193.9 KB** | **197.1 KB** | **+3.2 KB** | **≤ +2.0 KB** (200.0 KB cap) |
| Editor chunk JS (gzip) | 108.0 KB | 108.0 KB | 0.0 KB | ≤ 250.0 KB |
| Precache raw total | 5.27 MB (225 files) | 5.40 MB (228 files) | +0.13 MB | ≤ 12.00 MB |

Rolldown sourcemap diff (`index` grew by +10,701 B raw / +2,940 B gz; `restore-*.js` split out of `library` for +344 B gz net):

| Module added to initial JS | Est. gzip cost | Must run before first paint? | Concrete move |
|---|---:|---|---|
| `src/sync/auth/redirect.ts` | ~1.5 KB | **No** (only fast-path check + `replaceState('#/')` is synchronous) | Put the 6-line `access_token=`/`error=` check + sync `replaceState('#/')` in `bootRedirect.ts`; `await import('@/sync/auth/redirect')` only when an auth fragment is present. |
| `src/ui/status/SyncStatusIndicator.tsx` + `ReconnectChip.tsx` | ~1.1–1.3 KB | **No** (used only by lazy `compose` fills) | Hoisted into `index` because `compose` imports them from `@/ui/status` (which `index` already owns). Import from `@/ui/status/SyncStatusIndicator` and `@/ui/status/ReconnectChip` (or split out of the eager `@/ui/status` barrel). |
| `src/app/sync/diagnostics.ts` | ~0.3 KB | **No** (only used in `lazy.ts` `catch` fallback) | Inline a 4-line fallback entry `{ at, source: 'app', code: 'app.syncUnavailable' }` in `lazy.ts`. |
| `src/ui/strings/en.ts` (B11w region) | ~0.45 KB | No (coordinator exception) | Moves out of `en.ts` after P1 (merge train 2). |
| `assets/restore-*.js` chunk split | +0.34 KB net | No | `compose.ts:1` statically imports `@/app/library/restore`; dynamic `import()` inside the `trashedElsewhere` Restore click handler avoids splitting `library`. |
| `src/app/sync/bootRedirect.ts` + `src/app/sync/lazy.ts` | ~0.35 KB | **Yes** | Keep eager (fast-path scrub + lazy loader + `app.syncUnavailable`). |

- **Projected delta:** Move 1 alone reaches **~1.7 KB gz** (under the +2.0 KB target). Moves 1 + 2 + 3 reach **~0.5–0.8 KB gz** (and **~0.2 KB gz** after P1 moves strings).

## B11 fix-round seams (`Kav-1n/b11-drive-sync`, head `672029b`)

- **`git merge-tree --write-tree --name-only HEAD Kav-1n/b11-drive-sync`:** exit `0`, **0 conflicting files** (tree `62e405cff9eb9949e97a4a3072b81cbb48172a2e`). B11w touches zero B11 files.
- **Per-ruling assessment:**
  - **Ruling 3 (`f00fa5f`, pull before push after start/reconnect; `pushOnHide` returns `'nothing'` until first pull):** **No B11w code change needed.** `bindPushOnHide` (`src/app/sync/pushOnHide.ts`) records `app.pushOnHide.<result>` as a diagnostic only and never marks the UI "saved" or "synced" (`deriveSyncState` reads only `auth.state()` and `engine.status()`). Both B11w tests asserting `app.pushOnHide.pushed` (`src/app/sync/integration.test.ts:583`, `e2e/b11w-sync-status.spec.ts:551`) already complete an initial sync/pull before hiding.
  - **Ruling 13 (`672cb36`, `resetSyncState` resets `uploadedOpId = 0`; `writeSnapshot` returns `'readOnly'` so re-seed keeps newer-schema docs):** **No B11w code change needed.** B11w invokes `resolve('adoptAccount')` and `resolve('useNewFolder')` only via `SyncHandle.resolve` and renders `status.problems` (`readOnly`, `notebookUpdateRequired`) generically.
  - **Ruling 14 (`fcc957b`, `FakeDrive` returns 409 `fileIdInUse` on deleted-id reuse; fresh id after 409+404; `writeExport` verifies checksum):** **No B11w code change needed.** B11w's `e2e/sync/routes.ts` delegates Drive calls to `FakeDrive`; B11w never reuses deleted ids or calls `writeExport`.
  - **Ruling 16 (`672029b`, no Drive work until `docStore.recovered()` settles):** **No B11w code change needed.** In `672029b`, B11's `factory.ts` gates `gateOpen()`, `pushOnHide`, `requestAction`, `adoptAccount`, `requestBlob`, and `writeExport` on `recovery === 'ok'`. B11w starts no Drive upload itself: `beforeLeave` (`src/app/sync/leave.ts`) only writes `editor.lastView` locally after `docStore.flush()`, and `bindPushOnHide` calls `sync.pushOnHide()` (which respects `gateOpen()`).
  - **Ruling 17 (E4: no push/cycle/poll/sweep during `scheduler.inContact`):** Not yet committed on `672029b`. `src/app/sync/integration.test.ts:917` keeps the E4 test as `it.fails` explicitly naming B11-fix ruling 17, ready to flip to `it` when B11's fix merges.

## Probe table

| # | Property | Probe (independent) | Expected | Actual | Result |
|---|---|---|---|---|---|
| P1 | Boot step 2 (`completeAuthRedirect`) fast path, sync scrub, single-use/stale `state`, tx atomicity, fast-check | Spy `store.tx` on `#/notebook/abc?page=1`; assert URL synchronously before awaiting on `#access_token=...`; replay state & test age = 10 min; throw on 2nd `meta.put` in tx; 500 fast-check runs (`seed: 20261208`). | 0 IDB opens on fast path; `#/` before first await; `invalidState` on reuse/stale; neither write lands on crash; 0 throws & 0 leaked tokens across 500 runs. | All held exactly. | **OK** |
| P2 | No secret leaks (token, `state`, userinfo `sub`) | Spy `console.*`, `onDiagnostic`, `fetch` (revoke request URL + body), and `__nen.sync` (`status`, `state`, `authState`, `events`, `diagnostics`) through sign-in, verify, and sign-out. | 0 secrets in console, diagnostics, revoke query, or `__nen.sync`; revoke sends `token=` in form body only. | 0 secrets leaked; revoke POST body only, query clean. | **OK** |
| P3 | Silent renewal safe-moment race during `leave()` | Call `renewSilently()` while `idle.isIdle() === true`; hold `docStore.flush()` open; flip `idle.isIdle()` to `false` (simulated Pencil stroke); resolve flush. | Abort renewal (`'unavailable'`), 0 `nav.assign` calls while not idle. | Returned `'navigating'` and called `nav.assign()` 1 time while `idle.isIdle() === false`. | **DEFECT** (Issue 2) |
| P4 | Never `synced` while unverified; all `isSafeMoment` gates | Call `deriveSyncState` with `auth: unverified` and engine `synced` (online & offline); toggle each of the 8 `isSafeMoment` conditions false in turn. | `'syncing'` online / `'offline'` offline; `isSafeMoment` false whenever any condition fails and true at 30-min budget boundary. | All held. | **OK** |
| P5 | Step 6 `canCollect` + no client id local-only | `composeSync(services, { clientId: null })`; seed old unreferenced blob with pending `blobSync` row; run `runBlobGc` with `services.canCollect`. | `auth`/`sync` undefined; `canCollect` set; GC deletes 0 pending blobs. | `auth`/`sync` undefined; `canCollect` set; blob preserved (`stillThere` defined; also verified in `integration.test.ts`). | **OK** |
| P6 | CSP origin test mutation | Mutate `src/sync/auth/origins.ts` replacing `oauth2.googleapis.com` with `https://unlisted.example.com`; run `scripts/csp-sync.test.ts`; `git restore`. | Fails on mutated origins, passes after restore; `accounts.google.com` absent from `connect-src`. | Failed (`MUTATED_CSP_RC=1`), then passed 2/2 after restore. | **OK** |
| P7 | Production bundle & cleanliness | `npm run build`, `check:bundle`, `check:dist`, `grep` `dist/` for `__nen\|nen-e2e\|nen-sp1a-check-page\|expireToken\|client_secret`; compare `d703d9a` vs `2fedc63`. | `dist/` clean; initial JS delta ≤ +2.0 KB gz. | `dist/` clean (0 matches); delta **+3.2 KB gz** (193.9 → 197.1 KB). | **DEFECT** (Issue 1) |
| P8 | Boundaries & allowed paths | `git grep` imports in `src/sync/auth` & `src/app/sync`; `git diff --name-only d42cd70...HEAD` outside B11w paths. | ADR-0002 §2 clean; no screen/kit/csp/dep edits; `en.ts` has `// src:` per key. | Clean (one documented deep import in `bootRedirect.ts` for bundle size). | **OK** |
| P9 | E2E `[SYNC-2]`, `[SYNC-3]`, `@layout` + axe | Run all 3 B11w Playwright specs on `chromium-landscape` and `b11w-sync-sign-in` on `webkit-portrait` (`E2E_PORT=5920`). | All pass, 0 real Google requests (`world.escaped === []`), 0 token leaks, axe light/dark clean. | 4/4 sign-in (Chromium & WebKit), 10/10 status, 2/2 layout passed. | **OK** |

## Issues (most severe first)

### 1. [major] Library initial JS grows by +3.2 KB gz over `Kav1n/b11w-review-base` (`d703d9a`), exceeding the +2.0 KB gz target
- **Where:** [bootRedirect.ts:4-8](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/bootRedirect.ts#L4-L8), [lazy.ts:4](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/lazy.ts#L4), [LibrarySyncFill.tsx:5](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/ui/LibrarySyncFill.tsx#L5), [SyncChipFill.tsx:3](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/ui/SyncChipFill.tsx#L3), [SyncStatusRowFill.tsx:2](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/ui/SyncStatusRowFill.tsx#L2), [compose.ts:1](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/compose.ts#L1).
- **What is wrong:** Initial JS rises from **193.9 KB gz** (`d703d9a`) to **197.1 KB gz** (`2fedc63`), a **+3.2 KB gz** delta against the coordinator's **+2.0 KB gz** target. Wave 3 tasks share the remaining ~6 KB under the 200 KB cap.
- **Evidence:** Sourcemap diff (Probe P7 and Bundle table above) shows `src/sync/auth/redirect.ts` (~1.5 KB gz), `src/ui/status/SyncStatusIndicator.tsx` + `ReconnectChip.tsx` (~1.1–1.3 KB gz, hoisted into `index` via `@/ui/status`), `src/app/sync/diagnostics.ts` (~0.3 KB gz), `en.ts` strings (~0.45 KB gz), and the `restore-*.js` chunk split (+0.34 KB gz net). None of the first three needs to run before first paint.
- **Suggested fix:**
  1. In `bootRedirect.ts`, perform the 6-line `access_token=`/`error=` fast-path check and synchronous `history.replaceState(history.state, '', '#/')` directly, then `await import('@/sync/auth/redirect')` only when an auth fragment is actually present (~−1.5 KB gz; already brings delta to **~1.7 KB gz**).
  2. Import `SyncStatusIndicator` and `ReconnectChip` directly from their modules (or split them out of the eager `@/ui/status` barrel) so Rolldown keeps them in the lazy `compose` chunk (~−1.1–1.3 KB gz).
  3. Inline the `app.syncUnavailable` fallback entry in `lazy.ts` instead of statically importing `diagnostics.ts` (~−0.3 KB gz), and optionally lazy-import `restoreTrashedNotebook` inside the `trashedElsewhere` click handler (~−0.34 KB gz). Combined delta: **~0.5–0.8 KB gz** before P1 moves strings.

### 2. [major] `renewSilently()` can navigate away mid-stroke if the user becomes active while `leave()` or `storePendingRedirect()` is awaiting
- **Where:** [webTokenAuth.ts:527-545](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/sync/auth/webTokenAuth.ts#L527-L545) and [webTokenAuth.ts:454-478](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/sync/auth/webTokenAuth.ts#L454-L478).
- **What is wrong:** `runRenew()` checks `!safe()` at line 532, then awaits `leave()` (`docStore.flush()` + `beforeLeave()` IndexedDB write) and `storePendingRedirect()` (a third IndexedDB write), then calls `nav.assign(...)` unconditionally. If the user begins a Pencil stroke, focuses a text box, starts recording, signs out, or disposes auth during those awaits, `nav.assign()` still fires and interrupts the user (violating ADR-0004 §13.1 / PRD `SYNC-3` "never interrupts a stroke, a recording or typing").
- **Evidence:** Probe P3: holding `docStore.flush()` open during `renewSilently()` and flipping `idle.isIdle()` to `false` still resolved `'navigating'` with `nav.assigned.length === 1`.
- **Suggested fix:** Re-check `if (disposed || status === 'signedOut' || current === null || !online.online() || !safe()) return 'unavailable'` after `await leave()`, and pass a guard (or check again right before `nav.assign` in `redirect()` when `mode === 'silent'`; if aborted after `storePendingRedirect`, leave `nav.assign` uncalled and return `'unavailable'`). Add a unit test holding `docStore.flush()` open while `idle` flips to `false`.

### 3. [minor] `confirmMerge()` leaves `meta.auth.verified` as `false` in IndexedDB after `resolve('adoptAccount')` succeeds
- **Where:** [controls.ts:76-89](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/ui/controls.ts#L76-L89) and [webTokenAuth.ts:616-627](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/sync/auth/webTokenAuth.ts#L616-L627).
- **What is wrong:** `confirmAccount()` deliberately leaves `meta.auth.verified: false` until `resolve('adoptAccount')` rebinds `sync.binding` (good: prevents skipping S7 if the tab crashes before adopt). However, once `await deps.sync.resolve('adoptAccount')` finishes, nothing calls `auth.verify()` or persists `verified: true`. If the user merges, goes offline, and reloads before the next online `verify()`, `apply()` puts auth back into `unverified` (`offline`) rather than `verified` (`offline`). Data is safe and status never falsely shows `synced`.
- **Suggested fix:** Call `void deps.auth.verify()` (or a `markAccountVerified()` helper that re-checks `checkBinding === 'match'`) right after `await deps.sync.resolve('adoptAccount')` succeeds.

### 4. [nit] Normal S15 sign-out announces the S7-named key `sync.announceMergeCancelled`
- **Where:** [controls.ts:60-64](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/ui/controls.ts#L60-L64).
- **What is wrong:** `signOut` announces `t('sync.announceMergeCancelled')` ("Sync is off. Your notes stay on this iPad."). The spoken copy is accurate and helpful, but reusing an S7 key name couples S15 to S7 if V1 later rewords `announceMergeCancelled`. Fine to keep as-is or note for V1.

**Counts:** 0 blocker, 2 major, 1 minor, 1 nit.

## Deliverables, rulings, and author-note deviations

- **Deliverables 1–8 & Rulings 1–16:** All implemented and tested, with Issues 1–2 above. Specifically verified:
  - `src/main.tsx` and `src/app/compose.ts` changed only on `// B11w` seam lines; `AppServices`/`TestServices` changed only in B11w's owner blocks; `en.ts` changed only in B11w's region with `// src:` per key; B11w's `SlotMap` owner block is empty; `scripts/csp.ts`, U1 kit, B1b, B9, and `package.json` are untouched.
  - Five slot fills (`editor.documentPill.sync`, `editor.more.statusRow`, `editor.banner`, `library.sync`, `app.overlay`) register from step 6; `SyncChipFill` takes `presentation` without measuring; `off` renders nothing except `library.sync` `sidebarRow` (`sync.turnOn`); no client id hides all sign-in UI.
  - `SyncBannerFill` uses U1 `SafetyBanner` `notice` (`b11w.quarantined`, `b11w.updateRequired`); `trashedElsewhere` makes one `showToast` call per event.
  - `SyncSettingsSection` and `useSyncAvailable` exported from `src/app/sync/index.ts`; `createLateRequestBlob` exported for B6/B7.
  - `scripts/check-dist.ts` enforces `SP1_DIST_MARKER` absence from `dist/`; `e2e/sp1/` uses `*.sp1.ts` and a separate config excluded from CI.
- **Deliverable 9 (SP1):** SP1a ran live with the user on Kavin's laptop (19 passed, 1 failed `pkce.exchange`, 2 skipped, 1 info; coordinator ruled ADR-0004 §13.3 not adopted). SP1b is recorded as pending H1's HTTPS origin and owner OK.
- **Author-note workarounds judged:**
  - Closing B9's overlay drawer via `closeTopOverlay()` in `LibrarySyncFill.tsx:19-26`: loses no data; focus returns to B9's "Open sidebar" button on sheet close (acceptable until B9/U1 add a close handle or adjust z-index).
  - `kind: 'web-token'` instead of `'web'`: required by B11's `AuthProvider.kind` union; agree.
  - `signOut()` deleting `meta.auth` before best-effort revoke: safer than revoking first; agree.
  - Treating a 403 from userinfo like 401 (`reconnect`): sensible; agree.
  - `Popover` 320 pt vs 348 pt, inline `Sheet`, WebKit `location.replace` fake, SW blocked in most E2E specs, `en.ts` lazy-chunk strings: all known coordinator exceptions, not B11w findings.

## Checked and fine

- **Zero data loss (Extra Focus #3):** Sign-out (revoke 200 or network error/500), S7 Cancel (calls `engine.signOut()` only; `sync.binding`, `sync`/`blobSync`, local notebooks, and Drive untouched), S7 Merge (never silent/automatic; `Dialog` has `role="alertdialog"` and focuses Cancel; local notebooks + Account A Drive preserved), S8 missing `drive.file` (engine never starts, local notebooks untouched), *Use a new folder* (re-seeds local docs as snapshots), and expired/failed renewal (`login_required` / `interaction_required` → `reconnect`, no retry loop) all preserve every local notebook, page, and stroke.
- **No hardcoded colors** in `SyncUi.module.css` or `SyncSettings.module.css` (all design tokens).
- **Single purge sweep:** B11w adds no second `reconcilePurges` call.
- **S7 `confirmAccount()` vs `session.ts` ordering:** `confirmAccount()` notifies `session.ts` before `resolve('adoptAccount')`, which calls `engine.start()`; B11's `factory.ts:660-668` checks `checkBinding()`, sees `'mismatch'`, keeps `gateOpen() === false`, and does not touch Drive until `adoptAccount()` completes the rebind.

## Unverified

- **Live Google OAuth, Drive, and revoke CORS:** not called by reviewer (SP1a was run live on Kavin's laptop at `60f34aa`; S8 missing `drive.file`, `login_required`, `consent_required`, and live redirect return to a service-worker-controlled page remain unverified live).
- **iPadOS Safari and Home Screen standalone mode (`prompt=none` without opening Safari, real-device timing):** awaits SP1b after H1's HTTPS origin and owner OK.
- **Google Workspace storage URL** (`https://one.google.com/storage` for Workspace accounts): unverified.
- **Full CI (ticket 129):** queued in shared server queue at review time; coordinator adds final result.

## Re-check (2026-12-08)

RE-CHECK: **PASS** (`VERDICT: PASS (re-check)`).

- **Commits re-checked:** `1b8a742` on `Kav-1n/b11w-sync-ui` (code `7e5c68c`; merged cleanly into `Kav-1n/b11w-review` with `--no-ff`). Includes train-2 merge `cce3fb4` (`a8536a2`), SP1a icon catalogue registration `05a322f`, Ruling 2 `d50fd4a`, Ruling 3 `53a9f56`, Ruling 1 `7e5c68c`, and note `1b8a742`.
- **Merge & catalogue check:**
  - `git show --remerge-diff cce3fb4` is empty (zero merge conflicts; train 2 is completely intact).
  - `05a322f` registers `@/ui/strings/registerEditor` in [src/app/sync/sp1/index.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/sp1/index.ts#L1-L3) for its editor-catalogue icons (P1 guard 5).
  - `npm run typecheck`: all 4 TypeScript projects passed.
  - `npx vitest run --maxWorkers=2 scripts/catalogue-guards.test.ts src/ui/strings`: **4/4 files passed (33/33 tests)**, including P1 guard 5 and the AST literal scanner.

### Ruling table (B11w-fix rulings 1–6)

| Ruling | Status | Evidence (code, probes, mutants) |
|---|---|---|
| 1 — Library initial JS (lazy redirect, direct status imports, inline `app.syncUnavailable`, lazy `restoreTrashedNotebook`, P1 string moves) | **Met** (within +2.0 KB fallback; +1.94 KB real over `a8536a2`) | [bootRedirect.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/bootRedirect.ts#L20-L45) keeps fast path (0 IDB opens, verified by probe R1) and synchronous `replaceState('#/')` before `await import('@/sync/auth/redirect')`. All sync fills and `store.ts` import `SyncStatusIndicator`/`ReconnectChip`/`SafetyBanner` directly by module. [lazy.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/lazy.ts#L48-L61) inlines `localOnlyDiagnostics` with `app.syncUnavailable`. [compose.ts:181-184](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/compose.ts#L181-L184) loads `restoreTrashedNotebook` with `import()`. 12 lazy keys moved to [strings.ts](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/strings.ts) (`registerStrings`), leaving only `sync.signInOffline` (typed `showToast` key) with `// src:` in `en.ts`. |
| 2 — Silent renewal re-checks safe moment before `nav.assign()` | **Met** | [webTokenAuth.ts:488-519](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/sync/auth/webTokenAuth.ts#L488-L519) & [582-603](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/sync/auth/webTokenAuth.ts#L582-L603): re-checks `!disposed && status !== 'signedOut' && current !== null && problem === null && online.online() && safe()` after `await leave()` and after `await storePendingRedirect()`, withdrawing the pending redirect and restoring `previousLastSilentAt` on abort. **Independent probes (all passed):** holding `docStore.flush()` open and holding `storePendingRedirect()` open under each of `idle -> false`, `signOut()`, and `dispose()` returned `'unavailable'`, 0 `nav.assign()`, `pending === null`; normal idle path navigated once. **Mutant:** disabling `if (!stillWanted())` in `webTokenAuth.ts:503` failed 6 tests in `webTokenAuth.test.ts` (restored cleanly). |
| 3 — Persist `verified: true` after Merge rebind | **Met** | [controls.ts:87-91](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/ui/controls.ts#L87-L91) calls `await deps.auth.persistVerified()` only after `await deps.sync.resolve('adoptAccount')`; [webTokenAuth.ts:686-715](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/sync/auth/webTokenAuth.ts#L686-L715) re-checks `checkBinding === 'match'` before writing `verified: true`. **Independent probe:** `persistVerified()` refused before rebind, crash before adopt re-prompted S7, and offline reload after adopt+persist stayed `verified` (not `unverified`). **Mutant:** dropping `await deps.auth.persistVerified()` in `controls.ts:90` failed 2 tests in `controls.test.ts` (restored cleanly). |
| 4 — B11 fix round & E4 `it.fails` | **Met** | `it.fails` stays at [integration.test.ts:981](file:///home/kav1nraavii/orca/workspaces/NotEnoughNotes/b11w-review/src/app/sync/integration.test.ts#L981), naming B11-fix ruling 17, ready to flip when B11 lands. |
| 5 — Nit 4 (`sync.announceMergeCancelled`) | **Met** | No change (sent to `KNOWN_ISSUES.md` for V1). |
| 6 — CI / ticket 129 | **Met** | Ticket 129 cancelled; sync train serves as B11w's merge CI; all light checks passed. |

### Bundle measurement (`node scripts/bundle-report.ts --base a8536a2 --head 7e5c68c`)

- **Initial JS (library entry, gzip):** `188.1 KB` (`a8536a2`) → `190.0 KB` (`7e5c68c`) — **+1.94 KB real** (builder reported `192,563 → 194,539 B`, +1,976 B / +1.93 KB; within Ruling 1's +2.0 KB fallback, above the 189.0 KB target).
- **Editor chunk (gzip):** `115.0 KB` → **`114.9 KB`** (budget 250 KB).
- **Lucide icons in initial set:** `61 → 61` (0 added).
- **Module attribution of the +1.94 KB delta:** `src/ui/status/SyncStatusIndicator.tsx` (+0.72 KB) + `src/ui/status/ReconnectChip.tsx` (+0.27 KB) = **+0.99 KB** (pulled via `app/library/index.tsx > ui/status/index.ts` and `StatusHost.tsx:3`), `src/app/sync/bootRedirect.ts` (+0.30 KB) + `src/app/sync/lazy.ts` (+0.27 KB) = **+0.57 KB** (genuinely eager), bundler runtime/glue (+0.28 KB), `src/ui/primitives/Badge.tsx` (+0.14 KB via `library/index.tsx > ui/primitives/index.ts`), `yjs.mjs` (+0.06 KB est gz), `src/app/library/restore.ts` (+0.05 KB est gz; `assets/restore-*.js` 0.3 KB gz).

### Judgement on the outside moves for the sync train

1. **U1 `src/app/status/StatusHost.tsx:3` and B9 `src/app/library/index.tsx:34` importing `SafetyBanner` (and `StorageFullSheet`) directly instead of `@/ui/status` (−736 B to ~−1.0 KB gz):** **Safe and recommended.** `git grep "from '@/ui/status'"` confirms those are the only two runtime imports of `@/ui/status` in the initial closure; switching them has zero API/behavioral risk and immediately drops `SyncStatusIndicator` and `ReconnectChip` into the lazy `compose` chunk (bringing initial JS to **~189.0 KB**).
2. **B9 re-exporting `restoreTrashedNotebook` from `@/app/library` (`src/app/library/index.tsx`, −238 B gz):** **Safe for the sync train**, paired with updating `compose.ts:182` to `import('@/app/library')`. Eliminates the tiny `assets/restore-*.js` shared chunk with zero risk.
3. **B11's engine wiring placing ~178 B of Yjs in the entry (+0.06 KB est gz):** **Accept as-is.** Yjs is already a singleton in `index` (`src/model`/`src/storage`); keeping it there is correct and negligible.
4. **Any B11w-owned move missed?** **No.** B11w's own eager footprint is down to `bootRedirect.ts` (0.30 KB) + `lazy.ts` (0.27 KB) = **0.57 KB gz**. The only remaining +0.14 KB (`Badge.tsx`) is hoisted by B9's `@/ui/primitives` barrel import in `library/index.tsx:33`, outside B11w's paths.

### New findings

None (0 blocker, 0 major, 0 minor, 0 nit).

### Light checks run by reviewer

- `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh -V` (Prettier, ESLint `--cache`, incremental `tsc` on 197 changed files): **PASS**.
- B11w Vitest suites (`src/sync/auth`, `src/app/sync`, `scripts/csp-sync.test.ts`, `scripts/check-dist.test.ts`, `--maxWorkers=2`): **34/34 files passed** (414 passed, 1 expected `it.fails` for E4 / ruling 17, 17.99 s).
- `npm run build:e2e`: exit 0.
- Playwright (`dist-e2e/`, `E2E_PORT=5920`, `E2E_WORKERS=2`, one spec at a time):
  - `e2e/b11w-sync-sign-in.spec.ts` (`webkit-landscape`, `nice -n 10`): **4/4 passed** (51.8 s).
  - `e2e/b11w-sync-status.spec.ts` (`chromium-landscape`): **10/10 passed** (30.7 s).
  - `e2e/b11w-sync-layout.spec.ts` (`chromium-landscape`): **2/2 passed** (25.8 s).
