# B11w-review — Independent review of task B11w

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA
with Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is 2026-12-07. Review as the student who signs
in once, walks into a lecture hall with no signal and expects every note to reach the second iPad later, and as the
engineer who will maintain it. B11w turns B11's headless engine into the feature users see: secretless Google
sign-in with silent renewal at a safe moment, composition step 6 (`auth`, `sync`, `canCollect`), push on hide, the
sync chip, popover, More row, banner, Library row, S7/S8/S10/S15, the Settings → Sync section for B13, the CSP check,
E2E over `FakeDrive`, and SP1 (the live OAuth spike) as a gated last deliverable. A bug here leaks a token, syncs into
the wrong account, interrupts a stroke, or tells the user "Backed up" when nothing was.

## Where you are

- You run in the author's worktree: `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\b11w-sync-ui`
  (branch `Kav1n/b11w-sync-ui`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is
  `git diff <base>...HEAD` plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. .\scripts\env.ps1` from the worktree root. Windows
  PowerShell 5.1: no `&&`/`||` (use `;` and `$LASTEXITCODE`), no heredocs, no POSIX tools. Python 3.12 is `python`.
- Other worktrees run Playwright at the same time. Set your own port first: `$env:E2E_PORT = 5878`.

## Hard rules

- **Read-only** except one file: `docs/notes/B11w-review.md`. Do not edit source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): B11w review`.
- Probe scripts go in the OS temp dir (`$env:TEMP\nen-b11wr\`). **Exception for probes:** to run your own tests
  against the real modules, you may create temporary files inside the worktree (name them
  `src/sync/auth/__probe__*.test.ts`, `src/app/sync/__probe__*.test.ts(x)` or `e2e/__probe__*.spec.ts`), run them with
  `npx vitest run <file>` or `npx playwright test <file>`, and delete them immediately. Before you commit,
  `git status --short` must show nothing but your review file.
- No logins, no deploys, no live Google endpoints and no network services that need accounts. Every probe runs
  against `FakeDrive`, `FakeAuth` and the fake Google routes in `e2e/sync/`. **Never run SP1** (`NEN_SP1` stays
  unset). Never create a `.env*` file other than reading `.env.example`. Never use ChatGPT, Codex or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/B11w.md` (the contract, including "Seams with parallel and later tasks" and
   "Coordinator rulings (2026-12-07)"), `docs/notes/rulings-B11w.md` and the author's note `docs/notes/B11w.md`.
3. B11.md "Seams with B11w" and rulings: every item there must land in B11w or be named out of scope. The B11w
   amendments in the specs B11w depends on: `U1.md` "Coordinator amendments during build" (`app.overlay`,
   `showToast`, statusStore `syncState`, slot presentation); `B9.md`, `B2w.md`, `B1b.md` and `B14.md`
   "Coordinator amendments (2026-12-07, B11w rulings)" (`library.sync`, `restore.ts`, `canCollect?`, editor slots
   and camera rule, the idle-gate wording).
4. The sections the spec names: ADR-0004 §2, §5 (as amended: `auth.redirect`), §10, §12, §13.1 (as amended),
   §13.3, §14, §15, Verification; ADR-0002 §2 (import rules are binding), §4, §10; ADR-0006 §8; ADR-0007 §4;
   ARCHITECTURE §2 (as amended: `app/sync/**`, `app/slots/`, `app/status/toasts.ts`), §5 (boot step 2, step 6),
   §6.8, §6.9, §7, §9 (`S1`, `S7`, `D8`, `E4`), §11–§13; PRD §5.11 `SYNC-2`, `SYNC-3` (as amended);
   `docs/design/screens/08-sync-storage.md` §1, §2; `11-settings.md` §2.5; `ia.md` §4.1, §4.2 (S5–S10, S14,
   S15), §8. Accepted ADRs are binding.
5. The diff. Read every changed file, tests included.

## Do

1. Run `npm run ci` once and record the tail of the output and its wall-clock time. If it fails, say exactly where.
   SP1 specs must be skipped, not run.
2. **Deliverables:** check every numbered deliverable (1–9), every acceptance checkbox, every ruling (1–16), the
   B11w blocks in `AppServices`, `TestServices` and `en.ts`, and every listed test in `B11w.md`: done, partly done
   or missing, with file:line evidence. Confirm that no file outside the spec's Allowed paths changed, that
   `src/main.tsx` and `src/app/compose.ts` changed only on lines marked `// B11w`, that `en.ts` changed only inside
   B11w's block with a `// src:` comment per key, and that B11w's SlotMap owner block is empty.
3. **Defects, highest value first:** a token in a URL, log, error, diagnostic, hook or cache; sync starting before
   verification or against a mismatched account; deleting or hiding a note on sign-out, Cancel, revoke or quota;
   renewal or push interrupting a stroke, typing or recording; a `synced` state that is not true; edits to screens or
   kit outside slots and seam lines; ADR-0002 §2 import rules; test quality (fakes kinder than Google or Drive, tests
   that cannot fail, missing negative cases).
4. **Focus for B11w.** Prove each claim with your own probe, not only by reading the author's tests:
   - **No secret leaks:** spy `console.*`, `onDiagnostic`, thrown errors, `statusChannel` messages, `window.__nen.sync`
     return values and Cache Storage through sign-in, verify, renewal, revoke and every error outcome. No access
     token, `state` value, raw fragment or userinfo body appears anywhere; the revoke POST carries the token in the
     form body only, never the query.
   - **Boot step 2 (`completeAuthRedirect`):** with a hash holding neither `access_token=` nor `error=`, IndexedDB is
     never opened (spy the store). With a fragment, `history.replaceState` to `#/` happens before the first await
     (assert the URL synchronously after the call starts). A stale (≥ 10 min), reused or mismatched `state` stores no
     token and records `invalidState`; `pending` becomes `null` in the same transaction that writes `meta.auth`
     (inject a crash between the two writes and show neither or both land). Run the fast-check property with more
     runs and fresh seeds: it never throws and always leaves a token-free URL.
   - **Silent renewal (`isSafeMoment`, `createRenewalScheduler`):** drive each condition false in turn; no
     `nav.assign` happens during `scheduler` contact, a focused text box or IME, `DocStore` not saved, or a busy
     blocker (B8 recording through a fake blocker); no attempt without waiting work (no pending changes or files and
     a pull younger than 10 min). Two attempts inside 30 min never happen, including across a reload
     (`lastSilentAt` survives in `auth.redirect`). After the round trip the same page and camera return.
   - **Never `synced` while unverified:** with auth `unverified`, `useSyncView()` and statusStore `syncState` show
     only `syncing` (online) or `offline`; the engine has not started; no seventh state exists anywhere.
   - **Account safety (S7, S15):** S7 Cancel calls `engine.signOut()` only: `sync.binding`, the `sync`/`blobSync`
     rows, every notebook and Drive stay untouched and sync stays off. Merge runs only after the dialog's confirm.
     Sign-out (and a failed revoke) keeps notebooks, rows and the binding; offline and signed out the app works fully.
   - **Slots and toasts only:** no screen file (B1b, B9) or U1 kit file changed; the five fills register from step 6
     and render in their slots (`SyncChipFill` takes `presentation` and never measures; `off` renders nothing; only
     the Library `sidebarRow` shows `sync.turnOn`). Each `trashedElsewhere` event makes exactly one `showToast` call
     and no second toast stack exists; `SyncOverlays` renders once in `app.overlay`.
   - **Step 6:** `services.canCollect` is assigned in step 6 before the first render, and B2w's GC reads it when it
     runs (a probe GC sees B11w's predicate, not B2's default). B11w adds no purge sweep: count `reconcilePurges`
     calls per pull (exactly one, from B11's engine). The hidden push runs after `docStore.flush()`, one in flight.
   - **CSP origin test:** `scripts/csp-sync.test.ts` (or its `src/app/sync/` fallback, named in the note) fails if
     you remove one `DRIVE_ORIGINS` or `AUTH_FETCH_ORIGINS` entry from a copy of the list; `accounts.google.com` is
     not in `connect-src`; `scripts/csp.ts` is unchanged.
   - **No client id:** build or test with `VITE_GOOGLE_CLIENT_ID` empty: no sign-in entry anywhere (Library row and
     first-run Restore, popover, S8 card, Reconnect, Settings section), the app stays local-only and no Google
     request is attempted.
   - **Production cleanliness:** after `npm run build`, `git grep`-style search of `dist/` finds neither
     `__nen.sync` (or the e2e hooks module) nor the e2e fake client id; only `.env.example` (empty value) is
     committed and no client secret exists anywhere in the diff.
   - **SP1 gating:** `e2e/sp1/**` is skipped unless `NEN_SP1=1`, excluded from every CI project, and never reached
     by `npm run ci`; the note records SP1 as run with the user or as pending.
   - **Boundaries:** `src/sync/auth` imports only what ADR-0002 §2 allows for `src/sync` (no `app`, no React, no
     DOM-only API outside injected deps); `src/app/sync` imports `@/sync/auth` and `@/sync`, never deeper files; no
     imports from B3, B3s, B4, B5 or B12; time, timers, RNG and navigation injected; no new dependencies.
   - **E2E projects:** the `[SYNC-2]` and `[SYNC-3]` specs run on the configured Chromium and WebKit projects with
     `page.route` fakes only (no request leaves for a real Google host), at every `@layout` width, with axe light and
     dark.
5. Where you claim a bug, prove it: a failing input or seed, a quoted line, or a short script you ran.

## Output: `docs/notes/B11w-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result.
- A **probe table**: property → your probe → expected → actual → OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**,
  **what is wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note (including any U1
  API difference it records).
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (live Google OAuth and Drive, revoke CORS, `prompt=none` in
  an iPadOS Home Screen app, the Drive storage page URL and real-device timing always are; so is SP1).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.
