# NotEnoughNotes — Production Install & Deploy Guide (`H1`)

**Product:** NotEnoughNotes ("Made by Kav1n") · **Stage:** Stage A Installable PWA (`ADR-0001` §2)
**Date:** `2026-12-09` (UTC) · **Owner Gate:** Kavin (no automated logins, accounts, or deployments)

## Executive Summary

- **Architecture:** NotEnoughNotes ships as a zero-backend, offline-first static Single-Page Application (SPA) and
  installable Home Screen Progressive Web App (`manifest.webmanifest`, Workbox `sw.js`, and `dist/_headers` emitted by
  `vite.config.ts` and `scripts/csp.ts`).
- **Primary Host Recommendation:** **Cloudflare Pages (Free, `$0`)** is recommended as the primary production host
  because it natively serves `dist/_headers` (required so URL-loaded Web Workers receive HTTP `Content-Security-Policy`
  headers, `frame-ancestors 'none'`, and `Cross-Origin-Opener-Policy: same-origin`), provides **unlimited free static
  asset bandwidth** for the opt-in `~83 MB` on-device handwriting recognition (HWR) download, and matches our
  `<= 20 MB` model shard size (`B10`) under its `25 MiB` per-file cap. **Netlify (Free, `$0`)** is the secondary
  fallback (identical `dist/_headers` support, but capped by monthly usage credits/bandwidth). **GitHub Pages** is
  **not recommended** for production because it ignores `dist/_headers`, leaves Web Workers without HTTP CSP, and
  enforces a fixed 10-minute cache on `sw.js`.
- **Google Cloud OAuth Production Gate:** Before public release, Kavin adds the chosen HTTPS origin (`https://<host>`)
  and redirect URI (`https://<host>/`) to his existing Google Cloud **Web application** OAuth client (`SP1a`, created
  `2026-12-08`) and clicks **Publish app** to move the consent screen from `Testing` to **In production** so user
  authorizations do not expire every `7 days`. Because `drive.file`, `openid`, and `email` are all **non-sensitive**
  scopes, publishing to Production requires **no mandatory app verification** and **no paid CASA security assessment**.
- **Hard Stop Policy (`AGENTS.md`, `R2`, `R7`):** No worker or script ever logs into a cloud service, creates a hosting
  account, or runs a deploy/push command (`wrangler`, `netlify`, `git push`). All account, OAuth, and deployment actions
  are performed by Kavin after reviewing the questions in `docs/notes/H1.md`.

---

## 1. Free Static Hosting Comparison (`$0`, No Paid Services)

Every claim below cites an official documentation URL verified via read-only GET on `2026-12-09` (`R1`, `R6`), or is
explicitly marked **(unverified)**.

### 1.1 Why Custom HTTP Security Headers (`dist/_headers`) Are Mandatory

1. **Worker CSP coverage (`ADR-0002` §10, `ARCHITECTURE.md` §13):** Per the W3C / MDN Content Security Policy guide
   ([MDN CSP Guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP), accessed `2026-12-09`), an HTML
   `<meta http-equiv="Content-Security-Policy">` tag governs only the document and `blob:` workers that inherit from it;
   URL-loaded Web Workers (`src/workers/{search,recognition,export,thumbs}.ts` and `assets/pdf.worker.min-*.mjs`) are
   governed **only** by the HTTP `Content-Security-Policy` response header served on their own `.js`/`.mjs` script
   responses.
2. **Document framing & isolation (`S1` R2, `scripts/csp.ts`):** The `frame-ancestors 'none'` directive is ignored
   inside `<meta>` tags and works only in an HTTP `Content-Security-Policy` response header. In addition, `S1` requires
   four companion HTTP response headers on every path (`/*`):
   - `Referrer-Policy: no-referrer`
   - `X-Content-Type-Options: nosniff`
   - `Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=(), usb=()`
   - `Cross-Origin-Opener-Policy: same-origin`
3. **Service Worker & immutable asset caching (`B14`):** `/index.html`, `/sw.js`, and `/manifest.webmanifest` must send
   `Cache-Control: no-cache` so updates reach iPads immediately, while content-hashed `/assets/*` bundles send
   `Cache-Control: public, max-age=31536000, immutable`.

### 1.2 Structured Comparison Matrix

| Dimension | Cloudflare Pages (Free) | Netlify (Free / Starter) | GitHub Pages (Free) |
|---|---|---|---|
| **Cost** | **`$0 / month`** ([Cloudflare Pages Pricing](https://developers.cloudflare.com/pages/functions/pricing/), accessed `2026-12-09`). | **`$0 / forever`** ([Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`). | **`$0 / month`** for public repositories ([GitHub Pages Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), accessed `2026-12-09`). |
| **HTTPS & Default Origin** | Automatic TLS on `https://<project>.pages.dev` + up to `100` custom domains/project ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). Root origin (`NEN_BASE=/`). | Automatic TLS on `https://<site>.netlify.app` + custom domains ([Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`). Root origin (`NEN_BASE=/`). | Automatic TLS on `https://<user>.github.io/<repo>/` (or root user site `https://<user>.github.io/`) ([About GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages), accessed `2026-12-09`). |
| **Custom HTTP Headers (`dist/_headers`)** | **Native support.** Parses `dist/_headers` directly and never serves `_headers` as a static asset; supports up to `100` header rules and `2,000` characters/line ([Cloudflare Headers](https://developers.cloudflare.com/pages/configuration/headers/) & [Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). | **Native support.** Parses `dist/_headers` in the publish directory (`dist/`) and applies all security and `Cache-Control` rules ([Netlify Custom Headers](https://docs.netlify.com/routing/headers/), accessed `2026-12-09`). | **Unsupported.** Ignores `dist/_headers`; provides no custom HTTP response header configuration. Worker scripts lack HTTP CSP, `frame-ancestors 'none'`, `COOP`, `Permissions-Policy`, and `X-Content-Type-Options`. |
| **`sw.js` & Asset `Cache-Control`** | Honors `Cache-Control: no-cache` on `/index.html`, `/sw.js`, `/manifest.webmanifest` and `immutable` on `/assets/*` via `dist/_headers` ([Cloudflare Headers](https://developers.cloudflare.com/pages/configuration/headers/), accessed `2026-12-09`). | Honors `Cache-Control: no-cache` on `/index.html`, `/sw.js`, `/manifest.webmanifest` and `immutable` on `/assets/*` via `dist/_headers` ([Netlify Custom Headers](https://docs.netlify.com/routing/headers/), accessed `2026-12-09`). | Cannot override `Cache-Control`; enforces a fixed 10-minute (`max-age=600`) CDN cache on `sw.js` and `index.html` (`docs/notes/B14.md`; exact `max-age=600` header value **(unverified)** via live probe). |
| **Per-File Size & File Count Caps** | **`25 MiB` max per file**, **`20,000` files per site** on Free ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). Matched by `B10` (`PART_BYTES = 20_000_000` in `scripts/fetch-models.ts`): largest shard is `20.0 MB` (`19.07 MiB`), ORT wasm is `14.8 MB`, total files `< 400`. | No `25 MiB` static file cap documented in routing/limits pages **(exact single-file ceiling unverified in public docs)**. | **`1 GB` max published site size**, `1 GB` recommended source repo limit ([GitHub Pages Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), accessed `2026-12-09`); Git blobs `> 100 MiB` blocked if committed to a branch. |
| **Monthly Bandwidth & Build Quotas** | **Unlimited free static asset requests & bandwidth** ([Cloudflare Pages Pricing](https://developers.cloudflare.com/pages/functions/pricing/), accessed `2026-12-09`). `500` builds/month, `1` concurrent build, `20-minute` build timeout ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). | Credit-based Free plan caps usage at **`300 credits/month`** (`20 credits/GB` bandwidth = `15 GB/month` max if all credits go to bandwidth, `15 credits`/prod deploy, `2 credits/10k` web requests, `1` concurrent build; [Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`; legacy Free Starter allowed `100 GB/month` bandwidth and `300` build minutes/month). | **`100 GB/month` soft bandwidth limit**, **`10 builds/hour` soft limit** (custom GitHub Actions workflows exempt), `10-minute` deployment timeout ([GitHub Pages Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), accessed `2026-12-09`). |
| **Routing & Service-Worker Scope** | Hash routing (`#/…`) needs zero server SPA rewrites. Default root scope (`NEN_BASE=/`). | Hash routing (`#/…`) needs zero server SPA rewrites. Default root scope (`NEN_BASE=/`). | Project sites run under a subpath (`NEN_BASE=/<repo>/`), shifting SW scope and requiring a trailing-slash subpath in OAuth redirect URIs (`https://<user>.github.io/<repo>/`). |
| **Instant Rollback** | **Yes:** 1-click rollback to any of the `100` most recent production deployments ([Cloudflare Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/), accessed `2026-12-09`). | **Yes:** 1-click "Publish deploy" on any prior production deploy ([Netlify Manage Deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/), accessed `2026-12-09`). | **Via Git / Actions:** Revert commit or re-run a prior GitHub Actions deployment workflow. |
| **Verdict** | **Recommended Primary Host** | **Recommended Secondary Fallback** | **Not Recommended for Production** |

### 1.3 Host Recommendation

1. **Primary Recommendation — Cloudflare Pages (Free):**
   - Natively enforces our generated `dist/_headers` file (`5` path blocks, `<= 385` chars/line vs Cloudflare's
     `100`-rule and `2,000`-char limits), ensuring every URL-loaded Web Worker (`search`, `recognition`, `export`,
     `thumbs`, and `pdf.worker`) runs under the strict `ADR-0002` §10 HTTP CSP and that `/sw.js` and `/index.html`
     always revalidate (`Cache-Control: no-cache`).
   - Serves static assets with **free, unlimited bandwidth and requests**, so opt-in downloads of the self-hosted
     `~83 MB` English HWR bundle (`public/models/` + `public/ort/1.31.1/`) never burn a monthly credit or bandwidth
     quota.
   - `scripts/fetch-models.ts` (`B10`, `ADR-0005` §6) already splits `.onnx` weights into `<= 20,000,000`-byte
     (`19.07 MiB`) parts specifically to stay comfortably below Cloudflare Pages' `25 MiB` per-file ceiling.
2. **Secondary Fallback — Netlify (Free):**
   - Natively parses the exact same `dist/_headers` file at the root of `dist/` and provides a clean
     `https://<site>.netlify.app` root origin with instant deploy rollbacks.
   - Kept as secondary fallback only because Netlify's current Free plan caps usage at `300 credits/month` (`<= 15 GB`
     bandwidth if all credits go to bandwidth, or `100 GB/month` on legacy Starter accounts), which repeated `~83 MB`
     HWR model downloads or heavy PDF/asset traffic could exhaust.
3. **Why GitHub Pages Is Not Recommended for Production:**
   - GitHub Pages ignores `dist/_headers` and offers no custom HTTP response header mechanism. Deploying there drops
     worker script CSP coverage (`ADR-0002` §10), `frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin`,
     `Permissions-Policy`, and `X-Content-Type-Options: nosniff`, and subjects `/sw.js` to a 10-minute CDN cache window.
   - In addition, a project site (`https://<user>.github.io/<repo>/`) requires building with `NEN_BASE=/<repo>/` instead
     of root scope `/`.

---

## 2. Hard Stop Gate — Owner Host Choice & Approval (`R2`, `R5`, `R7`)

> [!IMPORTANT]
> **Non-Negotiable Safety Boundary (`AGENTS.md`):** No agent, script, or automated workflow may ever create a hosting
> or cloud account, log into Cloudflare / Netlify / GitHub / Google Cloud, store credentials, or run `wrangler`,
> `netlify`, `gh`, or `git push`.

Before any public or preview deployment takes place, the worker records the exact owner questions in `docs/notes/H1.md`
(and in the `worker_done` summary) for the coordinator to relay to Kavin:

1. **Static host choice:** Confirm **Cloudflare Pages (Free)** (recommended primary) or **Netlify (Free)** (fallback),
   and share the chosen production origin URL (`https://<project>.pages.dev`, `https://<site>.netlify.app`, or custom
   domain).
2. **Google Cloud OAuth origin & redirect URI:** Add the chosen HTTPS origin (`https://<host>`) to **Authorised
   JavaScript origins** and `https://<host>/` (with trailing slash) to **Authorised redirect URIs** on the existing Web
   application OAuth client (`SP1a`, created `2026-12-08`).
3. **OAuth consent screen to Production:** Move the Google Auth Platform Audience **Publishing status** from `Testing`
   to **In production** (**Publish app**) so user grants do not expire every `7 days`.
4. **Client ID injection & deploy approval:** Confirm the public `VITE_GOOGLE_CLIENT_ID` is configured in uncommitted
   `.env.local` (or the host's build environment) and either deploy `dist/` yourself or explicitly approve the preview /
   production deployment method.
5. **Real-iPad verification (`docs/IPAD_CHECKLIST.md`):** Run Sessions 1–8 on the physical iPad and return the completed
   checklist tables plus exported `.nentrace.json` traces.

---

## 3. Build, Release, Update, Backup & Rollback Runbook

### 3.1 Exact Production Build & Verification Sequence

Run every command from the repository root in bash (on Windows, use the equivalent environment setup or WSL/Git Bash
with Node `>= 26.14.0` and `npm@11.21.3`):

```sh
# 1. Load Node 26.14.0 / npm 11.21.3 from nvm and install locked dependencies
. scripts/env.sh
npm ci

# 2. Populate self-hosted HWR model shards (<= 20 MB each) and ONNX Runtime Web wasm
#    into gitignored public/models/ and public/ort/1.31.1/ (ADR-0005 §6, B10).
#    Verifies SHA-256 of every file and shard against scripts/models.lock.json.
npm run fetch:models
npm run fetch:models -- --check

# 3. Configure the public Google OAuth Web Client ID in uncommitted .env.local
#    (NEVER put a client_secret, API key, or token in .env.local; .gitignore excludes .env*)
cp -n .env.example .env.local
# Edit .env.local and set:
# VITE_GOOGLE_CLIENT_ID=<your-web-client-id>.apps.googleusercontent.com

# 4. (When cutting a new version) Update "version" in package.json (__NEN_APP_VERSION__),
#    then regenerate and verify third-party license notices (B13 R8, S1 R3):
npm run gen:licenses
npm run check:deps

# 5. Build production dist/ and run the dist security & bundle budget gates:
nice -n 10 npm run build
nice -n 10 npm run check:dist
nice -n 10 npm run check:bundle
```

#### What Each Gate Verifies

- **`npm run fetch:models` (`scripts/fetch-models.ts`):** Copies `ort-wasm-simd-threaded.wasm` (`14.8 MB`) and
  `ort-wasm-simd-threaded.mjs` (`22.6 KB`) into `public/ort/1.31.1/` and downloads (or copies from
  `${XDG_CACHE_HOME:-$HOME/.cache}/NotEnoughNotes/models`) `Xenova/trocr-small-handwritten` `@ 02bea33`, splitting files
  `> 20,000,000 B` into `.part0`, `.part1`, … under `public/models/trocr-small-handwritten/02bea33/` and verifying every
  full-file and per-part SHA-256 against `scripts/models.lock.json`. During `npm run build`, Vite copies
  `public/models/` and `public/ort/` into `dist/` so they are served from the same origin, while `vite.config.ts`
  excludes `models/**` and `ort/**` from the Workbox precache (`globIgnores`).
- **`VITE_GOOGLE_CLIENT_ID` injection (`src/app/sync/env.ts`):** Read at build time from
  `import.meta.env.VITE_GOOGLE_CLIENT_ID`. If left empty, all Google Drive sign-in controls stay hidden and the app
  runs as a 100% local-only notebook app. The OAuth Web Client ID is a public identifier (`ADR-0004` §2); **no
  `client_secret` exists anywhere in the app**.
- **`npm run check:dist` (`scripts/check-dist.ts`, `B14`, `B7`, `S1`):**
  1. Verifies `index.html`, `manifest.webmanifest`, `sw.js`, `.vite/manifest.json`, `dist/_headers`, and all four
     `pdfjs/{cmaps,standard_fonts,wasm,iccs}/` directories exist in `dist/`.
  2. Verifies `dist/_headers` is byte-for-byte identical to `formatHeadersFile()` from `scripts/csp.ts`, starts with a
     `/*` block containing all 5 `HTTP_SECURITY_HEADERS` (`Content-Security-Policy` with `frame-ancestors 'none'`,
     `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and
     `Cross-Origin-Opener-Policy: same-origin`), and is **never** precached in `sw.js`.
  3. Verifies `index.html` contains exactly one `<meta http-equiv="Content-Security-Policy">` matching `CSP_POLICY` and
     `<meta name="referrer" content="no-referrer">`, and that no HTML file in `dist/` contains an inline `<script>`,
     inline `on*` event handler, or `javascript:`/`vbscript:` URL (`S1`).
  4. Scans every script in `dist/` for unguarded `eval(` or `new Function(` calls (`0` allowed, apart from
     `@pdf-lib/fontkit`'s dead-code `Function.prototype.bind || …` polyfill guard).
  5. Scans every text asset in `dist/` for forbidden tokens: E2E hook `__nen`, `SP1_DIST_MARKER` (`VITE_NEN_SP1`),
     Google OAuth client secret prefix `GOCSPX-`, `client_secret` assignments, Google API keys (`AIza…`), OAuth access
     or refresh tokens (`ya29.…`, `1//0…`), PEM private keys, `.env*` files, source maps (`*.map`), `harness.html`, and
     `quickjs-eval.*`.
- **`npm run check:bundle` (`scripts/check-bundle.ts`, `ADR-0007` §7):**
  - Verifies Initial Library JS (entry + static closure of `src/app/library/index.tsx`) `<= 200.0 KB` gzip.
  - Verifies Editor route chunk (`src/app/editor/index.tsx` static closure) `<= 250.0 KB` gzip.
  - Verifies total Workbox precache payload `<= 12.00 MB` raw uncompressed.

### 3.2 Deploying `dist/` on the Chosen Host (Owner Steps)

#### Option A: Cloudflare Pages (Recommended Primary)

- **Git-connected build settings (Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git):**
  - **Production branch:** `main`
  - **Build command:** `npm run fetch:models && npm run build && npm run check:dist && npm run check:bundle`
  - **Build output directory:** `dist`
  - **Environment variables (Production & Preview):**
    - `NODE_VERSION` = `26.14.0`
    - `VITE_GOOGLE_CLIENT_ID` = `<your-web-client-id>.apps.googleusercontent.com`
    - `NEN_BASE` = `/` (default; omit unless deploying under a subpath)
- **Direct Upload alternative (no Git repo connection required):**
  - Build locally using §3.1 (`dist/` verified by `check:dist` and `check:bundle`), then upload the `dist/` directory in
    **Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets** (or via `npx wrangler pages deploy dist`
    after Kavin authenticates on his own machine).

#### Option B: Netlify (Secondary Fallback)

- **Build settings:**
  - **Build command:** `npm run fetch:models && npm run build && npm run check:dist && npm run check:bundle`
  - **Publish directory:** `dist`
  - **Environment variables:** `NODE_VERSION=26.14.0` and
    `VITE_GOOGLE_CLIENT_ID=<your-web-client-id>.apps.googleusercontent.com`
- **Manual Drag-and-Drop / CLI alternative:** Upload the verified `dist/` folder via the Netlify Deploys UI or
  `netlify deploy --prod --dir=dist`.

#### Post-Deploy Live Header Verification (`S1` Owner Check)

Once deployed to `https://<origin>`, verify from any terminal that the live CDN serves the exact `dist/_headers` rules
(replace `<origin>` with your host domain and `<asset>` with any `.js` filename from `dist/assets/`):

```sh
curl -sSI "https://<origin>/" \
  | grep -iE '^(content-security-policy|x-content-type-options|referrer-policy|permissions-policy):'
curl -sSI "https://<origin>/" | grep -iE '^cross-origin-opener-policy:'
curl -sSI "https://<origin>/index.html" | grep -iE '^cache-control:'
curl -sSI "https://<origin>/sw.js" | grep -iE '^(content-security-policy|cache-control):'
curl -sSI "https://<origin>/manifest.webmanifest" | grep -iE '^cache-control:'
curl -sSI "https://<origin>/assets/<asset>" \
  | grep -iE '^(content-security-policy|x-content-type-options|cache-control):'
```

Expected results (`docs/notes/S1.md`):
- All five `/*` security headers appear byte-for-byte on `/`, `/sw.js`, and `/assets/<asset>` (with
  `Content-Security-Policy` ending in `frame-ancestors 'none'`, and no duplicate/second CSP header added by the host).
- `/index.html`, `/sw.js`, and `/manifest.webmanifest` return `Cache-Control: no-cache`.
- `/assets/<asset>` returns `Cache-Control: public, max-age=31536000, immutable`.

### 3.3 How Updates Reach Users (`B14` `APP-1` Lifecycle)

1. **Background download without mid-work interruption (`vite.config.ts`, `src/main.tsx`):**
   - `sw.js` is built with Workbox `generateSW` (`registerType: 'prompt'`, `skipWaiting: false`, `clientsClaim: false`).
   - Update checks run automatically at app launch, when returning online or to the foreground, every `1 hour`
     (`SW_UPDATE_CHECK_INTERVAL_MS` in `src/app/pwa/updateCadence.ts`), and on demand in **Settings → Sync & storage →
     Check for updates** (`pwaStatus.checkForUpdate()`).
   - When a new deployment is detected, the new Service Worker downloads and precaches the updated assets in the
     background, then enters the `waiting` state (`pwaStatus.notifyNeedRefresh()`). It **never** calls `skipWaiting()`
     on its own.
2. **Shared idle gate (`src/app/pwa/idleGate.ts`, `src/app/pwa/updateController.ts`):**
   - `bindUpdateController` waits until `services.idle.isIdle()` is `true`, which requires all four conditions to hold
     simultaneously:
     1. **No pen or touch contact + quiet window:** `!scheduler.inContact` and `activePointers.size === 0` continuously
        for at least `150 ms` (`IDLE_QUIET_MS = 150`).
     2. **All local edits durable:** `docStore.status() === 'saved'`.
     3. **No text editing or IME composition:** `document.activeElement` is not an `input`, `textarea`, `select`, or
        `[contenteditable="true"]` element, and no `compositionstart` session is active.
     4. **No active feature blocker (`IdleBlocker`):** no audio recording or playback (`B8`), no PDF import or export
        (`B7`), and no `.nenbackup` import or export (`B11v`) is running.
3. **Non-modal `Update ready` banner & `2 s` flush guard (`src/app/pwaEvents.ts`):**
   - Only when `idle.isIdle()` is `true` does the app surface the quiet `Update ready` `SafetyBanner` (**Reload** /
     **Later**). Once visible, the banner stays mounted if the user touches the screen so the **Reload** button never
     shifts away under the finger; tapping **Later** dismisses the prompt for that waiting worker
     (`pwa.dismissUpdate()`).
   - When the user taps **Reload**, `pwaStatus.applyUpdate()` first runs `flushBeforeReload(docStore, 2000)`
     (`RELOAD_FLUSH_TIMEOUT_MS = 2_000`). If `docStore.flush()` fails or takes longer than `2 s`, the update aborts
     (`'aborted'`) without messaging the waiting worker (preserving invariants `D1` and `D7`).
   - Once `flushBeforeReload` resolves `true`, the app sends `SKIP_WAITING` to the waiting Service Worker and reloads
     the page exactly once on `controllerchange` (or after the `2 s` `PWA_CONTROLLING_FALLBACK_MS` timer).
4. **Sibling tabs & `vite:preloadError` (`T9a`, `B14`):**
   - If a user has multiple tabs open and one tab activates the new Service Worker, sibling tabs that already had a
     controller at boot receive `controllerchange` (or catch an online `vite:preloadError` if they lazily import a chunk
     from the old build). They never auto-reload; instead they flush `DocStore` and show the non-modal `SafetyBanner`
     `"NotEnoughNotes was updated in another tab"` whose **Reload** button also runs `flushBeforeReload` before
     reloading.

### 3.4 User Backup & Rollback Procedures

#### User Backups (Three Independent Layers)

1. **Full-Library Portable Archive (`.nenbackup`, `SYNC-5`, `B11v`):**
   - In **Settings → Sync & storage → Export backup** (or Sync status popover → **Export backup**), the user exports the
     entire library (all notebooks, pages, folders, `#tags`, Smart Views, reusable Elements `B3e`, images, PDFs, and
     audio recordings) into a single ZIP-based `.nenbackup` file with SHA-256 integrity checksums (up to `512 MiB`
     uncompressed / `65,535` files).
   - Re-importing via **Settings → Sync & storage → Import backup** or **Library → `+ New` → Import .nen** validates all
     checksums before mutating IndexedDB (`S1` surface 5, `Q3` `B11v`).
2. **Single-Notebook Archive (`.nen`, `B7`, `B2w` `D7`):**
   - In **Editor → Share & export → NotEnoughNotes notebook (.nen)**, exports a single notebook and its assets.
   - If IndexedDB ever experiences a persistent write failure, the persistent **Can't save** `SafetyBanner` provides a
     1-tap **Export notebook** action that builds a lossless `.nen` archive directly from in-memory Yjs state (`D7`).
3. **Annotated Vector PDFs (`PDF-2`, `SYNC-3`, `B7`):**
   - Exported on demand via **Editor → Share & export → PDF** (WYSIWYG or Print-friendly) or written automatically to
     `NotEnoughNotes/Exports/<notebook title>.pdf` in Google Drive when **Export PDF backups** is enabled in Settings.

#### Rolling Back a Bad Deploy

1. **Instant CDN Rollback (Fastest, `< 10 s`):**
   - **Cloudflare Pages:** Open **Cloudflare Dashboard → Workers & Pages → `<project>` → Deployments** → locate the last
     known-good production deployment (Cloudflare retains the `100` most recent deployments plus the active production
     deployment) → click `⋯` → **Rollback to this deployment**
     ([Cloudflare Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/), accessed `2026-12-09`).
   - **Netlify:** Open **Netlify Dashboard → `<site>` → Deploys** → select the prior production deploy → click **Publish
     deploy**
     ([Netlify Manage Deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/), accessed
     `2026-12-09`).
2. **Git Tag / Commit Redeploy:**
   - Checkout the previous release tag (`git checkout <prior-tag-or-sha>`), run the build & verification sequence in
     §3.1, and deploy the resulting `dist/`.
3. **How Client Rollback After a Schema or Container Bump Protects User Data (`D4`, `ADR-0003` §8, `ADR-0004` §4 &
   §7.6):**
   - **Local & synced Yjs document schema guard (`D4`):** Every document (`lib`, `prefs`, `nb:<id>`, `pg:<id>`) carries
     `meta.schema`. If a rolled-back app build encounters a document written by a newer schema version
     (`meta.schema > currentSupportedSchema`), `DocStore` opens that document **strictly read-only** (`ADR-0003` §8,
     invariant `D4`):
     - If `lib` has a newer schema, the Library displays the read-only banner `library.readOnlyLibrary`
       (`"Update NotEnoughNotes to edit your library"`).
     - If an individual notebook or page has a newer schema, the Editor displays `state.readOnlyBanner`
       (`"This notebook was edited in a newer version of NotEnoughNotes — read-only"`), disables destructive editing
       tools, and blocks `SyncEngine` from pushing that document (`ADR-0004` §6.7 & §7.6).
   - **Drive `NEN1` container version guard (`ADR-0004` §4 & §7.5, `Q3` `S8`):** If a rolled-back client encounters a
     `sync/v2/` folder or a `NEN1` container file whose version, kind, or codec is newer than v1 (`unsupported`), the
     decoder never throws and never corrupts local data: it leaves the unsupported file unapplied in `sync.unapplied`,
     halts pushes if `sync/v2/` is present, and surfaces `sync.updateRequired` (`"Update NotEnoughNotes to sync"`) or
     `sync.notebookUpdateRequired` (`"Update NotEnoughNotes to sync this notebook"`) until the app is updated again.

---

## 4. Google Cloud OAuth Web Client & Production Consent Screen Setup

### 4.1 Current Project State (`R5`, `docs/notes/B11w.md` §SP1)

- On `2026-12-08`, Kavin created the Google Cloud project and the **Web application** OAuth 2.0 Client ID for `SP1a`:
  - **Billing:** Unlinked (`$0` Standard quota tier: `1,000,000` units/minute per project and `325,000` units/minute per
    user; a 15-second foreground sync poll uses `~400` units/minute, `< 0.13%` of the per-user quota;
    [Drive API Quotas](https://developers.google.com/workspace/drive/api/guides/quotas) and
    [Workspace Quota Tiers](https://developers.google.com/workspace/guides/quota-usage-tiers), accessed `2026-12-09`).
  - **Consent screen:** `External` user type, currently in **`Testing`** publishing status.
  - **Configured scopes (`S1` R1):** `https://www.googleapis.com/auth/drive.file`, `openid`, and `email`
    (`https://www.googleapis.com/auth/userinfo.email`).
  - **Configured origins / redirects (`SP1a`):** Authorised JavaScript origin `http://localhost:5878` and Authorised
    redirect URI `http://localhost:5878/`.

### 4.2 Why Publishing to `In production` Is Mandatory (`R3` Verification)

Per Google's official OAuth documentation (verified `2026-12-09` for Ruling `R3`):

1. **The 7-day `Testing` expiration affects both `ADR-0004` §13.1 token-response redirects and refresh tokens:**
   - Google's **Manage App Audience** documentation
     ([Google Cloud Help 15549945](https://support.google.com/cloud/answer/15549945?hl=en), accessed `2026-12-09`)
     states under *Publishing status → Testing*:
     > *"Authorizations by a test user will expire seven days from the time of consent. If your OAuth client requests an
     > offline access type and receives a refresh token, that token will also expire. … The only exception to this
     > behavior is if your app requests a subset of the following: name, email address, and user profile (through the
     > `userinfo.email`, `userinfo.profile`, `openid` scopes or their OpenID Connect equivalents). … If your app
     > requests any other OAuth scopes, then this exception does not apply."*
   - Google's **Using OAuth 2.0 to Access Google APIs** guide
     ([Google OAuth 2.0 Docs](https://developers.google.com/identity/protocols/oauth2#expiration), accessed
     `2026-12-09`) likewise confirms that an External project in `Testing` expires refresh tokens after `7 days`
     whenever any scope beyond `openid`/`email`/`profile` is requested.
   - **Impact on `ADR-0004` §13.1 (`WebTokenAuth`):** Because NotEnoughNotes requests
     `https://www.googleapis.com/auth/drive.file`, leaving the project in `Testing` causes the **user's underlying OAuth
     authorization grant itself** to expire `7 days` after consent. While each browser access token lasts `1 hour`
     (`expires_in=3599`), silent renewal (`prompt=none`) depends on an active consent grant; once the 7-day `Testing`
     authorization expires, `prompt=none` fails with `interaction_required` / `consent_required` and forces the user to
     click through the Google consent screen again every week (and caps the project at 100 test users). In Stage B
     (`B15`), `Testing` also revokes the iOS Keychain `refresh_token` every 7 days.
2. **Zero verification or CASA fees for `drive.file` + `openid` + `email` in Production:**
   - Google's **Choose Google Drive API scopes** guide
     ([Drive API Scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), accessed
     `2026-12-09`) classifies `https://www.googleapis.com/auth/drive.file` under **Non-sensitive scopes** (*"Create new
     Drive files, or modify existing files, that you open with an app"*). `openid` and `email` are likewise
     non-sensitive identity scopes
     ([Google Cloud Help 15549945](https://support.google.com/cloud/answer/15549945?hl=en), accessed `2026-12-09`).
   - Google's **OAuth App Verification Help Center**
     ([Google Cloud Help 13463073](https://support.google.com/cloud/answer/13463073?hl=en), accessed `2026-12-09`)
     states:
     > *"Apps that request access to scopes categorized as sensitive or restricted must complete Google's OAuth app
     > verification before being granted access. … If your app utilizes only non-sensitive scopes, it is not mandatory
     > for your app to complete the app verification process. However, if you want your app to display an app name and
     > logo on the OAuth consent screen, you will need to complete a lighter-weight verification process known as
     > 'brand-verification'."*
   - Paid CASA (Cloud Application Security Assessment) audits apply only to **restricted** scopes such as full `drive`
     or `drive.readonly` ([Google Cloud Help 13465431](https://support.google.com/cloud/answer/13465431?hl=en) and
     [Drive API Scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), accessed
     `2026-12-09`), which NotEnoughNotes never requests.

### 4.3 Step-by-Step Instructions for Kavin (Google Cloud Console)

1. **Open the existing Google Cloud project:**
   - Sign into `https://console.cloud.google.com/` and select the project created for `SP1a` on `2026-12-08`.
   - Confirm in **Billing** that no billing account is linked, and in **APIs & Services → Enabled APIs & services** that
     **Google Drive API** is enabled on the default **Standard tier** (`$0`).
2. **Verify scopes in Google Auth Platform → Data Access:**
   - Open **Google Auth Platform** (or **APIs & Services → OAuth consent screen**) → **Data Access**.
   - Confirm that **only** these three non-sensitive scopes are listed:
     - `https://www.googleapis.com/auth/drive.file`
     - `openid`
     - `.../auth/userinfo.email` (`email`)
   - Ensure no sensitive or restricted Drive scopes (`drive`, `drive.readonly`, `drive.metadata*`) and no
     `drive.appdata` scope are present (`S1` R1, `R6`).
3. **Publish the consent screen to Production (`Google Auth Platform → Audience`):**
   - Open **Google Auth Platform → Audience**.
   - Under **Publishing status** (currently `Testing`), click **Publish app** and confirm **Push to production**
     ([Google Cloud Help 15549945](https://support.google.com/cloud/answer/15549945?hl=en), accessed `2026-12-09`).
   - The status changes immediately to **In production**, removing the 7-day authorization expiry. (Brand verification
     for an uploaded logo is optional; if skipped, do not upload an app logo on the Branding page so sign-in proceeds
     immediately without waiting for brand review;
     [Google Cloud Help 15549049](https://support.google.com/cloud/answer/15549049?hl=en), accessed `2026-12-09`.)
4. **Add the production HTTPS origin & redirect URI (`Google Auth Platform → Clients`):**
   - Open **Google Auth Platform → Clients** (or **APIs & Services → Credentials**) and click your existing **Web
     application** OAuth 2.0 Client.
   - Under **Authorised JavaScript origins**, keep `http://localhost:5878` (for local `SP1a`) and click **+ Add URI**:
     - `https://<your-chosen-host-domain>` (exact origin, **no** trailing slash, e.g.
       `https://notenoughnotes.pages.dev`).
   - Under **Authorised redirect URIs**, keep `http://localhost:5878/` and click **+ Add URI**:
     - `https://<your-chosen-host-domain>/` (**with** a trailing slash — `src/app/sync/env.ts` `readRedirectUri()` sends
       `window.location.origin + import.meta.env.BASE_URL`, which is `https://<host>/` when `NEN_BASE=/`).
   - *(Optional for preview / Tailscale `SP1b` testing before public release)*: Also add your preview or Tailscale HTTPS
     origin (`https://<preview-or-tailnet-host>`) and redirect URI (`https://<preview-or-tailnet-host>/`).
   - Click **Save** and wait 2–5 minutes for Google's OAuth configuration to propagate.
5. **Supply `VITE_GOOGLE_CLIENT_ID` for the build:**
   - Copy the **Client ID** (`xxxx.apps.googleusercontent.com`) into uncommitted `.env.local` (and into the Cloudflare
     Pages / Netlify environment variables if using Git-connected builds). Never copy or store the Client Secret.

---

## 5. Real-iPad HTTPS Testing Before Public Release & Stage B (`B15`) Preview Note

iPadOS Safari and Home Screen WebClips require a **secure context (HTTPS)** on a non-localhost origin for Service Worker
registration (`navigator.serviceWorker`), WebCrypto (`crypto.subtle.digest`), persistent storage
(`navigator.storage.persist()`), Screen Wake Lock (`navigator.wakeLock`), and Google OAuth redirects (`ADR-0001` §6).
Below are three owner-operated HTTPS paths Kavin can use to test on his physical iPad before announcing a public URL:

### 5.1 Three Owner-Operated HTTPS Paths for Physical-iPad Testing

| Path | Best For | How Kavin Sets It Up | Google OAuth (`SP1b`) Compatible? |
|---|---|---|---|
| **(a) Private / Unlisted Preview Deploy on Chosen Free Host** | Full end-to-end testing (PWA install, `dist/_headers`, Service Worker, and live `SP1b` Google OAuth). | Deploy `dist/` to a preview branch on Cloudflare Pages (`https://<branch>.<project>.pages.dev`) or Netlify (`https://deploy-preview-<n>--<site>.netlify.app`) ([Cloudflare Preview Deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/), accessed `2026-12-09`). Add that exact preview URL to the OAuth client's Authorised JavaScript origins and redirect URIs (`https://<preview-domain>/`). | **Yes** (public `.pages.dev` / `.netlify.app` TLS domain accepted by Google OAuth). |
| **(b) Local LAN `vite preview --host` with `mkcert` Root CA** | Fast local iteration & offline-first testing (Apple Pencil telemetry, palm shield, 500-page PDF soak, audio, Service Worker, `storage.persist()`). | 1. On the laptop, install [`mkcert`](https://github.com/FiloSottile/mkcert) (accessed `2026-12-09`), run `mkcert -install`, and generate a cert for the laptop's LAN IP (`mkcert 192.168.x.x localhost`).<br>2. Run `mkcert -CAROOT` to locate `rootCA.pem`, copy `rootCA.pem` to the iPad (AirDrop or Files), and install the profile in **Settings → General → VPN & Device Management**.<br>3. Enable full trust in **Settings → General → About → Certificate Trust Settings → Enable Full Trust for Root Certificates** ([Apple Support 102390](https://support.apple.com/en-us/102390), accessed `2026-12-09`).<br>4. Serve `dist/` over HTTPS on port `5900` (`npx vite preview --host 0.0.0.0 --port 5900 --strictPort` with TLS cert/key configured locally). | **No for raw LAN IPs** (Google Cloud OAuth Web clients reject private LAN IP addresses in Authorised Redirect URIs; use Path (a) or (c) for `SP1b`). |
| **(c) Tailscale HTTPS (`tailscale serve`) on Owner's Tailnet** | Private testing across devices on Kavin's personal tailnet, including live Google OAuth `SP1b`, without exposing the site publicly. | 1. Start the local preview server: `. scripts/env.sh && npx vite preview --port 5900 --strictPort`.<br>2. On the same machine with Tailscale connected and MagicDNS + HTTPS certificates enabled, run `tailscale serve --bg 5900` to expose `https://<machine>.<tailnet>.ts.net` **(exact Tailscale CLI flags and Let's Encrypt provisioning marked `(unverified)` per `R6`)**.<br>3. Open `https://<machine>.<tailnet>.ts.net` on the iPad (connected to the same tailnet) and add that `*.ts.net` origin + `https://<machine>.<tailnet>.ts.net/` redirect URI in Google Cloud Console. | **Yes** (`*.ts.net` uses a valid public TLS certificate and domain suffix). |

### 5.2 Note on Stage B (`B15`) Zero-Cost Native Shell Sideloading (`ADR-0001` §4)

- **Stage A (this guide) ships first and permanently:** The installable Home Screen PWA has **zero certificate expiry**,
  instant Service Worker updates, and `100%` of NotEnoughNotes' authoring, PDF, audio, search, HWR, and Google Drive
  sync features.
- **What Stage B (`B15`) adds if approved later (`ADR-0001` §4, `docs/research/native-hybrid-delivery.md`):**
  - A thin Capacitor iOS wrapper (`~350` lines of Swift in `NotEnoughNotesViewController` + `PencilShellPlugin`, with
    zero business logic) adding native-only iPadOS hooks: `UIPencilInteraction` (**Apple Pencil double-tap** and
    **Pencil Pro squeeze**), `UICanvasFeedbackGenerator` barrel haptics,
    `preferredScreenEdgesDeferringSystemGestures`, native `ASWebAuthenticationSession` + PKCE Google OAuth with Keychain
    `refresh_token`, and `beginBackgroundTask` sync flush.
  - **Zero-cost (`$0`) build & sideload path:** The unsigned `.ipa` compiles on GitHub Actions `macos-latest` (`~3.5–5
    min` per build with Swift Package Manager) and is signed on-device using Kavin's free Apple Personal Team account
    (`7-day` signature expiry, `3-app` active sideload limit;
    [Apple Supported Capabilities](https://developer.apple.com/help/account/reference/supported-capabilities-ios/),
    accessed `2026-12-06` in `R4b`) via **SideStore + StosVPN + an iPadOS Shortcut automation** that refreshes the 7-day
    signature over Wi-Fi without weekly PC tethering **(third-party `SideStore` / `StosVPN` workflow marked
    `(unverified)` per `R6`)**.
  - **Permanent zero-expiry fallback:** Even if a user adopts Stage B, the **Stage A Home Screen PWA remains installed**
    on the iPad and syncs to the exact same `NotEnoughNotes/` Google Drive folder (`drive.file` in the same Google Cloud
    project), so a missed 7-day sideload refresh never locks the user out of their notes.
  - **Gate:** `B15` is **out of scope for `H1`** and starts only if Kavin gives his explicit approval after `H1`
    sign-off.
