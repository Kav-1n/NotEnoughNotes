# H1-review — Independent review of task H1

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **gemini-4-argon (high)**; you are
**claude-sonnet-5-5 (high)**, a different model family on purpose. Today is the date in your brief. Review as the
owner who has never deployed a static site, follows `docs/DEPLOY.md` line by line with a free account, creates a
Google Cloud OAuth client, installs the app on his iPad and then works through `docs/IPAD_CHECKLIST.md` with a
Pencil in hand, and as the engineer who will maintain both documents. H1 owns the install and deploy guide, the
real-iPad test checklist, and the pre-deploy verification of `dist/` (headers, service worker, manifest, bundle). It
deploys nothing.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/h1-deploy` (branch
  `Kav-1n/h1-deploy`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. WebKit only
  where Safari behaviour matters, under `nice -n 10`.

## Hard rules

- **Read-only** except one file: `docs/notes/H1-review.md`. Do not edit docs, source, tests or configs; do not stash,
  reset, checkout or switch branches. When the review is written, commit **only that file** as
  `docs(notes): H1 review`.
- Probe scripts go in `/tmp/nen-h1r/`; build output of your dry run goes to a directory outside the worktree, or is
  removed before you commit. Before you commit, `git status --short` must show nothing but your review file.
- **You may fetch public documentation pages** (read-only `GET` of official URLs) to check the author's citations. You
  may not log in, create an account, sign up, install a host CLI (`wrangler`, `netlify`), or run `git push` or any
  deploy command, and you must not start a tunnel or a public server. If a page needs a login or shows a CAPTCHA or
  an anti-bot check, stop on that page and mark the claim **unverified**; do not work around it.
- Never use ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/H1.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R5`; the
   rulings override the text above them, notably `R2`: no blocking `orca orchestration ask`) and the author's note
   `docs/notes/H1.md`.
3. The sections the spec names: PRD §4, §5.1–§5.12 (every "iPad Check (H1)" clause), §10 (Real-iPad row), §11
   (item 5, Drive, OAuth and hosting); ARCHITECTURE §10 and §13; ADR-0001 §1 and §6; ADR-0002 §10; ADR-0004 §2 and
   §13.1; ADR-0005 §6 and §8; ADR-0006 §2–§4; `docs/KNOWN_ISSUES.md`; `docs/notes/{B14,Q1,Q2,Q3,S1,V1,B11w}.md`
   (B11w §SP1). Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file. Expected paths are `docs/DEPLOY.md`, `docs/IPAD_CHECKLIST.md`,
   `docs/notes/H1.md`, `docs/KNOWN_ISSUES.md` (only `(H1)` records) and, if needed, `scripts/csp.ts`,
   `scripts/check-dist.ts`, `vite.config.ts`.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result from `docs/notes/H1.md`,
   check that it ran on the head you review (or on a head whose non-docs tree is identical) after the integration
   branch merged V1 (`R4`), and record it. If it is missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `R1`..`R5`, and the
   hand-off extras in `H1.md`: done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:** anything that deploys, publishes, signs in or creates an account (a command run,
   a script added that does it by default, a `git push`); a committed secret, `.env*` file, token or OAuth client id
   (`VITE_GOOGLE_CLIENT_ID` belongs in an uncommitted `.env.local`; grep the whole diff and `dist/`); a host, limit
   or price claim without an official URL and access date that is not marked unverified (`R1`); a wrong or unsafe
   instruction for the owner (a step that exposes the OAuth client to the wrong origin, publishes the wrong app,
   skips the Production move, or tells him to disable a protection); a checklist that misses a PRD item or an open
   "real iPad: unverified" note; a header or CSP edit that weakens `S1`'s policy; edits outside the allowed paths.
4. **Focus for H1.** Prove each claim with your own probe, not only by reading the author's note. Truth and safety
   first:
   - **Citations (`R1`):** list every host, limit, price and quota claim in `docs/DEPLOY.md` (for Cloudflare Pages,
     Netlify, GitHub Pages: TLS and domain, `_headers` support, file-size and file-count caps, bandwidth, build
     minutes, cache behaviour of `sw.js`, rollback). Each has an official URL and an access date, or the word
     **unverified**. Open a **sample of at least eight** of those URLs yourself, spread over the three hosts and
     Google, and record per URL: opens, the quoted sentence supports the claim, date. Any mismatch (for example
     `25 MiB`, `20,000` files, `100 GB`, a GitHub Pages `10 minute` cache) is a defect. Third-party blogs and forum
     posts are not official; a claim backed only by one is **unverified**.
   - **Google facts (`R3`):** the guide cites Google's documentation for (a) whether the 7-day expiry for apps in
     Testing status applies only to refresh tokens or also affects the token-response redirect in ADR-0004 §13.1,
     and states the conclusion without overreach; (b) that `drive.file`, `openid` and `email` are non-sensitive, so
     Production needs no verification and no CASA assessment; (c) that publishing to Production is required so
     grants do not lapse. The steps are in the right order (project, Drive API, consent screen `External`, scopes,
     Production, Web client, origins and redirect URIs); the redirect URI equals `origin + base` as ADR-0004 §13.1
     and the code build it (`grep` the redirect construction in `src/sync/**`). No billing card is requested.
   - **Owner gates are hard stops (`R2`, `R5`):** nowhere does the guide or note say the worker did, or will,
     deploy, publish, log in or create an account. Owner questions (host choice, adding the HTTPS origin and redirect
     URI to the existing client, moving the consent screen to Production, supplying `VITE_GOOGLE_CLIENT_ID`,
     deploy approval, iPad sessions) are in `docs/notes/H1.md` and the worker_done body, **not** in a blocking
     `ask`. The `R5` facts are stated as given (client created 2026-12-08, External consent screen in Testing,
     origin `http://localhost:5878`, redirect `http://localhost:5878/`) and Kavin, not the worker, adds the HTTPS
     origin. The client id value itself appears nowhere in the diff.
   - **Dry run (no account needed):** on the server, in a scratch copy or with output outside the worktree, follow the
     guide's build, preview and headers steps exactly as written: `npm ci` is already done; `npm run build`,
     `npm run check:dist`, `npm run check:bundle`, then `vite preview` on your port. Record exit codes and the tail
     of each output, and any step that fails, needs an undocumented flag, or has a wrong path or script name
     (`grep` `package.json` scripts for every `npm run` the guide names). With the preview running, `curl -sI` a
     JS asset, `/index.html`, `/sw.js`, `/manifest.webmanifest` and an `/assets/*` file and compare against
     `dist/_headers` and `scripts/csp.ts`: CSP on `/*.js` and `/assets/*.js`, `frame-ancestors 'none'`,
     `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and the `Cache-Control`
     values. Note that `vite preview` does not apply `_headers`; say which headers you verified in the file and which
     over HTTP. Stop the preview and delete the build output when done. The `fetch:models`, `gen:licenses` scripts
     are referenced only if they exist on the branch (`R5`), else listed as follow-ups.
   - **Real-iPad checklist coverage:** build a mapping table with one row per source item and the checklist step that
     covers it, with a clear pass or fail line (not "check that it works"). Sources:
     - every PRD "iPad Check (H1)" clause in §5.1–§5.12, and the §10 Real-iPad row (install, offline boot,
       `persist()`, Pencil telemetry and palm, vector PDF Share, Drive sync, audio replay);
     - every note in `docs/KNOWN_ISSUES.md` that says unverified, "real iPad", "iPad" or `(H1)`, for example offline
       reload on WebKit, `ClipboardItem` PNG write, the `pickFiles` cancel path, `prefers-reduced-transparency`,
       `visualViewport` during keyboard and Scribble transitions, Pencil hover, barrel roll and palm timing, `click`
       `pointerType`/`detail`, HEIC import, WebM and `audio/mp4` cross-playback, Split View drop;
     - every "real iPad" or "unverified" line in `docs/notes/**`, found with
       `grep -rniE "real.?ipad|unverified|\(H1\)" docs/notes docs/KNOWN_ISSUES.md`;
     - Q2's real-iPad VoiceOver protocol (`docs/notes/Q2.md`), **linked** from Session 8, not copied or rewritten;
       Q1's timing and soak protocol linked from Sessions 1, 3 and 5;
     - B11w's **SP1b** in Session 7 (sign-in and `prompt=none` inside the installed Home Screen app without opening
       Safari), with the origin and redirect URI the owner added, and SP1a's results taken from `docs/notes/B11w.md`
       §SP1 (it may have run on Kavin's Windows laptop, `R5`).
     Rows with no step, a step without a pass or fail criterion, or an unmapped item are defects (major). Each
     session lists an owner-operated procedure that someone who has never seen the code can follow (`Settings`
     paths, expected on-screen text from the string catalog, not internal names alone).
   - **Template and policy:** the results header has iPad model, screen size, iPadOS version, Pencil model, keyboard
     attached, Safari tab versus Home Screen, commit hash and host URL; Sessions 1–8 exist, Session 9 is conditional
     on `B15` and Kavin's approval; the severity triage (blocker, major, minor, nit), the release-blocker list and
     the `algorithmVersion` rule from `B1p.md` are stated and agree with the spec's "Findings and fix policy".
   - **Runbook truth:** the update lifecycle (`skipWaiting: false`, `services.idle`, `Update ready`, `Reload`),
     backup and rollback text match the code and ADR-0004 §7.6 and `D4` (check `src/app/shell/swUpdate.ts` and the
     banner strings); rollback by instant rollback or prior git tag is described without a command the owner cannot
     run on a free plan; `NEN_BASE` root versus subpath matches `vite.config.ts`. The three HTTPS test paths (preview
     deploy, `mkcert` on the LAN, Tailscale) are marked owner-operated and carry no step that installs a root CA on
     a server or opens a public tunnel; the `B15` sideload note is a note, not a plan.
   - **Hosting comparison fairness:** the recommendation (Cloudflare Pages Free first, Netlify Free as fallback,
     GitHub Pages not recommended) follows from cited facts, not from the spec's claim alone; note any case where the
     cited source contradicts the spec (a limit that changed, a header feature that needs a paid plan). A
     disagreement with the spec is a finding for the coordinator, not a rewrite.
   - **No weakening of `S1`:** if `scripts/csp.ts`, `scripts/check-dist.ts` or `vite.config.ts` changed, diff them and
     run their unit tests (`scripts/csp*.test.ts`); a looser directive or a skipped check is a defect.
5. Where you claim a bug, prove it: a failing input, a quoted line, a fetched URL and its quoted sentence, or a short
   script you ran.

## Output: `docs/notes/H1-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- The CI result you took, with the head it ran on.
- A **citation table**: claim -> URL -> accessed -> opened -> supports claim (OK, MISMATCH, UNVERIFIED).
- A **checklist-coverage table**: source item (PRD id, `KNOWN_ISSUES` line, note and line) -> checklist step -> pass or
  fail criterion present -> OK or GAP.
- A **dry-run log**: each command, exit code, tail of output, and the header comparison.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each deviation or proposal in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (everything on a real iPad, Google Cloud console behaviour, host
  dashboards behind a login, and any page you could not open always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- Spec ruling R6 (RT4b questions 1 and 2): you may make read-only GET requests to public official documentation pages
  (Cloudflare, Netlify, GitHub, Google, Apple, MDN, WebKit), with no account, sign-in, form or API key; record the URL
  and access date for each fact you check. Header verification is `vite preview` plus a comparison of `dist/_headers`
  with `scripts/csp.ts` and S1's header set; live host headers are checked later at the deploy step with Kavin, so
  their absence is not a defect.
