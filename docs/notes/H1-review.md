VERDICT: FIX NEEDED

# H1 review (install/deploy guide and real-iPad checklist)

Reviewer: claude-sonnet-5-5. Date: 2026-12-09 (UTC). Reviewed head `b6d8638`, base `b1c688b`; docs only
(`docs/DEPLOY.md`, `docs/IPAD_CHECKLIST.md`, `docs/notes/H1.md`). The eight "(… merge: confirm)" marks are Stage 2b
and are not findings. Counts: **0 blocker, 1 major, 9 minor, 3 nit**.

Not read in full (stated limits): the builder's brief and hand-off under `/tmp/coordmsg/train12/`, and
`docs/notes/H1.md` lines about 300 to 375. Real-iPad behaviour is unverified by anyone yet.

## Issues

### Major

**M1. §3.2 never says when the environment variables must be set, so the first deployment ships without sign-in.**
`docs/DEPLOY.md:262-268` (step 5) lists `NODE_VERSION` and `VITE_GOOGLE_CLIENT_ID` last, as Settings changes. Cloudflare
builds as soon as the project is created, and a variable added afterwards only applies to the next deployment. The
first live build would have no client id, so the sign-in controls stay hidden (`src/app/sync/env.ts`). The guide
nowhere says "enter the variables in the creation wizard" or "Retry deployment after adding them, then confirm the
sign-in control is shown". Also, wizard variables apply to both environments, while step 5 says "Production only".
The guide never says what to pick in the wizard either: framework preset None, build command, output directory
`dist`, root directory left blank (the root directory is not mentioned anywhere).
Fix: restructure step 1 to 5 in wizard order (set build command, `dist`, blank root, both variables there), and add
"if you add or change a variable later, Deployments → Retry deployment, then check S7 / the sign-in control".
The coordinator already told Kavin; the guide itself still lacks it.

### Minor

- **m1. Cited page does not support the claim.** `DEPLOY.md:230-236` and note §6.2 row 1 cite the build-image page
  for "installs from `package-lock.json` with `npm clean-install`" and "v3 is the default for new projects". The page
  only says dependencies are installed automatically (and documents `SKIP_DEPENDENCY_INSTALL`). Mark these claims
  **(unverified)** or cite the page that states them. The build itself needs nothing more: `package-lock.json` is
  lockfileVersion 3 and `engines` / `packageManager` do not stop `npm clean-install`.
- **m2. Price and bandwidth claims over-sourced.** `DEPLOY.md:69,74` cite the Functions pricing page for "$0/month" and
  "unlimited bandwidth". The page only says static requests are free and unlimited. `DEPLOY.md:74` ("legacy Starter 100
  GB / 300 build minutes") and `DEPLOY.md:365` ("rollback in under 10 s") have no source.
- **m3. Wrong number.** `DEPLOY.md:87` says `_headers` lines are "≤ 385 chars"; the real longest line (the CSP) is 425
  chars. Harmless (Cloudflare allows 2,000 per line) but the figure is wrong.
- **m4. Header check is ambiguous and bash-only.** `DEPLOY.md:290`: `curl -sSI $ORIGIN/index.html` gets a redirect to `/`
  (Cloudflare strips `.html`), so the result is not the file's headers; use `-L` or check `/`. The `grep` pipes
  assume bash while the owner's laptop is Windows (R5); add PowerShell / `curl.exe` forms or say "WSL". The checklist
  step S7-4 needs a terminal as well as the iPad.
- **m5. Unverified dialog label.** `DEPLOY.md` §4.3 step 3 says confirm "Push to production". Google's page names only
  the "Publish app" button. Mark the dialog label **(unverified)**.
- **m6. UI labels that do not match `src/ui/strings`.**
  - Backup: Settings card "Library backup (.nenbackup)" has buttons **Export** / **Import** (`en.ts:319-323`). "Export
    backup" is the sync-popover footer (`src/app/sync/versions/strings.ts:26`); "Import backup" does not exist
    (`DEPLOY.md:349,353`, checklist S7-3).
  - "+ New" is "New" (`en.ts:23`); the Library menu item is "Import .nen notebook" (`en.ts:29`).
  - Editor menu "Share & export" (`editor.ts:25`), sheet title "Export & share" (`en.ts:234`).
  - PDF tab is "Outlines" (`editor.ts:83`); checklist S5-4 says "Outline".
  - "Settings → Help → Reopen Welcome": the section is "Gestures & shortcuts"; the button is "Reopen Welcome
    notebook" (`en.ts:331`).
  - "Skip & Start Writing" is "Skip & start writing" (`en.ts:251`); "Test Pad" is "Live gesture test pad"; "Pick
    image" is "Insert image".
- **m7. Checklist steps Kavin cannot do as written.** S7-1 step 2 checks the URL in standalone mode (no URL bar). S3-1
  uses `?hud=1` (cannot add a query in standalone; the Settings path exists). S5-6 needs Apple's Preview app on iPad
  (iPadOS 26+; checklist floor is 18.4+). Nothing tells Kavin how to return results (filled tables,
  `.nentrace.json` files) without repo access: add AirDrop / Files / paste-into-message.
- **m8. §5 path (b) contradiction.** Says Google OAuth Web clients reject private LAN IPs, but path (b) serves a
  mkcert certificate on a LAN IP. State which path actually allows Google sign-in. Checklist header (line 38) still lists
  Netlify as a host option.
- **m9. Fragile references.** The checklist cites `docs/KNOWN_ISSUES.md` by line number, which goes stale as soon as the
  coordinator applies the note's proposed changes; use entry titles. The note's "33 mapped items" is never defined.
  The guide does not mention authorising Cloudflare's GitHub app for the repo (first step of project creation).

### Nit

- n1. `npm run build` prints 390 precache entries; `check:bundle` says "385 files" (different counting).
- n2. Prose lines over 120 chars in table rows and code (Prettier passes).
- n3. Relative links in `docs/notes/H1.md` (`./notes/Q2.md`, `./notes/V1.md`) resolve wrongly from `docs/notes/`;
  `./notes/Q2.md` in the checklist (line 5) is a Stage 2b mark.

## Setup walk-through

### §3.2 (Cloudflare Pages)

| Step | Result |
|---|---|
| 1. Create project from GitHub repo; name `notenoughnotes` (pages.dev caveat is at the naming step) | OK; GitHub app authorisation not mentioned (m9) |
| 2. Production branch `release` | OK; branch exists at 8f1a050 |
| 3. Build command `fetch:models` + build + `check:dist` + `check:bundle` | OK: all scripts exist in 8f1a050; `public/models` and `public/ort` are gitignored so `fetch:models` is needed; cold timing 6.6 s vs 20 min limit |
| 3. Output dir `dist`; root directory | `dist` OK; root directory not mentioned (leave blank) (M1) |
| 4. `NODE_VERSION` 26.14.0, build system v3 | OK: 26.14.0 exists (npm 11.21.3) and equals `.node-version`; v3 default is 22.23.4 so the pin matters; v3 setting location verified |
| 4. Preview branch None | OK (Settings → Build → Branch control, verified) |
| 5. `VITE_GOOGLE_CLIENT_ID` under Production | **Timing gap (M1)**; wizard variables cover both environments |

### §4.3 (Google Console)

| Step | Result |
|---|---|
| Authorised JavaScript origin `https://notenoughnotes.pages.dev` (no trailing slash) | OK |
| Redirect URI `https://notenoughnotes.pages.dev/` (trailing slash) | OK: sign-in is a full-page token redirect (`src/sync/auth/webTokenAuth.ts`, `response_type=token`), and `redirectUriFor(origin, BASE_URL)` yields exactly that |
| Keep the localhost entries | OK |
| Scope `drive.file` (+ `openid`, `email`) | OK: listed as non-sensitive on Google's scopes page |
| Consent screen to Production | OK (7-day Testing expiry, verified); button wording m5 |

## Claims (accessed 2026-12-09, read-only GET)

| Claim | Source | Status |
|---|---|---|
| Node default 22.23.4; `NODE_VERSION` / `.node-version`; v3 migration setting | developers.cloudflare.com/pages/configuration/build-image/ | Verified |
| "installs with `npm clean-install`", "v3 default" | same page | **Not stated** (m1) |
| 20-minute build timeout, 500 builds/month, 20,000 files, 25 MiB file, `_headers` 100 rules / 2,000 chars | …/pages/platform/limits/ | Verified |
| Preview branch None | …/pages/configuration/branch-build-controls/ | Verified |
| Dashboard rollback | …/pages/configuration/rollbacks/ | Verified; "< 10 s" unsourced |
| SPA fallback, `/index.html` redirect | …/pages/configuration/serving-pages/ | Verified |
| `_headers` override and comma-join | …/pages/configuration/headers/ | Verified |
| $0 / unlimited bandwidth | …/pages/functions/pricing/ | Partly (m2) |
| `drive.file` non-sensitive, `drive.metadata` restricted | developers.google.com/workspace/drive/api/guides/api-specific-auth | Verified |
| Testing 7-day expiry; Publish app | support.google.com/cloud/answer/15549945 | Verified; dialog label m5 |
| Verification not mandatory | support.google.com/cloud/answer/13463073 | Verified |
| Netlify Free 300 credits, 15 per production deploy | netlify.com/pricing | Verified |
| GitHub Pages limits | docs.github.com Pages limits | Verified |
| Node 26 on the v3 image ("Any version") | build-image page | Per docs; not tested live |

## Code vs guide

| Topic | Code | Guide |
|---|---|---|
| `base` | `NEN_BASE` default `/` | Matches |
| Manifest | `start_url`, `scope`, `id` all `/` | Matches |
| Service worker | `generateSW`, `registerType: 'prompt'`, `skipWaiting: false`, `clientsClaim: false`, `navigateFallback: index.html`, root scope | Matches |
| Routing | Hash routing; Cloudflare fallback to `index.html` | Matches |
| CSP | `connect-src 'self' blob: data: https://www.googleapis.com https://oauth2.googleapis.com`; `frame-src 'none'`; `script-src 'self' 'wasm-unsafe-eval'`; no localhost; no popup so COOP same-origin is fine | Matches |
| Update constants | `SW_UPDATE_CHECK_INTERVAL_MS` 1 h (`updateCadence.ts:5`), `IDLE_QUIET_MS` 150 (`idleGate.ts:10`), `RELOAD_FLUSH_TIMEOUT_MS` 2000 (`updateController.ts:9`), `PWA_CONTROLLING_FALLBACK_MS` 2000 (`pwaEvents.ts:32`) | Match |
| Check for updates | Settings → Sync & storage (`Sync.tsx:187`) | Matches |
| Backup labels | see m6 | Mismatch |

## KNOWN_ISSUES check

17 entries carry `H1` in their lead tag (lines 117, 212, 219, 249, 334, 424, 503, 518, 533, 586, 627, 819, 871, 892,
965, 986, 1011). All have a step in the checklist (219, 533, 965 via continuation lines 220, 534, 966). Sessions 1 to 8
plus conditional Session 9 are present; Q1 and Q2 are linked, not copied; severity triage and release-blocker policy
are consistent. Line-number citations are fragile (m9).

## Build and headers

In a `/tmp` copy of `HEAD` (`nice -n 10`): `npm run build` passed (4.5 s; precache 390 entries, 10,163 KiB);
`check:dist` passed (400 files); `check:bundle` passed (initial JS 193.6 KB of 200, editor 225.8 KB of 250, precache
9.93 MB of 12 MB). Largest file is the 14.8 MB ort wasm; model shards are 20,000,000 bytes; both below 25 MiB; 400 files
is far under 20,000. `vite preview --port 5900 --strictPort` (stopped by PID; port verified free) returns only
`Cache-Control: no-cache` because preview ignores `_headers`; per R6, `dist/_headers` was compared with
`formatHeadersFile()` / `scripts/csp.ts` and matches (5 blocks; 425-char longest line).

## Checked and fine

Origin and redirect URI; localhost entries kept; scopes; Preview None; limits; rollback via dashboard and never moving
`release` backwards (§3.4); release = coordinator fast-forward after Kavin's OK (§3.3); no step has an agent deploy,
publish or push; pages.dev-name caveat placement; no secrets or client-id values in the docs; Prettier passes; only the
three docs changed; the eight Stage 2b marks match the note's table.
