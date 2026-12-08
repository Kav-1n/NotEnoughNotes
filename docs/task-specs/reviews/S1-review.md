# S1-review — Independent review of task S1

You are an **independent reviewer** on NotEnoughNotes ("Made by Kav1n"), an offline-first iPad note-taking PWA with
Apple Pencil handwriting and Google Drive sync. The author was **claude-opus-5-5 (high)**; you are
**gemini-4-carbon (high)**, a different model family on purpose. Today is the date in your brief. Review as an
attacker with three goals: steal the Google token, run script in the user's origin, or exhaust or corrupt the user's
library through a hostile `.nen`, `.nenbackup`, PDF, image or Drive file; and as the student who just wants to import a
classmate's notebook safely, and as the engineer who will maintain the audit. S1 owns the PRD §10 **Security** gate:
the build-time gates (`scripts/csp.ts`, `check-dist.ts`, `check-deps.ts`, `audit.ts`), a twelve-surface adversarial
suite in `src/test/security/**`, the end-to-end `e2e/s1-security.spec.ts`, licence parity, and the HTTP header block
handed to `H1`.

## Where you are

- You run in the author's worktree `/home/kav1nraavii/orca/workspaces/NotEnoughNotes/s1-security` (branch
  `Kav-1n/s1-security`). The author has finished and is idle.
- Base: `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`. The change under review is `git diff <base>...HEAD`
  plus `git log <base>..HEAD`.
- `node_modules` is installed. Start every shell with `. scripts/env.sh` from the worktree root. Use the port in your
  brief (`E2E_PORT`, `5898`), `E2E_WORKERS=2`, and wrap every test command in `timeout`.
- Server CPU rules (`AGENTS.md` Environment): run unit tests, typecheck and single-spec Playwright runs directly;
  anything heavier (more than one spec file, loops, coverage, full CI) only through
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p <port> -r "$PWD" -c '<command>'`. Vitest at
  most `--maxWorkers=2`, Playwright at most `--workers=2`. WebKit only where Safari behaviour matters, under
  `nice -n 10`. No full CI from you.

## Hard rules

- **Read-only** except one file: `docs/notes/S1-review.md`. Do not edit source, tests or configs; do not stash, reset,
  checkout or switch branches. When the review is written, commit **only that file** as `docs(notes): S1 review`.
- Probe scripts go in `/tmp/nen-s1r/`. **Exception for probes:** to run your own tests against the real modules, you
  may create temporary files inside the worktree, named `src/test/security/__probe__*.test.ts`, run them with
  `npx vitest run <file> --maxWorkers=1`, and delete them immediately. Hostile archives and images are generated
  inside the probe (`fflate`, byte arrays) and never written to the repository; commit no binary. Before you commit,
  `git status --short` must show nothing but your review file.
- No logins, no deploys, no network services that need accounts, no requests to real Google endpoints. Never use
  ChatGPT or GitHub Copilot.

## Read

1. `AGENTS.md`, `docs/task-specs/_build-common.md` (including "Shared files several tasks extend") and
   `_feature-common.md`: the bar the author had to meet.
2. The task spec `docs/task-specs/S1.md` (the contract, including "Coordinator rulings (2026-12-08)" `R1`..`R5`; the
   rulings override the text above them) and the author's note `docs/notes/S1.md`.
3. The sections the spec names: PRD §5.6, §5.8, §5.10, §7.4 and §10 (Security); ARCHITECTURE §2, §6.4..§6.7,
   §7.4..§7.8, §9 (`D3`..`D5`, `S3`..`S8`), §11, §13; ADR-0001 §5; ADR-0002 §10 (CSP directives); ADR-0003 §3, §9,
   §10 (`.nen` and `.nenbackup` import guards); ADR-0004 §2 (scopes), §4, §7.3, §10, §13 (13.1 redirect), §17; ADR-0005
   §2..§4, §6, §7; ADR-0007 §8 and §10; `B11v.md` `V12` (archive guards, `MAX_ARCHIVE_ENTRIES = 65_535`), `B13.md` `R8`,
   `B14.md`, `docs/KNOWN_ISSUES.md`. Accepted ADRs and coordinator rulings are binding.
4. The diff. Read every changed file, tests included. For every production file under `src/**` changed, find its entry
   in the note and its regression test.

## Do

1. **CI:** do not run the full CI yourself. Take the author's queued `npm run ci` result and queued E2E run of
   `e2e/s1-security.spec.ts` from `docs/notes/S1.md`, check that they ran on the head you review (or on a head whose
   non-docs tree is identical), and record both. If either is missing or stale, say so; the coordinator queues one.
2. **Deliverables:** check every numbered deliverable, every acceptance checkbox, every ruling `R1`..`R5`, all twelve
   surfaces in the spec table, the four test files in `S1.md` "Tests", and the hand-off extras (12-surface matrix, PRD
   §10 summary table, fix list, exact HTTP header block): done, partly done or missing, with file:line evidence.
3. **Defects, highest value first:**
   - any path where the Google access token reaches a URL after the redirect, `localStorage`, `sessionStorage`,
     `history`, Cache Storage, a `BroadcastChannel`, a log or diagnostic, an error message, `window.__nen`, `prefs`,
     `lib`, `nb:` or `pg:` (ADR-0004 §13.1 and §2: tokens are device-only in `meta.auth`, never logged, never synced);
   - OAuth scopes anything other than exactly `drive.file`, `openid`, `email` (`R1`);
   - a CSP directive loosened, a new `unsafe-inline` or `unsafe-eval`, or `connect-src` widened without the ADR
     amendment (ADR-0002 §10); `scripts/eslint-plugin-nen/index.js` or `scripts/csp.ts` rules weakened;
   - script execution (`window.__nenXssCanary` set) through any surface: text boxes, pasted HTML, PDF text and
     annotations, SVG or polyglot images, notebook, folder and tag titles, file names, Drive file names and metadata,
     hash routes, `BroadcastChannel` payloads;
   - a hostile `.nen` or `.nenbackup` that allocates unboundedly, writes anything to IndexedDB, traverses a path or
     pollutes a prototype before being rejected (ADR-0003 §10);
   - a production edit without a regression test, or one that needed a ruling (CSP loosening, format change,
     dependency change, a file touched by another wave-4 branch, `R4` and `R5`) and had none.
4. **Focus for S1.** Prove each claim with your own probe, not only by reading the author's tests:
   - **Attack paths first: tokens and redirect (ADR-0004 §13.1, surface 1):**
     - build the authorize URL and assert the `scope` parameter decodes to exactly the three scopes `drive.file`,
       `openid` and `email` (`R1`), no `drive`, `drive.appdata` or `drive.readonly`; check `include_granted_scopes`,
       `state` entropy (128 bit), `response_type=token` and the registered `redirect_uri`;
     - `completeAuthRedirect` runs `history.replaceState` to `#/…` **synchronously before any `await`**: probe with a
       spy that records the order of `replaceState` and the first `await`ed call, and with the token in the fragment
       the address bar and `history.state` hold no `access_token` afterwards;
     - `state` is single use and rejected after 10 minutes (fake timers) and when replayed; `isAppRoute` rejects
       `//evil.com`, a second `#`, `javascript:`, `data:`, and encoded variants; `verified` stays `false` until
       `userinfo` and `checkBinding` pass; `signOut()` revokes through a POST body, never a query string;
     - after a full signed-in mocked journey, search `localStorage`, `sessionStorage`, Cache Storage, every IndexedDB
       store except `meta.auth`, console output, `onDiagnostic` events and `window.__nen` for the token string and
       the refresh or code material; `BroadcastChannel` `nen-sync-status` never carries it;
     - every thrown error message and `Error.cause` on auth failure contains no token and no full URL with a fragment.
   - **CSP and headers (`R2`, surface 9):** `CSP_DIRECTIVES`, `META_CSP_POLICY` and `HTTP_CSP_POLICY` match ADR-0002 §10
     directive by directive (`default-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`,
     `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, `connect-src` list);
     `dist/_headers` emits `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, the
     `Permissions-Policy` from the spec and `Cross-Origin-Opener-Policy: same-origin`. **COOP per `R2`:** `same-origin`
     unless B11w opens a popup (grep `window.open` in `src/sync/**` and `src/app/**`); if it does, the note must say why
     it chose `same-origin-allow-popups`. Build with `npm run build` (one run, direct) and run `scripts/check-dist.ts`
     against it: 0 inline scripts, 0 `eval(` and `new Function(`, 0 sourcemaps, 0 `quickjs-eval.*`, 0 secret patterns.
     Inject a deliberate secret string into a copy of `dist/` in `/tmp` and confirm the checker fails.
   - **XSS (surfaces 2, 3, 7, 12):** a payload corpus (`<img src=x onerror=…>`, `<svg onload=…>`,
     `"><script>`, `javascript:`, `red; background:url(//evil)`) in a notebook title, folder, tag, bookmark, file name,
     typed text (Y.XmlFragment with `<script>`, unknown marks), pasted HTML, PDF text and PDF `/URI` or `/JavaScript`
     actions, search query, and Drive file metadata returned by `FakeDrive`; `window.__nenXssCanary` stays
     `undefined`, no DOM node is created from the payload, `isSafeLinkHref` blocks mixed-case, control-char, entity and
     URL-encoded bypasses (`java\tscript:`, `\u0000javascript:`, `JaVaScRiPt:`). Hash routes `#/n/<script>`,
     `#/tag/__proto__`, `#/view/constructor` fall back cleanly without prototype pollution (`Object.prototype`
     unchanged after each).
   - **SVG and images (surface 4):** `image/svg+xml`, `.svg`, and an HTML or SVG polyglot named `.png` or `.jpg` are
     rejected on picker, paste, drop and custom-template import; truncated, overlapping and oversize JPEG and PNG
     segments make `readImageHeader` (1 MB cap) and `stripImageMetadata` return or throw without hang or out-of-bounds
     read, and no EXIF or GPS bytes survive on any path.
   - **Archives (surface 5, ADR-0003 §10, `V12`):** generate **inside the probe** each hostile archive with `fflate`
     and import it with `importNotebook` and `importBackup`, asserting a typed rejection **before allocation** and
     **zero IndexedDB writes** (`txLog` or a store spy) for each: (a) entries over `65_535`, a total over 512 MiB or
     over the manifest's declaration, a `.ybin` over 64 MiB, a `manifest.json` over 4 MiB, including a central
     directory that lies about sizes (declared small, real stream large: the reader must stop at the declared cap, not
     inflate then check); (b) paths other than `manifest.json`, `docs/<docId>.ybin`, `blobs/<sha256>`: `../x`,
     `/etc/passwd`, `docs\..\evil`, duplicate names, symlink-flagged entries; (c) `__proto__`, `constructor` and
     `prototype` keys in `manifest.json` and inside a Yjs map; (d) a wrong `sha256`, `meta.schema` above
     `CURRENT_SCHEMA` and a reserved `clientID`; (e) a doc that fails to decode in the scratch `Y.Doc` mid-archive:
     nothing written for any notebook of that archive. `Object.prototype` unchanged afterwards. Commit nothing
     binary; list in the note's matrix which archive each probe builds.
   - **Other inputs (surfaces 6, 8, 10, 11):** hostile `text/html` on `pasteInPlace` parses no DOM and only the
     `data-nen-clip` pattern runs; malformed, oversized and `__proto__`-bearing messages on `nen-docs`, `nen-device`,
     `nen-sync-status`, `nen-derived` and worker ports are dropped without throwing or mutating state; the Drive `q`
     builder escapes `'` and `\`; `NEN1` decoder rejects a header over 1 MiB and a gunzip over 64 MiB; `decodeStroke`
     rejects `count` beyond byte length, `NaN`, `Infinity`, reserved flags and unknown versions; a model shard with one
     flipped bit fails the SHA-256 pin in `scripts/models.lock.json`, partial bytes are deleted and `onnxruntime-web` is
     never invoked; zero requests to `/models/` before opt-in and none to `huggingface.co` ever.
   - **Network (deliverable 3):** the Playwright journey records zero requests outside `'self'`, `blob:` and `data:`
     when signed out and only the mocked Google origins when signed in; zero `securitypolicyviolation` events under
     injected `HTTP_CSP_POLICY` on Chromium and WebKit (run the spec once on `chromium-landscape` directly).
   - **Service worker (surface 9):** `navigateFallbackDenylist` contains `/models/`, `/ort/`, `/harness.html` and
     `/^\/__/`; responses from `googleapis.com`, `accounts.google.com` and `googleusercontent.com` are never put in
     Cache Storage; `nen-models` accepts only same-origin `/models/` and `/ort/` responses with status `200`.
   - **Dependencies and licences (`R3`):** `scripts/check-deps.ts` passes against the ADR-0007 §8 allowlist (AGPL, GPL,
     LGPL, SSPL, BUSL, CC-BY-SA never), singletons (`yjs`, `prosemirror-*`) and the exclusion list;
     `npm audit --audit-level=high --omit=dev` returns zero high or critical (run it once; if the registry is
     unreachable mark it **unverified** and say so); `THIRD_PARTY_LICENSES.md` and
     `src/app/settings/licenses.json` are in parity, regenerated with `gen:licenses` if it exists (else the note
     records the manual check and a follow-up); no package
     added or replaced in `package.json` without a ruling; the dev-only `workbox-build` note in
     `docs/KNOWN_ISSUES.md` is re-checked.
   - **Production edits (`R4`, `R5`):** list every changed file under `src/**` and `scripts/**`; each is a validator,
     bound, filename sanitizer, header or licence entry with a regression test that would
     **fail without the edit**: copy the base version of the module with `git show <base>:<path>` into a scratch file
     under `/tmp/nen-s1r/`, point a probe at it, and watch the test fail. Any format, CSP or dependency change
     needs a ruling; any edit in a module touched by an active wave-4 branch must have been proposed first (`R5`).
   - **Unverified by design:** no new UI ships, so no axe or layout probes apply (if the diff adds UI, add the
     Accessibility and layout group: axe in light and dark at 320, 507, 1024 and 1366 pt, 44×44 pt targets,
     VoiceOver names from the string catalog, zero horizontal overflow at 320 pt). The deployed headers (`curl -I`) and
     the real Google redirect round trip are `H1` checks and **unverified** here.
5. Where you claim a bug, prove it: a failing input, a quoted line, or a short script you ran.

## Output: `docs/notes/S1-review.md`

- First line: `VERDICT: PASS` or `VERDICT: FIX NEEDED`.
- `npm run ci` result and the `e2e/s1-security.spec.ts` result, each with head SHA.
- A **probe table**: surface (1..12) -> your probe -> expected -> actual -> OK or DEFECT.
- Numbered issues, most severe first. For each: **severity** (blocker / major / minor / nit), **file:line**, **what is
  wrong**, **evidence**, **suggested fix**.
- Missing deliverables (if any), and your view on each fix, deviation or stop-and-ask finding in the author's note.
- "Checked and fine": what you verified and found correct, so the coordinator knows your coverage.
- Mark anything you could not verify as **unverified** (deployed headers, real Google OAuth redirect on iPad Safari and
  Home Screen mode, real Drive responses always are).

Time box: 60–90 minutes. Then report with `worker_done`: the verdict, issue counts by severity, the top 3 issues in
one line each, and the commit hash of the review.

## Coordinator rulings for this review (2026-12-08)

- Spec ruling R6: the scopes are exactly `drive.file`, `openid` and `email` (the S1 Read list's `drive.appdata` was a
  typo, now fixed). Cite B11v V12 for the 65,535-entry ZIP limit and ADR-0003 §10 for the 4 MiB, 64 MiB and 512 MiB
  limits.
