VERDICT: FIX NEEDED

# B0 review (independent)

- Reviewer: Antigravity (independent model family), 2026-12-06. Reviewed `git diff 3ca1440...HEAD` (HEAD `861808a`, 10 commits, 90 files).
- All changed files lie inside the spec's allowed paths. No edits to `docs/design/`, `scripts/env.ps1` or coordinator-owned docs.
- The scaffold is solid and most gates really bite. Four items must be fixed before later tasks copy the gate: one flaky E2E that failed my clean `ci` run, `.only` that silently skips tests, an editor budget that silently never applies, and dynamic `import()` that bypasses the boundary table.

## 1. `npm run ci` (run once, clean state)

**Result: FAILED at stage 7 (e2e). Wall-clock 351 s (6 min 08 s including shell start).** Stages 8 and 9 never ran in this run. I ran them standalone afterwards (see below).

| # | Stage | Result | Time |
|---|---|---|---|
| 1 | format:check | PASS | 9.2 s |
| 2 | lint | PASS | 78.7 s |
| 3 | typecheck | PASS | 13.1 s |
| 4 | tokens:check | PASS | 2.0 s |
| 5 | test:coverage | PASS | 40.5 s |
| 6 | build + check:dist + check:bundle | PASS | 94.1 s |
| 7 | e2e | **FAIL** | 113.9 s |
| 8 | check:deps | not run | |
| 9 | audit | not run | |

Failure tail:

```
1 failed, 4 skipped, 24 passed
[chromium-desktop] e2e/shell.spec.ts:258 [APP-1] @desktop keyboard navigation
  expect(skipLink).toBeFocused()   (shell.spec.ts:268)
  Received: "inactive"      <- after the first keyboard.press('Tab')
```

- It was the last test, under load from other worktrees. Run alone with `npx playwright test --project=chromium-desktop -g desktop --repeat-each=8`: 8/8 passed. So it is a timing flake, not a logic bug (issue 1).
- Standalone afterwards: `npm run check:deps` exit 0 (599 packages, 105 runtime, singletons yjs 13.6.33 and prosemirror-model/state/view/transform one copy each, 18 s). `npm run audit` exit 0, still reports 4 moderate advisories (`glob/node_modules/minimatch`); the gate threshold is evidently above moderate (**unverified** which level the script uses; worth a line in the README).

## 2. Gate probes (all `__probe__*` files deleted; `git status` clean afterwards)

| Gate | Probe | Expected | Actual | |
|---|---|---|---|---|
| typecheck | `document` in `src/ink` | fail | exit 2, TS2584/TS2304 | OK |
| typecheck | `document` in `src/lib/pure` | fail | exit 2 | OK |
| typecheck | `document` in `src/workers` | fail | exit 2 | OK |
| typecheck | implicit any; `noUncheckedIndexedAccess`; `exactOptionalPropertyTypes` | fail | exit 2 each | OK |
| typecheck | `process.env` in `src/ui` | fail | exit 2 | OK |
| typecheck | **A4 F6:** `src/model` imports `@/ink` | pass | exit 0, no TS6307 | OK |
| typecheck | **A4 F6:** `src/workers` imports `@/features/x/worker` | pass | exit 0, no TS6307 | OK |
| lint | model -> engine | fail | caught | OK |
| lint | relative import leaving top-level folder | fail | caught | OK |
| lint | feature -> other feature deep import (not `index`) | fail | caught | OK |
| lint | `@/app` from outside `main.tsx` | fail | caught | OK |
| lint | React in non-React folder; `.tsx` in `model` | fail | caught | OK |
| lint | `@capacitor/*` outside `platform/capacitor` | fail | caught | OK |
| lint | excluded: `lamejs`, `y-prosemirror`, `@types/rbush` | fail | caught | OK |
| lint | `@/test` from non-test code | fail | caught | OK |
| lint | worker -> feature `index`; worker -> `@/lib/scheduler` | fail | caught | OK |
| lint | `export ... from` in model; lib -> model; ink -> scheduler; ink -> yjs | fail | caught | OK |
| lint | `eval`, `new Function`, `setTimeout('str')`, `innerHTML`, `document.write`, `insertAdjacentHTML`, `dangerouslySetInnerHTML` | fail | caught | OK |
| lint | `@ts-ignore`; `@ts-expect-error` without text; `eslint-disable` without reason | fail | caught | OK |
| lint | lucide namespace, `icons`, `lucide-react/dynamic` | fail | caught | OK |
| lint | explicit any; floating promise; harness -> app; e2e imports `@playwright/test` | fail | caught | OK |
| lint | allowed edges: model -> ink, worker -> `@/features/x/worker`, ink -> `@/lib/pure/assert`, app -> sync | pass | no boundary error | OK |
| lint | **dynamic `import('@/engine/foo')` from `src/model`** | fail | **not caught** | **DEFECT (issue 4)** |
| lint | `setHTMLUnsafe` / `parseHTMLUnsafe` | fail | not caught | DEFECT (issue 9) |
| lint | `it.only` / `test.only` | fail | not caught (exit 0) | **DEFECT (issue 2)** |
| format | unformatted `src/model/__probe__fmt.ts` | fail | exit 1 | OK |
| unit | failing vitest test | fail | exit 1 | OK |
| unit | `it.only` in a file with a failing sibling test | fail | the sibling test is skipped silently | **DEFECT (issue 2)** |
| coverage | 120 uncovered branches in `src/lib` | fail | exit 1, `src/lib/**` lines 85% / branches 80% threshold messages | OK |
| e2e | `expect(1).toBe(2)` spec | fail in webkit and chromium | exit 1, 3 failed (webkit-landscape, webkit-portrait, chromium-landscape) | OK |
| e2e | `test.only` spec in the full run | fail | exit 0, only the probe ran, rest silently skipped; eslint on it also exit 0 | **DEFECT (issue 2)** |
| check:deps | runtime GPL, AGPL, LGPL, MPL, CC-BY, UNKNOWN | fail | all fail (MPL allowed dev-only per ADR) | OK |
| check:deps | `(MIT AND GPL)`; `GPL WITH Classpath` | fail | fail | OK |
| check:deps | `(MIT OR GPL)` | pass | pass | OK |
| check:deps | duplicate `yjs`, duplicate `prosemirror-view` | fail | fail | OK |
| check:deps | `lamejs`, `@tldraw/*`, `@types/rbush` installed | fail | fail | OK |
| check:deps | exception entry with licence `GPLv3` | fail | **accepted** | DEFECT (issue 8) |
| check:deps | exception with `approvedDate: "sometime"` | fail | **accepted** | DEFECT (issue 8) |
| check:dist | `harness.html`; `GOCSPX-` token; `__nen` hook; altered/removed CSP; `quickjs-eval.wasm`; `sourcesContent` map; second HTML without CSP; missing manifest | fail | each fails | OK |
| check:dist | garbage manifest `{"name":"x"}` | fail | **passes** | DEFECT (issue 10) |
| check:bundle | initial chunk inflated to 369.7 KB gz | fail | fails | OK |
| check:bundle | 13 MB precache; `harness.html` in precache; entry missing on disk | fail | each fails | OK |
| check:bundle | editor chunk keyed `src/engine/index.ts` or named `editor` | measured | measured | OK |
| check:bundle | editor chunk keyed `src/app/editor/EditorRoute.tsx` or `src/app/editor/index.tsx` | measured against 250 KB | stays "not built yet", **budget silently skipped** | **DEFECT (issue 3)** |

## 3. Issues (most severe first)

### 1. [major] Flaky `@desktop` keyboard E2E fails the gate under load
- `e2e/shell.spec.ts:258-290` (failing assertion at `:268`). `playwright.config.ts` has `retries: 0`, so one flake fails the whole 6-minute `ci`.
- Evidence: failed in my first clean run on a loaded machine, passed 8/8 in isolation. The author's note reports one green run, which proves nothing about flakiness.
- Likely cause: Tab pressed before the page or document has focus. Fix: `await page.evaluate(() => window.__nen?.ready)`, then click `body` or `page.bringToFront()`, and wrap the first assertion in `expect.poll`/`toPass`. Also run the new test with `--repeat-each=20` before merging. Do not add global retries (they hide real flakes).

### 2. [major] `.only` silently skips tests; the gate can pass with most tests not running
- `scripts/ci.ts` does not set `CI`. `playwright.config.ts` has `forbidOnly: Boolean(process.env.CI)` (false locally). `vitest.config.ts` leaves `allowOnly` at its default (true outside CI). No eslint rule flags `.only`.
- Evidence: a `test.only` spec made the full Playwright run exit 0 with 1 test run; a vitest `it.only` skipped the failing sibling test in the same file.
- Fix: in `ci.ts` set `CI=1` for child processes (turns on `forbidOnly`), set `allowOnly: false` in the vitest config unconditionally and `forbidOnly: true` in Playwright, and optionally add `no-only-tests` as a local rule. Also have `ci.ts` assert that each of the 8 Playwright projects ran at least one test (spec acceptance 2 says this, and nothing enforces it now; it holds today, 29 tests, 4 skipped).

### 3. [major] Editor bundle budget silently never applies for unrecognised entries
- `scripts/check-bundle.ts:52-61` (`findEditorManifestKey`) matches only `chunk.name === 'editor'` or `src` matching `(app/editor|engine/index).[jt]sx?`. `app/editor/index.tsx` and `app/editor/EditorRoute.tsx` do not match, so `editorBytes` stays `null` and the table prints "not built yet" with exit 0. A real 250 KB overrun passes.
- There is no `check-bundle.test.ts`.
- Fix: make the editor entry a named constant (`EDITOR_ENTRY_PATTERNS`, documented for B1/B-editor authors), fail when an `app/editor*` route source exists but no editor chunk was found, and add a unit test for key matching and the budget failure.

### 4. [major] Dynamic `import()` bypasses the boundary table
- The table-driven `no-restricted-imports` blocks ignore `import('...')`. The plugin's `ImportExpression` handler (`scripts/eslint-plugin-nen/index.js` around `:302-306`) checks only relative paths, features and workers.
- Evidence: `src/model` doing `import('@/engine/foo')` passed the boundary rules. Lazy route splitting is planned, so this is the likely way for a later task to break the architecture without noticing.
- Fix: apply the same folder and package table to `ImportExpression` with a string literal (and flag non-literal dynamic imports outside `main.tsx` and routes), plus a RuleTester case.

### 5. [minor] Boundary table vs ADR-0002 §2, and duplicated lists
- `features/text` allows `prosemirror-*` directly; ADR-0002 §2 lists `@tiptap/*`, `katex`, `yjs`. Either amend the ADR or the table (a note proposal).
- `PACKAGE_FAMILY_PATTERNS` is a closed list, so an unlisted npm package is not restricted anywhere. Prefer deny-by-default per folder.
- The excluded-package list exists twice: `EXCLUDED_NPM_PATTERNS` (plugin) and `EXCLUDED_PACKAGES` (`check-deps.ts`). The spec asks for one table for the boundaries; the exclusions should share one module too.
- Files directly in `src/` other than `main.tsx` get no boundary rule. `getSrcRelativePath` uses `lastIndexOf('/src/')`, which misreads a nested `src/` folder.
- Otherwise the table matches ADR-0002 §2 for every family I probed (see section 2).

### 6. [minor] `npm audit` stage needs the network and fails offline (and the threshold is not documented)
- ADR-0007 stage 9 accepts this, but the README should say that offline `ci` fails at stage 9 and what level is enforced. 4 moderate advisories are reported at exit 0.

### 7. [minor] Hard-coded npm CLI path
- `scripts/ci.ts`, `audit.ts`, `check-deps.ts` compute `dirname(execPath)/node_modules/npm/bin/npm-cli.js`. It works with the user-local Node zip on this machine (verified by running them), but breaks on any layout with a separate npm. Use `process.env.npm_execpath` with a fallback.

### 8. [minor] `licence-exceptions.json` validation is weak
- `check-deps.ts` around `:153-159`: `isNeverAllowedLicenseId` matches only the prefixes `GPL`, `GPL-`, `GPL `, so an exception with licence `GPLv3` is accepted. Around `:254-268`: `approvedDate` is not validated (any string), stale exceptions are not flagged, and the package check is only `pkg.includes('@')`.
- The existing single entry (`caniuse-lite@1.0.30001830`, CC-BY-4.0, approved 2026-12-06, dev-only, "never bundled into dist") is correct. It cannot cover runtime packages, other versions or other packages (probed). Non-empty file vs ADR-0007 §8 "starts empty": acceptable, the exception is documented and coordinator-approved.
- Fix: normalise ids with a regex (`/^a?l?gpl/i`), require ISO dates, warn on exceptions that match no installed package, and require `scope: dev`.

### 9. [minor] Lint ban gaps
- `setHTMLUnsafe` / `parseHTMLUnsafe` are not banned (same XSS class as `innerHTML`).
- The e2e import ban matches only the exact `@playwright/test`; `@playwright/test/lib/...` passes.

### 10. [minor] `check-dist` does not validate manifest contents
- A manifest of `{"name":"x"}` passes. Spec acceptance 3 asks for a "valid manifest". Check `name`, `short_name`, `display`, `start_url`, `scope`, `id`, icon sizes and maskable purpose and that each icon exists in `dist/`.
- `.vite/manifest.json` ships inside `dist/` (harmless but publicly exposes the chunk map; consider excluding on deploy). The `client_secret` regex is case-insensitive and may false-positive on later OAuth code; scope it to long literal values.

### 11. [minor] Test configuration hazards
- `vitest.config.ts`: the `node` project uses `maxWorkers: 1` and `isolate: false` (state can leak between test files; slower). Acceptable for B0 but later tasks should not rely on cross-file state. Coverage thresholds exist only for `src/ink`, `src/lib`, `src/app`, and the ink and lib lines are satisfied by tiny files, so they prove little yet.
- `allowCspViolation` in `e2e/support/test.ts` blanket-allows any console CSP error, not only the declared expected message.
- No WebKit keyboard test, and the 4 skips (trusted-CDP pen test and offline reload on both webkit projects) are allowed by spec §10 with a comment. Skips are unbounded; see issue 2.
- `scripts/ci.ts --from` exits 0 on a partial run (labelled PARTIAL). Fine for local reruns, but a script that calls `ci --from` could mistake it for a pass.

### 12. [nit] Port handling
- `scripts/port.ts` honours `PORT` as well as `E2E_PORT` and uses `process.cwd()`. A stray global `PORT` on this shared machine would shift the port. `strictPort` and `reuseExistingServer: false` make a collision fail loudly rather than test another worktree's server (good).

## 4. Deliverables (B0.md)

| § | Item | Status | Evidence |
|---|---|---|---|
| 1 | package.json fields, `.npmrc`, `.node-version`, ADR-0005 table, singletons, lockfile, `allowScripts` | Done | `package.json`, check:deps singleton line; `protobufjs` denied, others listed in author's note |
| 2 | tsconfigs, typecheck runner, `vite-env.d.ts`, `window.__nen` types | Done (amended) | Root `tsconfig.json` is a plain IDE config extending `tsconfig.app.json`, per A4 F6, not the spec's solution-style file. Correct. `scripts/typecheck.ts` runs `tsc --noEmit -p` per config |
| 3 | ESLint flat config, one boundary table, local plugin with RuleTester tests, bans, Prettier, `.editorconfig`, LF | Partly done | Works, with gaps in issues 2, 4, 5, 9. `.gitattributes` has `* text=auto eol=lf` |
| 4 | Source tree + READMEs, `src/test/recordingContext.ts` with test | Done | Folder READMEs reference `lib/scheduler` and the ADR-0002 §2 allowances |
| 5 | Tokens generator, `--compare-specimen`, `tokens:check` + contrast, `global.css`, `fonts.css` | Done | `tokens:check` passes; `tokens.ts` header "generated, do not edit". The specimen comparison result (14 diffs) is reported in the note. I did not re-verify each diff (**unverified**) |
| 6 | `index.html`, Vite config, CSP plugin, vendor assets, `__nen` hooks only in e2e | Done | CSP meta is first in `<head>`, charset at byte 487 (inside 1024). Matches `scripts/csp.ts`. No `__nen` in dist (check:dist). `no-referrer` meta present (F14). Viewport has no `user-scalable` |
| 7 | PWA, manifest, icons | Done (check issue 10) | Manifest `name`/`short_name` `NotEnoughNotes`, standalone, orientation any, `#F8F7FC`. Icons 192, 512, maskable 512, apple-touch 180 all under 100 KB (24-63 KB). Precache 4.02 MB / 213 files, no `quickjs-eval.wasm`. A non-root `NEN_BASE` build I did not run (**unverified**; icon links in `index.html` are absolute `/icons/...`) |
| 8 | Minimal shell | Done | Skip link, header with brand mark, "Made by Kav1n" subtitle, empty `<main id="nen-main">`. Matches `docs/design/brand/wordmark-light.svg`. Axe clean in light, dark and reduced motion (E2E) |
| 9 | Unit tests | Done | token generator, SPDX/singletons, ports, check-dist, ESLint RuleTester, recording context, `App.test.tsx`. **Missing:** `check-bundle` tests (issue 3) |
| 10 | Playwright | Done, one flaky test | 8 projects, 29 tests, 4 skipped; every project runs at least one test. `retries: 0`, 2 workers, `reuseExistingServer: false` |
| 11 | Scripts and npm scripts | Done | All 19 npm scripts present (`package.json:11-29`) |
| 12 | THIRD_PARTY_LICENSES, README Develop, `.gitignore` | Done | Not exhaustively checked line by line (**unverified** completeness of the licence table beyond a spot check) |
| 13 | Prove the gate bites (four breakages + fresh clone) | Done per note | I reproduced all four classes independently (section 2). Fresh-clone green run (354 s) is claimed in the note; my own run failed on the flake (issue 1) |

Acceptance: (1) singletons OK; (2) **not met in my run** (flake); (3) met; (4) met; (5) note has the required sections.

## 5. ADR follow-up (places B0 follows older text, and amendments)

B0 already follows the amended text for: `main.tsx` may import `sync`; scheduler in `lib/scheduler` (`src/lib/README.md`, worker rule); A4 F6 (no `composite`, no root `references`, per-config `tsc --noEmit -p`); worker import rules; F14 referrer meta; `@types/rbush` banned and `src/engine/rbush.d.ts` left for B1b.
- 16-character base64url ids and the library `?q=` route: not applicable to B0 (no id or library-route code). The `src/workers/protocol.ts` envelope uses `id: string`, which is compatible.
- Spec text: B0.md §2 still says solution-style root `tsconfig.json`; the author correctly followed A4 F6. The spec file should be updated.
- Table mismatch to settle: `features/text` allowing `prosemirror-*` (issue 5).

## 6. Author's deviations and proposals

- WinCairo WebKit pen patching and offline test restricted to Chromium: acceptable per spec §10; skipped tests carry a reason. Real-iPad behaviour is **unverified**, and WebKit-on-Windows fidelity is limited.
- `protobufjs` denied in `allowScripts`: fine, minimal approvals.
- `caniuse-lite` CC-BY-4.0 exception: acceptable and bounded (issue 8 for hardening).
- vitest `maxWorkers: 1` and `isolate: false`: accept, with the caveat in issue 11.
- Tokens specimen diffs: tokens.json is the source of truth; the diffs belong to the design owner.
- `short_name` = `NotEnoughNotes` (design docs do not specify): fine.

## 7. Checked and fine

- All typecheck gates, including both A4 F6 regression probes (no TS6307).
- Most lint boundary families, lint bans, and the disable-reason rule (section 2).
- Licence allowlist equals ADR-0007 §8 (runtime) with MPL-2.0 dev-only; singleton and excluded-package checks.
- check-dist detectors; CSP exact string and placement; viewport (no zoom block); light/dark `theme-color`; Apple Home Screen meta; manifest content as written.
- No third-party requests in the shell: `dist` references only `www.w3.org` (SVG xmlns), `react.dev` (React error text), and the Google API origins from the CSP `connect-src`.
- Icons committed as small PNGs (24-63 KB); `.gitignore`, `.npmrc`, `.node-version`, `.gitattributes` are correct; no secrets or `.env` in the diff.
- Initial JS 68.0 KB gz (budget 200 KB); precache 4.02 MB (budget 12 MB).
- Coverage threshold, format, unit and E2E failure probes fail `ci` (section 2).

## 8. Unverified

- Real iPad / Safari behaviour; WebKit-on-Windows is not Safari.
- The `NEN_BASE=/nen/` build; the 14 specimen differences individually; the full licence table; the platform-specific optional dependencies (check:deps sees only packages installed on this machine).
- Screenshots at 1180x820, 820x1180 and 320 pt in light and dark: I relied on the passing `@layout` E2E projects (webkit-pro13, 1024, split, slim; axe and overflow checks) and the design reference, and did not take separate screenshots.
- `npm audit` threshold level.
- I did not read `e2e/support/{pen,fingers}.ts` or `scripts/icons.ts` line by line.

## 9. Fix list for the author (in order)

1. Make `shell.spec.ts:258` deterministic and check with `--repeat-each=20` (issue 1).
2. `CI=1` in `ci.ts`, `forbidOnly`/`allowOnly:false` unconditionally, per-project test-count assertion (issue 2).
3. Editor budget: explicit entry pattern, fail-closed, unit test (issue 3).
4. Dynamic `import()` through the boundary table plus RuleTester (issue 4).
5. Then issues 5, 8, 9, 10 (small), and update the README and spec for issues 6 and 7.
