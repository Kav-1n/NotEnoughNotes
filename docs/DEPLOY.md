# NotEnoughNotes — Production Install & Deploy Guide (`H1`)

**Product:** NotEnoughNotes ("Made by Kav1n") · **Stage:** Stage A Installable PWA (`ADR-0001` §2)
**Date:** `2026-12-09` (UTC) · **Owner Gate:** Kavin (no automated logins, accounts, or deployments)

## Executive Summary

- **Architecture:** NotEnoughNotes ships as a zero-backend, offline-first static Single-Page Application (SPA) and
  installable Home Screen Progressive Web App (`manifest.webmanifest`, Workbox `sw.js`, and `dist/_headers` emitted by
  `vite.config.ts` and `scripts/csp.ts`).
- **Owner Host & Release Decisions (Kavin, `2026-12-09`):**
  - **Host & Address:** **Cloudflare Pages (Free plan, `$0`)** at **`https://notenoughnotes.pages.dev`** (if Cloudflare
    assigns a different `*.pages.dev` subdomain when the project is created because `notenoughnotes` is taken, use the
    exact subdomain Cloudflare displays for every origin and redirect URI in §4.3).
  - **Go-Live Workflow (§3.2 Option A):** Git-connected Cloudflare Pages project with **Production branch** set to
    **`release`** (created `2026-12-09` at `14:33 UTC` at `CP-21`, commit `8f1a050`, matching
    `Kav1n/feat-notenoughnotes-ipad-app` on `origin`) and **Preview branch** set to **None**. The coordinator advances
    `release` **only** on Kavin's explicit OK, and **only forward** (fast-forward push of a checkpoint commit, never a
    force-push).
  - **Background Comparison (§1):** **Cloudflare Pages (Free)** natively serves `dist/_headers` (required so URL-loaded
    Web Workers receive HTTP `Content-Security-Policy` headers, `frame-ancestors 'none'`, and
    `Cross-Origin-Opener-Policy: same-origin`), provides **unlimited free static asset bandwidth** for the opt-in
    `~83 MB` on-device handwriting recognition (HWR) download, and matches our `<= 20 MB` model shard size (`B10`)
    under its `25 MiB` per-file cap. **Netlify (Free, `$0`)** is kept only as a secondary fallback (`300 credits/month`
    cap), and **GitHub Pages** is excluded for production because it ignores `dist/_headers` and caches `sw.js` for 10
    minutes.
- **Google Cloud OAuth Production Setup (`2026-12-09`):** On `2026-12-09`, Kavin confirmed that **Data Access** lists
  only `drive.file`, `openid`, and `userinfo.email` and added `https://notenoughnotes.pages.dev` (no trailing slash) and
  `https://notenoughnotes.pages.dev/` (with trailing slash, matching `readRedirectUri()` in `src/app/sync/env.ts`) to
  **Web client 1** alongside `http://localhost:5878` / `http://localhost:5878/`, and enters `NODE_VERSION` (`26.14.0`)
  and `VITE_GOOGLE_CLIENT_ID` in Cloudflare Pages (§3.2 step 4). Because Google Auth Platform requires the **Branding**
  page (**Authorized domains** `notenoughnotes.pages.dev`, **Application home page** `/about`, **Application privacy
  policy link** `/privacy`, and **Application terms of service link** `/terms`) to be saved before **Publish app**
  unlocks ([Google Cloud Help 15549049](https://support.google.com/cloud/answer/15549049?hl=en), accessed `2026-12-09`),
  Kavin adds `notenoughnotes.pages.dev` to **Authorized domains** and uses the **`Testing` + Test users** interim path
  (§4.3 step 4) today until task **`H2`** ships `/about`, `/privacy`, and `/terms` on `release`, then completes
  **Branding** (§4.3 step 3b) and clicks **Publish app** (§4.3 step 5). Because all three scopes are **non-sensitive**,
  moving to **In production** requires **no mandatory app verification** and **no paid CASA security assessment**.
- **Hard Stop Policy (`AGENTS.md`, `R2`, `R7`):** No worker or script ever logs into a cloud service, creates a hosting
  account, or runs a deploy/push command (`wrangler`, `netlify`, `git push`). All account and OAuth actions in
  Cloudflare and Google Cloud Console are performed by Kavin.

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
| **Cost** | **Free plan** (`$0 / month` label **(unverified)**; static asset requests are free and unlimited, and users have access to the Free plan by default: [Cloudflare Pages Pricing](https://developers.cloudflare.com/pages/functions/pricing/) & [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/), accessed `2026-12-09`). | **`$0 / forever`** ([Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`). | **`$0 / month`** for public repositories ([GitHub Pages Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), accessed `2026-12-09`). |
| **HTTPS & Default Origin** | Automatic TLS on `https://<project>.pages.dev` + up to `100` custom domains/project ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). Root origin (`NEN_BASE=/`). | Automatic TLS on `https://<site>.netlify.app` + custom domains ([Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`). Root origin (`NEN_BASE=/`). | Automatic TLS on `https://<user>.github.io/<repo>/` (or root user site `https://<user>.github.io/`) ([About GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages), accessed `2026-12-09`). |
| **Custom HTTP Headers (`dist/_headers`)** | **Native support.** Parses `dist/_headers` directly and never serves `_headers` as a static asset; supports up to `100` header rules and `2,000` characters/line ([Cloudflare Headers](https://developers.cloudflare.com/pages/configuration/headers/) & [Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). | **Native support.** Parses `dist/_headers` in the publish directory (`dist/`) and applies all security and `Cache-Control` rules ([Netlify Custom Headers](https://docs.netlify.com/routing/headers/), accessed `2026-12-09`). | **Unsupported.** Ignores `dist/_headers`; provides no custom HTTP response header configuration. Worker scripts lack HTTP CSP, `frame-ancestors 'none'`, `COOP`, `Permissions-Policy`, and `X-Content-Type-Options`. |
| **`sw.js` & Asset `Cache-Control`** | Honors `Cache-Control: no-cache` on `/index.html`, `/sw.js`, `/manifest.webmanifest` and `immutable` on `/assets/*` via `dist/_headers` ([Cloudflare Headers](https://developers.cloudflare.com/pages/configuration/headers/), accessed `2026-12-09`). | Honors `Cache-Control: no-cache` on `/index.html`, `/sw.js`, `/manifest.webmanifest` and `immutable` on `/assets/*` via `dist/_headers` ([Netlify Custom Headers](https://docs.netlify.com/routing/headers/), accessed `2026-12-09`). | Cannot override `Cache-Control`; enforces a fixed 10-minute (`max-age=600`) CDN cache on `sw.js` and `index.html` (`docs/notes/B14.md`; exact `max-age=600` header value **(unverified)** via live probe). |
| **Per-File Size & File Count Caps** | **`25 MiB` max per file**, **`20,000` files per site** on Free ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). Matched by `B10` (`PART_BYTES = 20_000_000` in `scripts/fetch-models.ts`): largest shard is `20.0 MB` (`19.07 MiB`), ORT wasm is `14.8 MB`, total files `< 400`. | No `25 MiB` static file cap documented in routing/limits pages **(exact single-file ceiling unverified in public docs)**. | **`1 GB` max published site size**, `1 GB` recommended source repo limit ([GitHub Pages Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), accessed `2026-12-09`); Git blobs `> 100 MiB` blocked if committed to a branch. |
| **Monthly Bandwidth & Build Quotas** | **Free, unlimited static asset requests** and **no additional charges for data transfer (egress) or throughput (bandwidth)** ([Cloudflare Pages Pricing](https://developers.cloudflare.com/pages/functions/pricing/) & [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/), accessed `2026-12-09`). `500` builds/month, `1` concurrent build, `20-minute` build timeout ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`). | Credit-based Free plan caps usage at **`300 credits/month`** (`20 credits/GB` bandwidth = `15 GB/month` max if all credits go to bandwidth, `15 credits`/prod deploy, `2 credits/10k` web requests, `1` concurrent build; [Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`). | **`100 GB/month` soft bandwidth limit**, **`10 builds/hour` soft limit** (custom GitHub Actions workflows exempt), `10-minute` deployment timeout ([GitHub Pages Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), accessed `2026-12-09`). |
| **Routing & Service-Worker Scope** | Hash routing (`#/…`) needs zero server SPA rewrites. Default root scope (`NEN_BASE=/`). | Hash routing (`#/…`) needs zero server SPA rewrites. Default root scope (`NEN_BASE=/`). | Project sites run under a subpath (`NEN_BASE=/<repo>/`), shifting SW scope and requiring a trailing-slash subpath in OAuth redirect URIs (`https://<user>.github.io/<repo>/`). |
| **Instant Rollback** | **Yes:** 1-click rollback to any of the `100` most recent production deployments ([Cloudflare Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/), accessed `2026-12-09`). | **Yes:** 1-click "Publish deploy" on any prior production deploy ([Netlify Manage Deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/), accessed `2026-12-09`). | **Via Git / Actions:** Revert commit or re-run a prior GitHub Actions deployment workflow. |
| **Verdict** | **Recommended Primary Host** | **Recommended Secondary Fallback** | **Not Recommended for Production** |

### 1.3 Host Recommendation & Owner Decision (Kavin, `2026-12-09`)

> **Owner Decision (`2026-12-09`):** Kavin selected **Cloudflare Pages (Free plan)** at
> **`https://notenoughnotes.pages.dev`** using **§3.2 Option A** (Git-connected production branch `release`, preview
> branches disabled). The comparison above is retained as architectural background, and **Netlify (Free)** remains the
> documented secondary fallback.

1. **Selected Primary Host — Cloudflare Pages (Free):**
   - Natively enforces our generated `dist/_headers` file (`5` path blocks, longest line `425` chars for the
     `Content-Security-Policy` header vs Cloudflare's `100`-rule and `2,000`-char/line limits), ensuring every
     URL-loaded Web Worker (`search`, `recognition`, `export`, `thumbs`, and `pdf.worker`) runs under the strict
     `ADR-0002` §10 HTTP CSP and that `/sw.js` and `/index.html` always revalidate (`Cache-Control: no-cache`).
   - Serves static assets with **free, unlimited requests** and **no charges for egress or bandwidth**
     ([Cloudflare Pages Pricing](https://developers.cloudflare.com/pages/functions/pricing/) &
     [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/), accessed `2026-12-09`), so opt-in
     downloads of the self-hosted `~83 MB` English HWR bundle (`public/models/` + `public/ort/1.31.1/`) never burn a
     monthly credit or bandwidth quota.
   - `scripts/fetch-models.ts` (`B10`, `ADR-0005` §6) already splits `.onnx` weights into `<= 20,000,000`-byte
     (`19.07 MiB`) parts specifically to stay comfortably below Cloudflare Pages' `25 MiB` per-file ceiling.
2. **Secondary Fallback (Background Only) — Netlify (Free):**
   - Natively parses the exact same `dist/_headers` file at the root of `dist/` and provides a clean
     `https://<site>.netlify.app` root origin with instant deploy rollbacks.
   - Kept only as a fallback because Netlify's current Free plan caps usage at `300 credits/month` (`20 credits/GB`
     bandwidth = `<= 15 GB/month` if all credits go to bandwidth, `15 credits` per production deploy, `2 credits/10k`
     web requests; [Netlify Pricing](https://www.netlify.com/pricing/), accessed `2026-12-09`), which repeated `~83 MB`
     HWR model downloads or heavy PDF/asset traffic could exhaust.
3. **Why GitHub Pages Is Excluded for Production:**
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

### Owner Decisions Recorded (`2026-12-09`, Relayed by Elilarasi at `14:32 UTC`)

1. **Static host choice (Resolved):** **Cloudflare Pages (Free plan)** is approved as the production host at
   **`https://notenoughnotes.pages.dev`** (if Cloudflare assigns a different `*.pages.dev` name when Kavin creates the
   project, that assigned name is used everywhere below).
2. **Go-live & branch policy (Resolved):** **§3.2 Option A (Git-connected `release` branch)**. The coordinator created
   the `release` branch on `2026-12-09` at `14:33 UTC` at `CP-21` (`8f1a050`, matching
   `Kav1n/feat-notenoughnotes-ipad-app` on `origin`) and fast-forwards `release` **only** on Kavin's explicit OK (never
   force-pushed or moved backwards). Preview branch deployments in Cloudflare Pages are set to **None**.
3. **Google Cloud OAuth & `VITE_GOOGLE_CLIENT_ID` (Resolved — Kavin performing today, `H2` static pages for `Publish
   app`):** On `2026-12-09`, Kavin added `https://notenoughnotes.pages.dev` and `https://notenoughnotes.pages.dev/` to
   **Web client 1**, verified **Data Access** (`drive.file`, `openid`, `userinfo.email`), and enters `NODE_VERSION`
   (`26.14.0`) and `VITE_GOOGLE_CLIENT_ID` in Cloudflare Pages (§3.2 step 4). Until task **`H2`** deploys static
   `/about`, `/privacy`, and `/terms` pages on `release` so **Branding** unlocks **Publish app** (§4.3 steps 3–5), Kavin
   adds `notenoughnotes.pages.dev` to **Authorized domains** and uses the **`Testing` + Test users** interim path (§4.3
   step 4).
4. **Real-iPad verification (`docs/IPAD_CHECKLIST.md`, Partly Answered — iPad Air 5th Gen):** Kavin's test device is an
   **iPad Air (5th generation, 2022)** (`1180×820 pt` landscape viewport). Once the production build is live on
   Cloudflare Pages, Kavin runs Sessions 1–8 and returns the iPadOS version, Apple Pencil model, keyboard, completed
   checklist tables, and exported `.nentrace.json` traces.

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
  - Verifies total Workbox precache payload `<= 12.00 MB` raw uncompressed (`check-bundle.ts` deduplicates the URLs in
    `dist/sw.js` to `385` unique files, whereas `vite-plugin-pwa`'s build log prints `390 entries` because
    `includeAssets`'s 4 icons and `manifest.webmanifest` also match `workbox.globPatterns`).

### 3.2 Deploying `dist/` on Cloudflare Pages (Owner Steps)

#### Option A: Cloudflare Pages Git-Connected to `release` (Chosen by Kavin, `2026-12-09`)

Follow these steps in the exact order of Cloudflare Pages' project creation form so that the very first deployment runs
on Node `26.14.0` with `VITE_GOOGLE_CLIENT_ID` already injected:

1. **Create a Pages project from Git & authorize Cloudflare's GitHub app (`Workers & Pages`):**
   - In the Cloudflare dashboard, open **Workers & Pages**, select **Create application** (if prompted), select the link
     at the bottom to continue to Cloudflare Pages (**Get started** or **Continue to Pages**), and select **Import an
     existing Git repository**
     ([Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/), accessed
     `2026-12-09`).
   - Select **GitHub**, authorize Cloudflare Pages' GitHub app for the **`NotEnoughNotes`** repository, pick the
     **`NotEnoughNotes`** repository, and select **Begin setup**
     ([Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/), accessed
     `2026-12-09`).
   - **Important `*.pages.dev` subdomain check:** If Cloudflare assigns a different `*.pages.dev` subdomain in the next
     step because `notenoughnotes` is already taken (for example `notenoughnotes-<suffix>.pages.dev`), every origin and
     redirect URI in **§4.3** (and the `curl` header checks below) **must** use the exact
     `https://<assigned-name>.pages.dev` address that Cloudflare shows.
2. **Project name & Production branch (`Set up builds and deployments`):**
   - **Project name:** **`notenoughnotes`** (target hostname `notenoughnotes.pages.dev`;
     [Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/), accessed
     `2026-12-09`).
   - **Production branch:** **`release`** (do **not** select `main` or `master` — the GitHub remote has no `main`
     branch; the active integration branch is `Kav1n/feat-notenoughnotes-ipad-app` and `master` is an old unused
     branch). The `release` branch was created at `CP-21` (`8f1a050`, `2026-12-09 14:33 UTC`) and is advanced **only**
     by the coordinator on Kavin's explicit OK via a fast-forward push of a verified checkpoint commit (never a
     force-push).
3. **Framework preset, Build command, Build output directory & Root directory (`Set up builds and deployments`):**
   - **Framework preset:** **`None`** (`None` dropdown label **(unverified)** — Cloudflare's guide states *"left this
     field blank if you are working without a framework"*;
     [Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/) &
     [Build Configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/), accessed
     `2026-12-09`).
   - **Build command:**
     ```sh
     npm run fetch:models && npm run build && npm run check:dist && npm run check:bundle
     ```
   - **Build output directory:** **`dist`**
     ([Cloudflare Build Configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/),
     accessed `2026-12-09`).
   - **Root directory (advanced) → Path:** **leave blank** (Cloudflare defaults to the repository root when left
     unspecified;
     [Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/) &
     [Build Configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/), accessed
     `2026-12-09`).
   - **`fetch:models` cold download vs Cloudflare's `20-minute` build timeout:** During the build,
     `npm run fetch:models` downloads the pinned `Xenova/trocr-small-handwritten` `@ 02bea33` weights (`~68.1 MB` across
     6 files) from `https://huggingface.co`, verifies their SHA-256 hashes, splits weights `> 20 MB` into `<= 20 MB`
     shards under `public/models/`, and copies ORT's `14.8 MB` wasm into `public/ort/1.31.1/` (`83 MB` total). All
     steps must complete inside Cloudflare Pages' **`20-minute` (`1,200 s`) build timeout**
     ([Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`).
     Timed cold on this Linux server on `2026-12-09` (`nice -n 10` with a fresh `XDG_CACHE_HOME` under `/tmp` so
     `fetch:models` downloaded every file from `huggingface.co`), the full §3.2 build command finished in **`6.58 s`
     total** (`fetch:models`: `2.32 s`, `npm run build`: `3.70 s`, `check:dist` [400 files] + `check:bundle`: `0.56 s`).
4. **Environment variables in the creation form (`Environment variables (optional)`):**
   - Still inside **Set up builds and deployments**, expand **Environment variables (optional)**
     ([Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/), accessed
     `2026-12-09`) and add both variables **before** clicking **Save and Deploy**:
     - `NODE_VERSION` = `26.14.0`
     - `VITE_GOOGLE_CLIENT_ID` = `<your-web-client-id>.apps.googleusercontent.com`
     - *(Leave `NEN_BASE` unset so it defaults to `/`.)*
   - Variables entered in the creation form apply to both Production and Preview environments **(unverified)**; this is
     harmless because automatic preview branch builds are turned off immediately in step 5. Entering them here ensures
     the initial production deployment compiles with `VITE_GOOGLE_CLIENT_ID` present (`src/app/sync/env.ts` hides Google
     sign-in controls when `VITE_GOOGLE_CLIENT_ID` is empty at build time).
5. **Save and deploy, disable Preview branches & confirm Build system version 3:**
   - Select **Save and Deploy** (and once the build finishes, select **Continue to project**;
     [Cloudflare Git Integration](https://developers.cloudflare.com/pages/get-started/git-integration/), accessed
     `2026-12-09`).
   - Open **Settings → Build → Branch control** and set **Preview branch** (`Preview branch control` / automatic preview
     deployments) to **`None`**
     ([Cloudflare Branch Controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/),
     accessed `2026-12-09`). Turning off preview branch builds ensures pushes to `Kav1n/feat-notenoughnotes-ipad-app` or
     worker branches never trigger Cloudflare builds; preview origins (`<hash>.<project>.pages.dev`) are not registered
     with the Google OAuth Web client, so Google sign-in would fail there anyway.
   - Open **Settings → Build → Build system version** and confirm it is set to **Version 3 (latest)**
     ([Cloudflare Build Image](https://developers.cloudflare.com/pages/configuration/build-image/), accessed
     `2026-12-09`; whether v3 is pre-selected by default on new projects is **(unverified)**):
     - Before running the build command, Cloudflare Pages automatically installs project dependencies unless
       `SKIP_DEPENDENCY_INSTALL=1` is set
       ([Cloudflare Build Image](https://developers.cloudflare.com/pages/configuration/build-image/), accessed
       `2026-12-09`; whether the underlying command is `npm clean-install` from `package-lock.json` is
       **(unverified)**).
     - Cloudflare's v3 build image defaults to Node.js `22.23.4`, supports **any** Node.js version via `.node-version`,
       `.nvmrc`, or the `NODE_VERSION` environment variable, and does **not** detect Node versions from
       `package.json -> "engines"`
       ([Cloudflare Build Image](https://developers.cloudflare.com/pages/configuration/build-image/), accessed
       `2026-12-09`).
     - The repo root commits `.node-version` (`26.14.0`), `.npmrc` (`engine-strict=true`), and `package.json`
       (`"engines": { "node": ">=26.14.0" }`). With `engine-strict=true` and `engines.node >=26.14.0`, any wrong Node
       version stops immediately at the dependency install step before the build command runs.
6. **Verify the Google sign-in control & re-deploy after any later variable change:**
   - Open `https://notenoughnotes.pages.dev` (or the assigned `*.pages.dev` URL) and confirm the Google Drive sign-in
     control is visible (**Turn on sync** in the Library header, or **Connect Google Drive** in **Settings → Sync &
     storage**).
   - If the sign-in control does not show (for example if `VITE_GOOGLE_CLIENT_ID` was added in **Settings → Variables
     and Secrets** after the project was created), or after any later environment variable change: open **Deployments**,
     open the menu on the latest deployment, and select **Retry deployment** (**Retry deployment** action label
     **(unverified)**), because environment variable changes in **Settings → Variables and Secrets** take effect only on
     the next deployment
     ([Cloudflare Build Configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/),
     accessed `2026-12-09`: *"Changes take effect on the next deployment"*).

#### Direct Upload & Secondary Host Fallback (Background Reference)

- **Cloudflare Pages Direct Upload alternative:** Build locally using §3.1 (`dist/` verified by `check:dist` and
  `check:bundle`), then upload `dist/` in **Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets**.
- **Option B — Netlify (Secondary Fallback Only):** Build command
  `npm run fetch:models && npm run build && npm run check:dist && npm run check:bundle`, publish directory `dist`,
  Production environment variables `NODE_VERSION=26.14.0` and
  `VITE_GOOGLE_CLIENT_ID=<your-web-client-id>.apps.googleusercontent.com`.

#### Post-Deploy Live Header Verification (`S1` Owner Check — Laptop Terminal)

Once deployed to `https://notenoughnotes.pages.dev` (or the Cloudflare-assigned `*.pages.dev` origin), verify from a
laptop terminal that the live CDN serves the exact `dist/_headers` rules (replace `<asset>` with any `.js` filename from
`dist/assets/`). Because Cloudflare Pages redirects `/index.html` (`308`) to `/`
([Cloudflare Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/), accessed
`2026-12-09`), check `/` directly or pass `-L` (`curl -sSIL`) when checking `/index.html`:

**Bash / WSL / macOS (`curl` + `grep`):**

```sh
ORIGIN="https://notenoughnotes.pages.dev"
curl -sSI "$ORIGIN/" \
  | grep -iE '^(content-security-policy|x-content-type-options|referrer-policy|permissions-policy):'
curl -sSI "$ORIGIN/" | grep -iE '^(cross-origin-opener-policy|cache-control):'
curl -sSIL "$ORIGIN/index.html" | grep -iE '^cache-control:'
curl -sSI "$ORIGIN/sw.js" | grep -iE '^(content-security-policy|cache-control):'
curl -sSI "$ORIGIN/manifest.webmanifest" | grep -iE '^cache-control:'
curl -sSI "$ORIGIN/assets/<asset>" \
  | grep -iE '^(content-security-policy|x-content-type-options|cache-control):'
```

**Windows PowerShell (`curl.exe` + `Select-String`):**

```powershell
$ORIGIN = "https://notenoughnotes.pages.dev"
curl.exe -sSI "$ORIGIN/" | Select-String -Pattern '^(content-security-policy|x-content-type-options|referrer-policy|permissions-policy):'
curl.exe -sSI "$ORIGIN/" | Select-String -Pattern '^(cross-origin-opener-policy|cache-control):'
curl.exe -sSIL "$ORIGIN/index.html" | Select-String -Pattern '^cache-control:'
curl.exe -sSI "$ORIGIN/sw.js" | Select-String -Pattern '^(content-security-policy|cache-control):'
curl.exe -sSI "$ORIGIN/manifest.webmanifest" | Select-String -Pattern '^cache-control:'
curl.exe -sSI "$ORIGIN/assets/<asset>" | Select-String -Pattern '^(content-security-policy|x-content-type-options|cache-control):'
```

Expected results (`docs/notes/S1.md`):
- All five `/*` security headers appear byte-for-byte on `/`, `/sw.js`, and `/assets/<asset>` (with
  `Content-Security-Policy` ending in `frame-ancestors 'none'`, and no duplicate/second CSP header added by the host).
- `/` (and `/index.html` after following the redirect with `-L`), `/sw.js`, and `/manifest.webmanifest` return
  `Cache-Control: no-cache`.
- `/assets/<asset>` returns `Cache-Control: public, max-age=31536000, immutable`.

### 3.3 How Releases & Updates Reach Users (Option A + `B14` `APP-1` Lifecycle)

0. **How a release goes live under Option A:**
   - A new release reaches users when the coordinator fast-forwards the `release` branch to a verified checkpoint commit
     after Kavin's explicit OK (`git push origin <checkpoint>:release`, never a force-push) and Cloudflare Pages builds
     and deploys `dist/` to `https://notenoughnotes.pages.dev`.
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
   - In **Settings → Sync & storage → Library backup (.nenbackup) → Export** (or Sync status popover → **Export
     backup**), the user exports the entire library (all notebooks, pages, folders, `#tags`, Smart Views, reusable
     Elements `B3e`, images, PDFs, and audio recordings) into a single ZIP-based `.nenbackup` file with SHA-256
     integrity checksums (up to `512 MiB` uncompressed / `65,535` files).
   - Re-importing via **Settings → Sync & storage → Library backup (.nenbackup) → Import** or **Library → `New` →
     Import .nen notebook** validates all checksums before mutating IndexedDB (`S1` surface 5, `Q3` `B11v`).
2. **Single-Notebook Archive (`.nen`, `B7`, `B2w` `D7`):**
   - In **Editor → Share & export** (which opens the **Export & share** sheet) → **NotEnoughNotes notebook (.nen)** →
     **Prepare export**, exports a single notebook and its assets.
   - If IndexedDB ever experiences a persistent write failure, the persistent **Can't save** (`Changes aren't saving to
     this iPad`) `SafetyBanner` provides a 1-tap **Export notebook** action that builds a lossless `.nen` archive
     directly from in-memory Yjs state (`D7`).
3. **Annotated Vector PDFs (`PDF-2`, `SYNC-3`, `B7`):**
   - Exported on demand via **Editor → Share & export** (**Export & share** sheet) → **PDF** (**As shown** or
     **Print-friendly**) → **Prepare export** or written automatically to `NotEnoughNotes/Exports/<notebook title>.pdf`
     in Google Drive when **Export PDF backups** is enabled in Settings.

#### Rolling Back a Bad Deploy (Dashboard Rollback Only — Never Move `release` Backwards)

1. **Cloudflare Pages Instant Dashboard Rollback (Primary):**
   - Under Option A, rollback is **always** performed using Cloudflare Pages' built-in rollback to an earlier production
     deployment in the dashboard—**never** by resetting, force-pushing, or moving the `release` Git branch backwards:
   - In **Cloudflare Dashboard → Workers & Pages → `notenoughnotes` → Deployments**, browse the **All deployments**
     list, select the previous known-good production deployment, click `⋯`, and select **Rollback to this deployment**
     ([Cloudflare Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/), accessed `2026-12-09`).
   - Any successfully built production deployment that has not been deleted is a valid rollback target (Cloudflare
     always keeps the `100` most recent deployments plus the current production deployment, and keeps older deployments
     for `30 days`; preview deployments are not valid rollback targets; after rolling back, you can also roll forward to
     a newer production deployment;
     [Cloudflare Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/) &
     [Limits](https://developers.cloudflare.com/pages/platform/limits/), accessed `2026-12-09`).
2. **Forward Fix on `release` (or Netlify Fallback Rollback):**
   - Once a fix is verified on the integration branch, the coordinator fast-forwards `release` to the new checkpoint
     commit after Kavin's OK so Cloudflare builds the forward fix.
   - *(If using the Netlify fallback: **Netlify Dashboard → `<site>` → Deploys** → select the prior production deploy →
     click **Publish deploy**;
     [Netlify Manage Deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/), accessed
     `2026-12-09`.)*
3. **How Client Rollback After a Schema or Container Bump Protects User Data (`D4`, `ADR-0003` §8, `ADR-0004` §4 &
   §7.6):**
   - **Local & synced Yjs document schema guard (`D4`):** Every document (`lib`, `prefs`, `nb:<id>`, `pg:<id>`) carries
     `meta.schema`. If a rolled-back app build encounters a document written by a newer schema version
     (`meta.schema > currentSupportedSchema`), `DocStore` opens that document **strictly read-only** (`ADR-0003` §8,
     invariant `D4`):
     - If `lib` has a newer schema, the Library displays the read-only banner `library.readOnlyLibrary`
       (`"Update NotEnoughNotes to edit your library"`).
     - If an individual notebook or page has a newer schema, the Editor displays `state.readOnlyBanner`
       (`"Update NotEnoughNotes to edit this notebook"`, with body `"This notebook uses a newer format. You can still
       read, search, and export it here."`), disables destructive editing tools, and blocks `SyncEngine` from pushing
       that document (`ADR-0004` §6.7 & §7.6).
   - **Drive `NEN1` container version guard (`ADR-0004` §4 & §7.5, `Q3` `S8`):** If a rolled-back client encounters a
     `sync/v2/` folder or a `NEN1` container file whose version, kind, or codec is newer than v1 (`unsupported`), the
     decoder never throws and never corrupts local data: it leaves the unsupported file unapplied in `sync.unapplied`,
     halts pushes if `sync/v2/` is present, and surfaces `sync.updateRequired` (`"Update NotEnoughNotes to sync"`) or
     `sync.notebookUpdateRequired` (`"Update NotEnoughNotes to sync this notebook"`) until the app is updated again.

---

## 4. Google Cloud OAuth Web Client & Production Consent Screen Setup

### 4.1 Current Project State (`R5`, `docs/notes/B11w.md` §SP1, Kavin Update `2026-12-09 15:12 UTC`)

- On `2026-12-08` (for `SP1a`) and `2026-12-09` (`15:12 UTC`), Kavin configured and inspected the Google Cloud project:
  - **Billing:** Unlinked (`$0` Standard quota tier: `1,000,000` units/minute per project and `325,000` units/minute per
    user; a 15-second foreground sync poll uses `~400` units/minute, `< 0.13%` of the per-user quota;
    [Drive API Quotas](https://developers.google.com/workspace/drive/api/guides/quotas) and
    [Workspace Quota Tiers](https://developers.google.com/workspace/guides/quota-usage-tiers), accessed `2026-12-09`).
  - **Audience (`Google Auth Platform → Audience`):** `External` user type, currently in **`Testing`** status. The
    **Publish app** button is currently disabled with the message: *"To publish your app, you must complete your
    configuration on the Branding page."*
  - **Branding (`Google Auth Platform → Branding`):** App name, user support email, and developer contact email are
    filled in; **Application home page**, **Application privacy policy link**, **Application terms of service link**,
    and **Authorized domains** are currently empty, and there is no **App logo**.
  - **Configured scopes (`Google Auth Platform → Data Access`, `S1` R1):** Lists only
    `https://www.googleapis.com/auth/drive.file`, `openid`, and `https://www.googleapis.com/auth/userinfo.email`.
  - **Configured origins / redirects (`Google Auth Platform → Clients → Web client 1`):** Both production URIs and the
    `SP1a` localhost entries are already registered on **Web client 1**:
    - **Authorised JavaScript origins:** `http://localhost:5878` and `https://notenoughnotes.pages.dev`
    - **Authorised redirect URIs:** `http://localhost:5878/` and `https://notenoughnotes.pages.dev/`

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
2. **Verify scopes in `Google Auth Platform → Data Access` (Confirmed `2026-12-09`):**
   - Open **Google Auth Platform → Data Access**.
   - Kavin confirmed on `2026-12-09` that **only** these three non-sensitive scopes are listed:
     - `https://www.googleapis.com/auth/drive.file`
     - `openid`
     - `https://www.googleapis.com/auth/userinfo.email`
   - Ensure no sensitive or restricted Drive scopes (`drive`, `drive.readonly`, `drive.metadata*`) and no
     `drive.appdata` scope are ever added (`S1` R1, `R6`).
3. **Complete `Google Auth Platform → Branding` (Required to Unlock `Publish app`):**
   - Per Google's **Manage OAuth App Branding** documentation
     ([Google Cloud Help 15549049](https://support.google.com/cloud/answer/15549049?hl=en), accessed `2026-12-09`),
     External apps in Production must provide the three **App Domain** links (*"These links are required for all
     external production apps"*) and register their **Authorized domains** (*"All domains used in your project, whether
     in the branding page or client configuration pages must be pre-registered here"*; *"Add your Authorized Domains
     before you add your redirect or origin URIs, your homepage URL, your terms of service URL, or your privacy policy
     URL"*):
   - **a. Authorized domains (Kavin can add this today):** Under **Authorized domains**, add
     **`notenoughnotes.pages.dev`** (bare domain only: no `https://` scheme and no path or trailing slash). Because
     `pages.dev` is listed in the private-domains section of the
     [Public Suffix List](https://publicsuffix.org/list/public_suffix_list.dat) (accessed `2026-12-09`),
     `notenoughnotes.pages.dev` is a top private domain and can be registered as an Authorized domain.
   - **b. App Domain links (fill in only after task `H2` is live on `release`):** The `CP-21` (`8f1a050`) release build
     has no static `/about`, `/privacy`, or `/terms` pages (`public/` holds only `icons/` and `theme-hint.js`, and
     unknown paths open the SPA via Cloudflare Pages' single-page fallback and `sw.js`'s `navigateFallback`). Task
     **`H2`** adds static pages at `/about`, `/privacy`, and `/terms`. **Only after the `H2` pages are live on the
     `release` deployment and you confirm in a private Safari window that each URL opens its own static page (not the
     app)**, enter:
     - **Application home page:** `https://notenoughnotes.pages.dev/about`
     - **Application privacy policy link:** `https://notenoughnotes.pages.dev/privacy`
     - **Application terms of service link:** `https://notenoughnotes.pages.dev/terms`
   - **c. App logo & Save:** Leave **App logo** empty, then click **Save**.
   - **d. Why the home page is `/about` and not the bare origin `https://notenoughnotes.pages.dev`:** Per
     [Google Cloud Help 15549049](https://support.google.com/cloud/answer/15549049?hl=en) (accessed `2026-12-09`), the
     homepage must be hosted on a verified domain you own, accurately represent the app, describe its functionality
     (*"can not be only a login page"*), and link to the privacy policy (matching the consent screen's privacy policy
     URL). The bare origin `https://notenoughnotes.pages.dev` opens straight into the Library view and neither describes
     the app nor links to the privacy policy. Similarly, the privacy policy must be hosted within the homepage's domain,
     linked from both the homepage and the consent screen, disclose how the app accesses, uses, stores, and shares
     Google user data, and conform to Limited Use.
   - **e. Consent screen display (`notenoughnotes.pages.dev` vs app name):** Per
     [Google Cloud Help 15549049](https://support.google.com/cloud/answer/15549049?hl=en) (accessed `2026-12-09`),
     *"Without verification, only your application domain will be visible to users"* — in Production, Google's consent
     screen shows the domain (`notenoughnotes.pages.dev`), not the app name (`NotEnoughNotes`) or logo, until **brand
     verification** is completed. Brand verification is needed to show the app name and/or logo for External apps in
     Production (it is not required while in `Testing`), is optional and free (`$0`), requires verifying the domain in
     Google Search Console, and is out of scope for now.
4. **Interim Path While Waiting for `H2` (`Testing` + `Test users`):**
   - Until the `H2` static pages (`/about`, `/privacy`, `/terms`) are live on `release` and saved in step 3b, keep
     **Publishing status** in **`Testing`**.
   - Open **Google Auth Platform → Audience**, scroll to **Test users**, click **Add users**, and add the Google account
     email address Kavin signs in with on his iPad.
   - While in `Testing`, the 7-day re-consent requirement explained in **§4.2** applies (which is why moving to **In
     production** in step 5 is the target as soon as `H2` is live). Nothing is lost when the 7-day grant expires:
     NotEnoughNotes is offline-first, keeps every notebook and edit safely on the iPad in IndexedDB, and resumes Google
     Drive sync as soon as Kavin signs in again.
5. **Publish the consent screen to Production (`Google Auth Platform → Audience` — Depends on Step 3b):**
   - Once step 3b is saved on the **Branding** page after the `H2` pages are live on `release`, open **Google Auth
     Platform → Audience**.
   - Under **Publishing status** (`Testing`), click **Publish app** (now unlocked) and confirm the dialog prompt (dialog
     button label `"Push to production"` **(unverified)**;
     [Google Cloud Help 15549945](https://support.google.com/cloud/answer/15549945?hl=en), accessed `2026-12-09`).
   - The status changes immediately to **In production**, removing the 7-day authorization expiry (§4.2). As noted in
     step 3e, without optional brand verification the consent screen displays the domain `notenoughnotes.pages.dev`
     rather than the app name or logo
     ([Google Cloud Help 15549049](https://support.google.com/cloud/answer/15549049?hl=en), accessed `2026-12-09`).
6. **Verify the production HTTPS origin & redirect URI on `Web client 1` (`Google Auth Platform → Clients`):**
   - In **Google Auth Platform → Clients → Web client 1** (already configured by Kavin on `2026-12-09`), confirm:
     - **Authorised JavaScript origins** (**no** trailing slash):
       - `http://localhost:5878` *(existing)*
       - `https://notenoughnotes.pages.dev` *(added `2026-12-09`)*
     - **Authorised redirect URIs** (**with** trailing slash, matching `readRedirectUri()` in `src/app/sync/env.ts`,
       which computes `redirectUriFor(globalThis.location.origin, import.meta.env.BASE_URL)` =
       `https://notenoughnotes.pages.dev/` when `BASE_URL` is `/`):
       - `http://localhost:5878/` *(existing)*
       - `https://notenoughnotes.pages.dev/` *(added `2026-12-09`)*
   - **If Cloudflare assigned a different `*.pages.dev` subdomain (§3.2 step 1):** Replace
     `notenoughnotes.pages.dev` in step 3a, step 3b, and on **Web client 1** with the exact `<assigned-name>.pages.dev`
     domain shown in your Cloudflare Pages dashboard, then click **Save**.
7. **Supply `VITE_GOOGLE_CLIENT_ID` for the build:**
   - Copy the **Client ID** (`xxxx.apps.googleusercontent.com`) from **Web client 1** into Cloudflare Pages in the
     project creation form under **Environment variables (optional)** (§3.2 step 4; or later under **Settings →
     Variables and Secrets** followed by **Deployments → Retry deployment** per §3.2 step 6), and into local uncommitted
     `.env.local` when building locally. Never copy or store the Client Secret.

---

## 5. Real-iPad HTTPS Testing Paths & Stage B (`B15`) Preview Note

iPadOS Safari and Home Screen WebClips require a **secure context (HTTPS)** on a non-localhost origin for Service Worker
registration (`navigator.serviceWorker`), WebCrypto (`crypto.subtle.digest`), persistent storage
(`navigator.storage.persist()`), and Screen Wake Lock (`navigator.wakeLock`). For **Google Drive sign-in (`SP1b`)**,
Google Cloud OAuth Web clients additionally require a public domain origin (they reject private LAN IP addresses such as
`192.168.x.x` or `10.x.x.x`), so **only Path (a)** (`https://notenoughnotes.pages.dev`) and **Path (c)**
(`https://<machine>.<tailnet>.ts.net`) support Google sign-in, whereas **Path (b)** (`mkcert` on a private LAN IP) is
for local offline/ink/PDF/audio testing without Google sign-in:

### 5.1 Three Owner-Operated HTTPS Paths for Physical-iPad Testing

| Path | Best For | How Kavin Runs It | Google OAuth (`SP1b`) Compatible? |
|---|---|---|---|
| **(a) Production Release on `https://notenoughnotes.pages.dev` (Previews Off)** | Full end-to-end sign-off (`docs/IPAD_CHECKLIST.md` Sessions 1–8: PWA install, live `dist/_headers`, Service Worker, and live `SP1b` Google OAuth). | After `release` builds on Cloudflare Pages (§3.2 Option A, with Preview branch set to **None**), open `https://notenoughnotes.pages.dev` (or the Cloudflare-assigned `*.pages.dev` address registered in §4.3) in iPad Safari and install to the Home Screen. | **Yes — Primary OAuth Path** (`https://notenoughnotes.pages.dev` and `https://notenoughnotes.pages.dev/` are registered on the Production OAuth client in §4.3). |
| **(b) Local LAN `vite preview --host` with `mkcert` Root CA (Non-OAuth Only)** | Fast local iteration & offline-first testing before advancing `release` (Apple Pencil telemetry, palm shield, 500-page PDF soak, audio, Service Worker, `storage.persist()` — **not** Google sign-in). | 1. On the laptop, install [`mkcert`](https://github.com/FiloSottile/mkcert) (accessed `2026-12-09`), run `mkcert -install`, and generate a cert for the laptop's LAN IP (`mkcert 192.168.x.x localhost`).<br>2. Run `mkcert -CAROOT` to locate `rootCA.pem`, copy `rootCA.pem` to the iPad (AirDrop or Files), and install the profile in **Settings → General → VPN & Device Management**.<br>3. Enable full trust in **Settings → General → About → Certificate Trust Settings → Enable Full Trust for Root Certificates** ([Apple Support 102390](https://support.apple.com/en-us/102390), accessed `2026-12-09`).<br>4. Serve `dist/` over HTTPS on port `5900` (`npx vite preview --host 0.0.0.0 --port 5900 --strictPort` with TLS cert/key configured locally). | **No** (Google Cloud OAuth Web clients reject private LAN IP addresses in Authorised JavaScript Origins and Redirect URIs; use **Path (a)** or **Path (c)** to test Google sign-in). |
| **(c) Tailscale HTTPS (`tailscale serve`) on Owner's Tailnet** | Private local testing across devices on Kavin's personal tailnet before advancing `release`, including live Google OAuth `SP1b`. | 1. Start the local preview server: `. scripts/env.sh && npx vite preview --port 5900 --strictPort`.<br>2. On the same machine with Tailscale connected and MagicDNS + HTTPS certificates enabled, run `tailscale serve --bg 5900` to expose `https://<machine>.<tailnet>.ts.net` **(exact Tailscale CLI flags and Let's Encrypt provisioning marked `(unverified)` per `R6`)**.<br>3. Open `https://<machine>.<tailnet>.ts.net` on the iPad (connected to the same tailnet) and add that `*.ts.net` origin + `https://<machine>.<tailnet>.ts.net/` redirect URI in Google Cloud Console. | **Yes** (`*.ts.net` uses a valid public TLS certificate and public domain suffix accepted by Google Cloud OAuth). |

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
