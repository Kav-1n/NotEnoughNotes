# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, feature-complete (CP-19), on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity
claude-opus-5-5 (Orca `ctx_40af21d8fb33`, since 2026-12-07) · **Last checkpoint:** CP-23 (train 13 built, 2026-12-10)
· **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed to `origin`) · **Release:** `release`, live at
https://notenoughnotes.pages.dev · **Target:** tested PWA ≈ 2026-12-10 midday (± 1 day)

## Server state (2026-12-10 ≈ 10:30 UTC)

- **Merged and green:** everything through merge train 12 (`a19b1be`, CP-22; the per-train lists are in
  `docs/CHECKPOINTS.md`, CP-6 to CP-22, and in each task's row in `docs/TASKS.md`), the CP-22 docs (`94a89e69`),
  releases 1 (`51097191` to `45864585`), 2 (`86967420` to `7de5092e`) and 3 (`1a2874fc`, `f17f1797`, `c44cfc6c` and the
  ADR-0006 amendments `8b45654a`), and research R7 (`82857c2`). The integration branch is at `8b45654a`, equal to
  `origin`.
- **Release (Kavin's option A, 2026-12-09 14:32 UTC):** the `release` branch deploys to Cloudflare Pages Free at
  https://notenoughnotes.pages.dev and moves only on Kavin's say-so, after a green RC CI (a full CI on a candidate
  branch); the release then merges into the integration branch with its ADR amendments. Release 3 (HF4c, HF7 and HF8) is
  live: `2b08bdda` from `Kav-1n/release-hf6`, pushed 2026-12-10 03:30:01, deployed 03:31:20 (preview `96a292c5`). Before
  it: release 2 (HF4a and HF4d, `4323cc33`, 01:05) and release 1 (HF3, HF4b and HF6, `061e84c`, 2026-12-09 23:59).
  Release 2's retest on Kavin's iPad passed at about 01:19; release 3's is pending (Blockers).
- **Train 13** (`Kav-1n/train-13`, worktree `train13`, made 2026-12-10 00:25 from `a19b1beb`; tested head `0ab1b166`,
  local, not pushed) holds the integration branch at `8b45654a`, CP-22's V1, HF5 sweep, C2, C2b and refit re-measure,
  and since CP-22: Q2c to Q2e (`90cf2321`, `626b8ef6`), C8 (`4b8e4c3b`, `05be929d`), HF4e (`8d79b73b`), the per-task
  owner blocks (`d75cc221`), HF4f (`e0c3ef22`), C4 (`cd9e898a`), C3 (`4a6b0168`, notes `0344dc0c`), test fixes from C3's
  gate and KNOWN_ISSUES updates; CP-23 in `docs/CHECKPOINTS.md` lists every commit. The owner-block strip (`157c6c5f`)
  is reverted by `c819b482`: the blocks are a tested design and stay. **Its final CI passed** (on `0ab1b166`, 2026-12-10
  08:54 to 10:01 UTC) with 2 load flakes that passed 2 of 2 alone, both recorded in KNOWN_ISSUES (T14q).
- **Bundle** (train 13's final CI): library entry 195.6 KB gz, editor chunk 243.7 KB gz, precache 10.05 MB in 391 files
  (budgets 200 KB, 250 KB and 12 MB); release 3 has 193.8 and 230.7 KB gz, so train 13 adds 1.8 and 13.0 KB gz. C6 adds
  about 4.0 KB gz (+4,111 B in its re-check) to the editor chunk in train 14, which leaves about 2.3 KB; plan the
  headroom before the next editor feature (T14l).
- **Owner gate** (Elilarasi for Kavin, 2026-12-10 04:15; Kavin is asleep until about 12:00 UTC, and deploys, secrets and
  real-device checks wait for him): local merges into train 13 are fine; nothing from train 13 goes to GitHub, Pages or
  `release` until Kavin OKs the before/after sheet for each of C3, C4, C8 and Q2 (real iPad size, small enough for his
  phone; C6's sheet came as an early look). The sheets went to Elilarasi at 10:04, and she queued them for Kavin. A
  rejected feature gets a revert commit on train 13 and a re-run of the affected tests; a deploy needs its own OK.
- **C6** (closed-shape fill and dashed or dotted strokes) **moves to train 14** (coordinator, 08:18): its gemini-4-neon
  re-check passed at 10:12 with no findings, so it is ready at `ca8a127b` and waits for Kavin's OK on its early-look
  sheet; merge notes and open items are in its `docs/TASKS.md` row.
- **Google Drive:** sync (B11, B11w, B11v) is merged. Kavin's OAuth web client exists (Testing; the client id stays out
  of git); SP1a passed on his laptop, and ADR-0004 §13.1 (token response plus `prompt=none` renewal) stays, as the
  secretless PKCE exchange fails. SP1b on the iPad and the release origin wait (Blockers).
- **Owner picks that still bind** (dates and older picks in `docs/CHECKPOINTS.md`): UI direction 3 (Tldraw Ink), with
  D4d's 11 shots as the app chrome reference (`docs/design/reference/d4-chrome/`); R7's order, done but for C6; no
  importers beyond PDF and images, no page rotation; PDF export picks 1A and 2A, and 3A: keep TrOCR and decide the IAM
  licence question before any public release (PRD, ADR-0005); pen snap only for clear shapes bigger than handwriting,
  with a tip pulse (HF3); scribble to erase keeps its timing until Kavin's slow scribble traces (HF5); outside a 1.5 s
  pen window, finger touches are judged as if Contact size were 112 pt (HF4d). Elilarasi for Kavin (2026-12-10 04:10):
  C8's pin v2 shots, C4's switch copy, C3 and C6 copy 1 to 7, and "Size and style" for the More menu's bottom group.
- **Owner rules (2026-12-08):** anything UI related (design, front-end work, UI fix rounds, UI reviews) uses only
  claude-opus-5-5 or gemini-4-neon, one family authoring and the other reviewing; gemini-4-carbon may also do UI design,
  paired with claude-opus-5-5 (`MODEL_ROUTING.md`). Every icon or glyph we draw follows `iconography.md` §0, and Kavin
  sees a real-size sheet before it merges. **Re-review rule:** work after 2026-12-07 13:05 UTC that one model family
  both built and reviewed gets a re-review by the other family; findings are fixed as normal tasks.
- **Queue policy** (16 vCPU; fitnessAppAttempt usually holds one of the two heavy slots): merge trains and release
  candidates are the only full CIs (all 8 Playwright projects, under `dbus-run-session`); long E2E runs are cut into
  shards that both queued halves claim in turn (train 13's final CI: 10 shards), as an unsharded run keeps each worker's
  trace files until it exits (T14r). A task's pre-review gate is one queued run of the CI stages without E2E plus its
  own E2E specs on `webkit-landscape`, `webkit-portrait` and `chromium-landscape` (more projects when its brief says
  so). Reviews and re-checks of a UI change also run `e2e/v1-visual-baselines.spec.ts` on the WebKit projects. Light
  checks while building; after a fix round, targeted checks only.
- **In flight** (states at 2026-12-10 ≈ 10:30 UTC; no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| C6 closed-shape fill and dashed or dotted strokes (train 14) | built by claude-opus-5-5 `ctx_9534481deb28`; re-check gemini-4-neon `ctx_b6db66a54fdb` (task `task_bd04b7b09a3c`, done) | `c6-fill-dash` / 5934 (the builder's 5937 and 5938) | re-check PASS (`ca8a127b`, 10:12: no findings); ready for train 14; waits for Kavin's OK on its early-look sheet |
| Owner sheets for C3, C4, C8 and Q2, with C6 as an early look | the coordinator, through Elilarasi | — | sent 10:04; Elilarasi queued them for Kavin, who answers after about 12:00; his OK on each sheet comes before any push of train 13, and C6's before C6 joins train 14 |
| HF5 scribble to erase at slower speeds (hotfix) | claude-opus-5-5 `ctx_6d1773e5c93a` (done) | `hf5-scribble` / 5946 | done with the change held: no slower window is safe, as each also lets zigzag handwriting erase the ink under it; its test-only sweep and corpus (`8106abe`) and note (`1862521`) are in train 13 (`4fd97df3`); the change waits for Kavin's traces |

## Rules on the server

- `--agent antigravity` only (the claude and codex agents are the owner's backup); the reviewer's model family (Gemini
  or Claude) differs from the builder's. **No fixed worker cap** (owner, 2026-12-07 16:25 EST): add workers as the
  schedule needs, preferring ones that run no browsers when the queue is long. If Antigravity hits a usage limit, stop
  dispatching and report the reset time.
- **Server CPU rules (owner, 2026-12-07 21:42 UTC; full text in `AGENTS.md`):** heavy runs (full CI, full or multi-spec
  Playwright suites, coverage, repeat loops) only through the main checkout's `scripts/ci-slot.sh` (by absolute path,
  `-r "$PWD"`), which queues them in the shared server queue (at most 2 heavy runs server-wide); Playwright
  `--workers=2`, Vitest `--maxWorkers` at most 2; WebKit only for Safari behaviour; E2E on one `build:e2e` output with
  `vite preview`.
- **Full CI and RC CI:** `ci-slot.sh -p <port> -r <dir> -c 'timeout 5400 dbus-run-session -- npm run ci'`; a private
  session bus keeps the E2E browsers running when the owner's last login session closes (linger is off).
- **Checks after a `src` edit:** `scripts/check-changed.sh` (never only ESLint and `tsc`), plus a Vitest run of the
  tests that read files from disk, which `vitest related` misses (T14k): `src/ui/strings/noLiterals.test.ts`,
  `src/design`, `src/app/services/services.test.tsx` and `src/ui/strings/strings.test.ts`.
- **Owner blocks stay:** the `// region <ID>` … `// endregion <ID>` blocks in the seam files (`src/app/compose.ts`,
  `src/app/editor/installs.ts`, `src/ui/strings/en.ts`, `src/test/services.ts` and others) give each queued task its own
  lines, so parallel branches do not collide; `services.test.tsx` and `strings.test.ts` guard them. Never strip them,
  even when empty.
- **Disk** (owner, 2026-12-09 01:14 UTC: storage decisions are Elilarasi's; full text in `AGENTS.md`): workers delete
  only their own `/tmp` copies; the coordinator deletes regenerable output (`node_modules`, `dist`, `dist-e2e`,
  `coverage`, `test-results`, caches) and `/tmp` copies of merged work once each is merged, idle and unused by any CI
  ticket, queued run or live worker, and reports the space freed; anything else needs Elilarasi's OK. Under 10 GB free
  (`df -h /`), start no new workspace, install or heavy run.
- Briefs live in `docs/notes/server-handoff/brief-*.md`; launch pattern in `docs/notes/server-handoff.md` §10.
- A worktree's `node_modules` must be a hard-linked copy of the main checkout's (`cp -al`), never a symlink: `npm ls`
  reports false extraneous and missing packages through a symlink, so `check:deps` (CI stage 8) fails.
- Merge: `--no-ff`, full CI on the merge unless its non-docs tree equals the tested commit, checkpoint, push. Docs that
  tests read count as code: `docs/design/ia.md` §8 (`src/ui/strings/strings.test.ts` parity with `en.ts`),
  `docs/design/tokens.json`, `docs/design/specimen/`, `docs/design/tools/` and `docs/design/brand/`. Ready branches
  merge as a train: `--no-ff` merges on a separate train branch and worktree, one full CI there, then the feature branch
  merges the train. Push with `git push --no-verify origin <branch>`; never delete branches or force-push the feature
  branch.
- **Bundle rule (P1):** a feature branch may add at most its spec's allowance to the library entry over its merge base
  (`node scripts/bundle-report.ts --base $(git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app)`); editor-only
  strings go to `src/ui/strings/editor.ts` and editor-only icons to `src/ui/icons/editorIcons.ts`. The coordinator sets
  each feature's editor chunk cap (C4 +3.3 KB, C3 +3.0 KB, C6 +4.0 KB); code a feature needs only sometimes loads as a
  lazy kit (C3's `src/ink/shapes/arrowKit.ts`, C6's `src/ink/dashKit.ts`).

## Exact next steps

1. **Kavin's answers on the sheets** (after about 12:00 UTC): the before/after sheets for C3, C4, C8 and Q2, with C6's
   as an early look, went to Elilarasi at 10:04, and she queued them for him; train 13 stays local until Kavin OKs each
   (owner gate above).
2. **On Kavin's OKs:** revert any rejected feature on train 13 and re-run the affected tests; then merge train 13 into
   the integration branch (`--no-ff`; `8b45654a` is already in train 13, so the merge's non-docs tree equals the tested
   `0ab1b166` unless a revert went in), push with `git push --no-verify origin Kav1n/feat-notenoughnotes-ipad-app`
   (forward only), then the checkpoint.
3. **Deploy only on Kavin's separate OK** (option A: a green RC CI on a candidate branch, then `release`).
4. **Train 14** (from the integration branch after train 13 merges): C6 at `ca8a127b` once Kavin OKs its sheet (merge
   notes in its `docs/TASKS.md` row, with the ADR-0007 lazy-kit amendment for the arrow and dash kits), T13a, T13b, Q1
   follow-up 3, the H1 follow-up (with C6's rows S3-C6-1 to S3-C6-4) and T14a to T14r (`docs/TASKS.md`, Train 14
   follow-ups).
5. **Disk** (15 GB free at 10:01): once train 13 is merged and nothing uses them, the regenerable output of `train13`,
   `v1-visual`, `c2-selection-export`, `c2b-text-canvas`, `c8-tool-lock`, `hf4e-palm`, `c4-align-guides` and `c3-review`
   can go (check each first). `c6-fill-dash` and `c6-review` stay until C6 merges, and `hf5-scribble` while its change
   is held.

## Blockers / questions for the user (ask only when work reaches them)

- Train 13: Kavin's OK on each before/after sheet (C3, C4, C8 and Q2; sent 10:04) before any push, and a separate OK
  before any deploy; C6 joins train 14 only after his OK on its early-look sheet.
- Release 3 retest (steps sent at 2026-12-10 03:32 through Elilarasi: HF7, HF4c, HF8); HF7's five questions (asked at
  about 01:30) only add retest detail.
- Google Drive OAuth: SP1b (iPad Safari and the Home Screen app) needs his iPad. Kavin does the Google Console steps and
  the Cloudflare variable himself (`docs/DEPLOY.md` §4.3): check with him that https://notenoughnotes.pages.dev is on
  the OAuth client and `VITE_GOOGLE_CLIENT_ID` is set in Cloudflare Pages; Branding and Publish (Production) follow,
  before a public release.
- Real-iPad checks with `docs/IPAD_CHECKLIST.md` (H1): Pencil latency and feel, palm rejection, Stage Manager safe
  areas, S3-8 (finger gestures) and S3-9 (ink sharpness) on the live releases, and the new rows S3-10 (C4), S3-11 to
  S3-14 (C3) and S5-7 (C2, C2b) once train 13 ships.
- Dotted strokes: Kavin's trace and five answers (asked 2026-12-09 17:30 UTC); the fixes wait for them (beading from
  tiny backtracks first).
- Scribble to erase (HF5): Kavin's two slow scribble traces (asked 2026-12-10 00:05 UTC); the change waits for them.
- H2: the copy for an in-app link to the privacy page needs Kavin's OK (`docs/KNOWN_ISSUES.md`).
- `AGENTS.md` mission line: the visual identity still names the old palette; the update to the neutral greys and the
  `docs/design/reference/d4-chrome/` reference waits for Kavin's OK.
- Optional: linger for the server account (a host change, needs Kavin's OK); `dbus-run-session` already keeps the CI
  browsers running.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
