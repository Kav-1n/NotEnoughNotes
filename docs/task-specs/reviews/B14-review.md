# B14-review — Independent review of task B14

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-hydrogen (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who
will open this app offline in a lecture hall with 2% battery, and as the engineer who will maintain it. B14 owns the
Stage A PWA shell (`APP-1`): the Workbox precache, the shared `services.idle` gate, service-worker updates that flush
`DocStore` before reloading and never interrupt a stroke or lose unsaved work, multi-tab `controllerchange` and
`vite:preloadError` handling, the pre-JS splash in `index.html`, the single CSP source and generated `dist/_headers`,
and the Safari "Add to Home Screen" coach mark.

## Where you are
- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b14-pwa-shell`
  (branch `Kav1n/b14-pwa-shell`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. If a port is taken, set your own (`$env:E2E_PORT = 5875`).

## Hard rules
- **Read-only** except one file: `docs/notes/B14-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B14 review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b14r\`). **Exception for probes:** to run your own tests
  against the real modules, you may create temporary test files inside the worktree (name them
  `src/app/pwa/__probe__*.test.ts` or `scripts/__probe__*.test.ts`), run them with `npx vitest run <file>`, and
  delete them immediately. Before you commit, `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts. Never use ChatGPT, Codex or GitHub Copilot.

## Read
1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B14.md` (the contract, including "Coordinator rulings (2026-12-07)") and the
   author's note `docs/notes/B14.md`.
3. The sections the spec names: ARCHITECTURE §2, §4, §5 (boot step 6 and composition steps 2 & 7, as amended
   2026-12-07), §7.11, §8, §9 (`D1`, `D7`, `D9`, `E2`, `E4`), §11, §12, §13; PRD §5.17 `APP-1`, §7.1, §7.3–§7.5,
   §8; ADR-0001 §2, §5, §6; ADR-0002 §2 (import rules are binding), §4, §10, §11; ADR-0003 §4, §5; ADR-0004 §6.2,
   §12, §13.1; ADR-0005 §1–§4, §6; ADR-0006 §6–§9; ADR-0007 §4–§7; `U1.md` §5, §8, §10, §11, §13, §14; `B2w.md`
   §1–§5, §7, Seams, Coordinator rulings; `docs/design/screens/12-help-splash.md` §2, `10-onboarding.md` §4,
   `ia.md` §4.2 `S11`/`S12` and §8. Accepted ADRs are binding.
4. The diff. Read every changed file, tests included.

## Do
1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every `AppServices` / `TestServices`
   / `keys.ts` block, and every listed test in `B14.md`: done, partly done or missing, with file:line evidence.
   Confirm that no file outside the spec's Allowed paths changed, that `public/_headers` was **not** committed, and
   that `en.ts` changed only inside B14's block (if at all), each key with a `// src:` comment.
3. **Defects, highest value first:** reloading before `docStore.flush()` finishes or reloading when `flush()` fails
   (`D1`, `D7`); surfacing `Update ready` or reloading during a stroke, text edit or busy blocker (`D9`, `E2`, `E4`);
   sibling tabs auto-reloading on `controllerchange` (`vite-plugin-pwa` `onNeedReload` trap); caching or intercepting
   Google API traffic in the SW (ADR-0004 §12); ADR-0002 §2 import rules; test quality (fakes hiding real behaviour,
   tests that cannot fail, missing negative cases).
4. **Focus for B14.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Google origins bypass SW and Cache Storage:** verify in generated `dist/sw.js` and runtime probes that
     `https://accounts.google.com`, `https://oauth2.googleapis.com`, `https://www.googleapis.com` and
     `https://*.googleusercontent.com` never match any Workbox precache or `runtimeCaching` route (`respondWith` is
     never called) and never write to Cache Storage.
   - **Shared `services.idle` gate (`src/app/pwa/idleGate.ts`, `src/test/idle.ts`):** created once in `compose.ts`
     right after step 2 (`AppServices` `idle` block), with `createTestIdleGate()` in `src/test/idle.ts` wired into
     `TestServices` so B2w's mutual-assignability test passes and can fail if `idle` drifts. Prove that `isIdle()` is
     false during: (1) `scheduler.beginContact()` and the 150 ms quiet window after contact ends, plus window pointer
     contact (resetting on `blur` and `hidden`); (2) `docStore.status() !== 'saved'` (`'saving'` or `'error'`); (3)
     focused `input`, `textarea`, `select`, `[contenteditable="true"]`, or active IME `compositionstart`; (4) any busy
     registered blocker (`registerBlocker`).
   - **Initiator flushes before `SKIP_WAITING`; sibling tab never auto-reloads:** boot step 6 in `src/main.tsx` runs
     before `compose()`, buffers early `needRefresh` events in `pwaStatus`, and always passes `onNeedReload` to
     `registerSW`. Prove that in the initiating tab `applyUpdate()` awaits `docStore.flush()` before `updateSW(false)`
     (`SKIP_WAITING`) and reloads once, while a sibling tab receiving `onNeedReload` (`selfInitiatedReload === false`,
     `hadControllerAtBoot === true`) flushes and sets `statusStore.anotherTab = true` without calling `reload()`.
     First-time SW install sets neither.
   - **R5 abort when `flush()` fails or hangs (> 2 s):** prove that when `docStore.flush()` rejects or does not
     resolve within 2 s, `applyUpdate()` (and B14's `anotherTab` Reload handler) aborts: `SKIP_WAITING` is **not**
     sent, `location.reload()` is **not** called, `Update ready` remains visible, and B2w's `Can't save` banner with
     Export stays reachable (`D1`, `D7`).
   - **`vite:preloadError` never loops:** dispatching `vite:preloadError` on `window` calls `preventDefault()`,
     flushes `docStore` (when services exist), sets `statusStore.anotherTab = true`, and never auto-reloads.
   - **Precache contents and budgets (`check:bundle`):** precache stays `≤ 12 MB` raw, initial Library JS `≤ 200 KB`
     gz and editor `≤ 250 KB` gz; lazy chunks are precached; `models/`, `ort/`, `harness*`, and `_headers` are absent
     from precache (`globIgnores`); record precache file count and raw MB.
   - **Single CSP source & generated `dist/_headers` (`scripts/csp.ts`, `check:dist`):** `GOOGLE_CONNECT_ORIGINS`
     builds `connect-src` so `CSP_POLICY` is byte-identical to B0's; `dist/_headers` is emitted by the `vite.config.ts`
     build plugin from `formatHeadersFile()`, carries `frame-ancestors 'none'` and `Referrer-Policy: no-referrer`, is
     verified by `check:dist`, and `public/_headers` does not exist.
   - **Pre-JS splash (`index.html`) vs tokens & `CLS = 0`:** a `scripts/` test asserts that every inline splash colour
     and the brand name/subtitle text in `index.html` equal `THEME_COLORS` and `BRAND_META` in `src/design/tokens.ts`;
     no inline `<script>`; `88×88` icon (`22px` radius), child `<div role="status">`, reduced motion honoured, and
     handover to U1's `<Splash />` produces `CLS = 0` in light and dark themes.
   - **Offline reload on Chromium and WebKit fallback:** on Chromium, offline `page.reload()` reaches
     `window.__nen.ready` (elapsed ms recorded as annotation and in `docs/notes/B14.md`, without a brittle CI failure
     cap), and a notebook + stroke created offline via `window.__nen.services.seedNotebook` survives a second offline
     reload (`snapshot()` matches). On WebKit, verify controller, `caches.match` precache completeness, and offline
     state transition via `window.__nen.bridge`.
   - **`caps.standalone` and `PlatformBridge` surface:** `caps.standalone` is true when either
     `matchMedia('(display-mode: standalone)').matches` or `navigator.standalone === true` at bridge creation; confirm
     that `onDisplayModeChange`, `emitDisplayMode`, and `promptInstall` were **not** added to `PlatformBridge`.
   - **`InstallCoachMark` (`src/app/pwa/installHint.tsx`):** uses `ia.md` §8 keys (catalog `onboarding.installTitle`,
     with the `10-onboarding.md` §4 heading mismatch noted in `docs/notes/B14.md` for V1) and `pwa.installDismissed` /
     `pwa.installRemindAfter` in `keys.ts`; appears only when `idle.isIdle()` is true, does **not** flicker away when
     contact begins after it is shown, hides on its 3 actions or when `caps.standalone` is true, and is **not** mounted
     in the app by B14 (left to B13).
   - **Boundaries and production cleanliness:** `'virtual:pwa-register'` and `'workbox-window'` are imported only in
     `src/main.tsx`; if `window.__nen.pwa` exists, it is a `declare global` augmentation in B14's own file
     (`src/vite-env.d.ts` untouched) and absent from production `dist/` (verified by `check:dist` and `git grep` on
     `dist/`); no new dependencies in `package.json`; nothing deployed.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/B14-review.md`
- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (real-iPad ≤ 1.5 s offline cold start, iPadOS Safari
  `navigator.standalone` home-screen launch, and live static host response headers always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
