# H2 review — public About, Privacy and Terms pages

- **Date:** 2026-12-09 (UTC)
- **Reviewer:** Antigravity (Gemini 4 Neon)
- **Branch reviewed:** `Kav-1n/h2-legal` (`8f1a050..b732563`)
- **Review port:** 5948

## VERDICT: PASS

- **Blockers:** 0
- **Majors:** 0
- **Minors:** 0
- **Nits:** 1

The branch is ready for Kavin's wording approval and the `release` fast-forward.

---

## Findings

### 1. [nit] Header navigation left alignment at narrow widths

- **Location:** `public/legal.css:132-139`, `public/legal.css:177-199` (compare `public/legal.css:383-385`)
- **Evidence:** In the 320×800 screenshots (`.shots/H2/chromium-landscape-about-320x800-light.png` and peers), when `.site-header nav` wraps onto a second row below `.brand`, the first link ("About") sits 12 px (`0.75rem`) right of the left content edge because `.nav-links a` has `padding: 0.25rem 0.75rem`, whereas `.site-footer .nav-links` compensates with `margin-inline-start: -0.75rem` (`public/legal.css:384`). The wrapped "Open NotEnoughNotes" pill and the brand mark align to the left edge, leaving "About" slightly indented. Touch targets and reflow are unaffected.
- **Fix:** If desired in a future polish pass, add `margin-inline-start: -0.75rem` on `.site-header .nav-links` inside `@media (max-width: 30rem)` (while keeping `.nav-links a.cta` aligned or giving it `margin-inline-start: 0.75rem` when it wraps). Not needed before release.

---

## Checklist verification

1. **Facts (PASS).** Checked every row of the claims table in `docs/notes/H2.md` against the code at `b732563` and cited URLs:
   - **Local storage:** IndexedDB `notenoughnotes` (`src/storage/types.ts:10-25`), `localStorage` (`src/app/theme/hydrateTheme.ts`, `src/storage/docStore.ts:58-81`, `src/features/audio/constants.ts:37,56`), and Cache Storage (Workbox precache + `nen-models`).
   - **Network & CSP:** `scripts/csp.ts:10-13,15-29` allows `connect-src 'self' blob: data: https://www.googleapis.com https://oauth2.googleapis.com`, `script-src 'self' 'wasm-unsafe-eval'`, `frame-src 'none'`.
   - **OAuth scopes & storage:** `AUTH_SCOPES = [DRIVE_SCOPE, 'openid', 'email']` (`src/sync/auth/webTokenAuth.ts:38`, `src/sync/drive/client.ts:28`); `meta.auth` access token with `DEFAULT_TOKEN_LIFETIME_S = 3600` (`src/sync/auth/redirect.ts:13-18`), silent renewal `prompt: 'none'` (`webTokenAuth.ts:593`), sign-out deletes `meta.auth` then best-effort revokes (`webTokenAuth.ts:657-672`); account binding `{sub, email, rootId}` persists in `meta['sync.binding']` (`src/sync/engine/binding.ts:13-60`).
   - **Drive folder & device file:** `ROOT_FOLDER_NAME = 'NotEnoughNotes'` (`src/sync/config.ts:164`), `sync/v1/{devices,log,snap,blobs}` and `Exports` (`src/sync/engine/folders.ts:46-58`), `README.txt` (`src/sync/format/readme.ts:5-11`), device file fields `deviceId`, `name`, `platform`, `appVersion`, `schemas`, `container`, `createdAt`, `lastSeen` (`src/sync/format/deviceFile.ts:7-18`, `src/app/sync/device.ts:16-45`). Purged Drive files are moved to Drive trash (`trashed: true` in `src/sync/engine/pull.ts:331`, `src/sync/engine/blobs.ts:995`), and local trash retains for 30 days (`src/model/trash.ts:7`).
   - **Handwriting model:** opt-in, same-origin download into `nen-models` cache, runs on device (`src/features/recognition/models.ts:1-12`, `src/ui/strings/en.ts:129-130,324-330`).
   - **Exact in-app labels:** All quoted labels match `src/ui/strings/en.ts` and `src/ui/strings/editor.ts` verbatim (`Sync & storage`, `Sign out`, `Move to Trash`, `Delete now`, `Empty Trash`, `Handwriting search`, `Remove handwriting model`, `About`, `Open-source credits`, `Add to Home Screen`).
   - **External policies & links:** Limited Use sentence matches Google Cloud Help 13463817 (`https://support.google.com/cloud/answer/13463817`) and links to `https://developers.google.com/terms/api-services-user-data-policy`; revoke link `https://myaccount.google.com/linkedapps` is verified in Google Account Help; Google (`https://policies.google.com/privacy`, `https://policies.google.com/terms`) and Cloudflare (`https://www.cloudflare.com/privacypolicy/`) links are exact.

2. **Google's requirements (PASS).** `/about` describes the app's functionality in plain language, contains no form/input/login UI, and links to `/privacy` (matching `https://notenoughnotes.pages.dev/privacy`). `/privacy` discloses how Google user data is accessed, used, stored, and shared, and includes the Limited Use disclosure. All three pages live on `notenoughnotes.pages.dev`.

3. **URLs & weighing the three unverified points in `docs/notes/H2.md` (PASS).**
   - Verified Cloudflare Pages "Serving Pages" ("Route matching", `https://developers.cloudflare.com/pages/configuration/serving-pages/`): flat `about.html`, `privacy.html`, `terms.html` serve with HTTP 200 at `/about`, `/privacy`, `/terms`, and `.html` paths redirect to their extension-less counterparts.
   - Verified `vite preview` against production `dist/`: `/about`, `/privacy`, `/terms` all return HTTP 200 with their own `<title>`.
   - Assessment of the three **(unverified)** items in `docs/notes/H2.md`:
     1. *Whether the deployed site serves `public/models/` and `public/ort/`:* **Does not block the H2 release fast-forward.** Those assets are gitignored and belong to the deployment/H1 pipeline; the Privacy copy accurately describes the app's code.
     2. *How iPadOS removes a Home Screen app's site data:* **Does not block the release move.** The Privacy copy appropriately stays accurate and generic rather than documenting an unverified iPadOS Settings path.
     3. *How Cloudflare handles `/about/` (trailing slash) when only `about.html` exists:* **Does not block the release move.** Neither the site, the app, nor Google's Branding configuration links to trailing-slash variants.

4. **Service worker (PASS).** `vite.config.ts` is unchanged; Workbox precaches `about.html`, `privacy.html`, `terms.html`, and `legal.css` and serves them at clean URLs via default `cleanURLs: true`, online and offline. Independent mutation proof: changing `],{})` to `],{cleanURLs:!1})` in `dist-e2e/sw.js` caused `[H2-4]` to fail with `Expected: "NotEnoughNotes: handwriting and PDF notes for iPad"` / `Received: "NotEnoughNotes"` (the app shell).

5. **Placeholder guard and contact (PASS).** `scripts/check-dist.ts` scans every file in `dist/` (text and binary) for `PENDING-OWNER-INPUT`. Unit tests cover both failing and passing cases. Independent mutation proof: making `findOwnerInputMarker()` return `[]` caused 2 tests in `scripts/check-dist.test.ts` to fail. Every page uses `kav1nraavii@gmail.com` as a `mailto:kav1nraavii@gmail.com` link whose visible text is `kav1nraavii@gmail.com`; `grep -rn PENDING-OWNER-INPUT public/` returned no hits.

6. **`/` cache rule (PASS).** `formatHeadersFile()` in `scripts/csp.ts` emits `/` with `Cache-Control: no-cache`, verified in `dist/_headers` after `npm run build` with no other `_headers` changes and no `Cache-Control` in `/*`. Independent mutation proof: reverting `/` in `scripts/csp.ts` caused 3 tests to fail across `scripts/csp.test.ts` (2) and `scripts/check-dist.test.ts` (1). Verified against Cloudflare Pages Headers documentation (`https://developers.cloudflare.com/pages/configuration/headers/`): a `/` rule matches only the exact root path (not a wildcard).

7. **Security and gates (PASS).** Zero `<script>` tags, zero `on*` inline handlers, zero third-party requests. CSP and `no-referrer` meta tags are present on all three pages and enforced for every HTML file by `check:dist`. `npm run build`, `npm run check:dist`, and `npm run check:bundle` all pass.

8. **Accessibility and layout (PASS).** WCAG 2.2 AA axe scans pass in light and dark on Chromium and WebKit. Contrast ratios independently verified with the WCAG 2.x formula (light text 5.52:1–18.85:1; dark text 7.44:1–16.03:1; brand `#9373D1` at 3.51:1 used only as decoration). Heading hierarchy (`h1` → `h2` → `h3`), landmarks (`banner`, `nav`×2, `main`, `contentinfo`), 3 px `:focus-visible` ring, 44×44 pt targets, 320 px reflow, and 200% text zoom all pass. Reviewed all 12 builder shots in `.shots/H2/` and captured/reviewed 6 additional iPad portrait shots at 820×1180 (light and dark for all 3 pages) in `/tmp` (deleted after review).

9. **Design and copy (PASS).** Calm, minimal, true to the app's lavender identity (`#9373D1`, light `#F8F7FC`, dark `#222129` / `#191820`), readable measure, plain non-lawyer English, no placeholder or lorem text, "NotEnoughNotes" and "Made by Kav1n" throughout.

10. **Scope (PASS).** `git diff --stat 8f1a050 b732563` touches only the 10 files allowed by the brief and handoff update 1 (`public/{about,privacy,terms}.html`, `public/legal.css`, `scripts/{csp,csp.test,check-dist,check-dist.test}.ts`, `e2e/h2-legal.spec.ts`, `docs/notes/H2.md`). No secrets, no files over 1 MB (largest is `docs/notes/H2.md` at 47 KB). Clean merges verified via `git merge-tree --write-tree` into both `refs/heads/Kav-1n/train-12` (exit 0) and `refs/heads/Kav1n/feat-notenoughnotes-ipad-app` (exit 0).

---

## Commands run and results

Every shell ran `. scripts/env.sh` first. Port 5948 was checked free with `ss -ltn` before E2E runs.

| Command | Result |
|---|---|
| `git merge-tree --write-tree refs/heads/Kav-1n/train-12 refs/heads/Kav-1n/h2-legal` | Exit 0 (`f3ed74ee...`) |
| `git merge-tree --write-tree refs/heads/Kav1n/feat-notenoughnotes-ipad-app refs/heads/Kav-1n/h2-legal` | Exit 0 (`393ad88e...`) |
| `npm run build && npm run check:dist && npm run check:bundle` | PASS (393 files checked; CSP verified in `about.html`, `index.html`, `privacy.html`, `terms.html`; initial JS 193.6/200.0 KB, editor 225.8/250.0 KB, precache 9.95/12.00 MB) |
| `npx vitest run scripts/check-dist.test.ts scripts/csp.test.ts --maxWorkers=1` | PASS (2 files, 46/46 tests) |
| Mutation 1: `findOwnerInputMarker` returning `[]` + `npx vitest run scripts/check-dist.test.ts --maxWorkers=1` | Caught: 2 failed, 35 passed (reverted with `git checkout --`) |
| Mutation 2: revert `/` in `scripts/csp.ts` + `npx vitest run scripts/check-dist.test.ts scripts/csp.test.ts --maxWorkers=1` | Caught: 3 failed, 43 passed across both test files (reverted with `git checkout --`) |
| `npm run build:e2e` | PASS (414 precache entries) |
| `E2E_PORT=5948 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/h2-legal.spec.ts --project chromium-landscape --workers=2` | PASS (6 passed, 1 skipped in 7.9 s) |
| `E2E_PORT=5948 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/h2-legal.spec.ts --project webkit-landscape --workers=2` | PASS (6 passed, 1 skipped in 10.2 s) |
| `E2E_PORT=5948 E2E_WORKERS=2 nice -n 10 npx playwright test e2e/s1-security.spec.ts --project chromium-landscape --workers=2` | PASS (7 passed in 19.2 s) |
| Mutation 3: `cleanURLs:!1` in `dist-e2e/sw.js` + `[H2-4]` on `chromium-landscape` | Caught: failed in 18.7 s (`Expected: "NotEnoughNotes: handwriting and PDF notes for iPad"`, `Received: "NotEnoughNotes"`); restored `dist-e2e/sw.js` |
| `vite preview --port 5948 --outDir dist` HTTP check + 6 portrait screenshots (820×1180, light & dark) | `/about`, `/privacy`, `/terms` all 200; all 6 portrait shots visually clean; `/tmp` copies deleted |

---

## Wording suggestions for Kavin (not defects)

1. **Spelling consistency with the app UI (US vs UK English):** The app's UI (`src/ui/strings/en.ts`) uses US English (`Recognizing`, `color`, `licenses`), while the public pages use British English (`recognised` on `/about` and `/privacy`, `licences` on `/terms`). Either is fine; Kavin can decide whether to keep British English on the public pages or switch those two words to `recognized` / `licenses` to match the app.
2. **Limited Use "transfer" wording:** `/privacy` uses Google Cloud Help's current FAQ sentence word-for-word (`"NotEnoughNotes' use of information received from Google APIs will adhere to Google API Services User Data Policy, including the Limited Use requirements."`). If Kavin wants extra belt-and-suspenders phrasing for older OAuth review checklists, he can optionally change `"use of information"` to `"use and transfer to any other app of information"` (the next paragraph already states the data is `"never shared with anyone"`).
