# ADR-0007: Testing, quality gates and the `npm run ci` merge gate

- **Status:** accepted (A4 review may amend) · Amended 2026-12-06 (A4)
- **Amended:** 2026-12-06 (coordinator): `tokens:check` also runs the contrast audit; `check:licenses` became
  `check:deps` (licences + singletons + exclusions); Zlib allowed; precache budget 12 MB raw; transformers.js replaced
  by `onnxruntime-web` (ADR-0005)
- **Date:** 2026-12-06
- **Deciders:** coordinator
- **Inputs:** ADR-0001; `docs/research/web-pencil-platform.md` (R4a, §1 Pointer Events, §3 latency);
  `docs/research/ipad-ux-gestures.md` (R3, viewports and Split View widths); `docs/research/sync-drive.md` (R5, §7
  test strategy); `docs/research/ink-and-content-tech.md` (R6, nothing benchmarked on an iPad yet)

## Context
- Every automated check must run on this Windows 11 machine: Node 26 for unit tests, Playwright **WebKit** (a 27.x
  build, the closest engine to iPadOS Safari we can run) and **Chromium**. There is no Mac and no iPad in the loop.
- Playwright WebKit on Windows is not iPadOS: no real Apple Pencil, no multi-touch hardware, different font
  rasterisation, no 120 Hz. Real-device behaviour (latency, palm rejection, hover, jetsam limits, Home Screen
  install) can only be confirmed by the user on their iPad (H1 checklist, Q1 measurements).
- Many AI workers build in parallel worktrees, and other projects run Playwright on the same machine at the same
  time. Ports collide unless every checkout picks its own.
- Workers are different models. The gate must be strict, uniform and fully automatic, so that "green" means the
  same thing for every task. A reviewer from another model family checks every build task (ADR process).

## Decision

### 1. Repository shape
- **One npm package at the repo root** (no workspaces): `src/` (app), `e2e/` (Playwright), `scripts/` (Node
  tooling), `public/` (static files). Node **26.14**, npm 11. `.npmrc`: `save-exact=true`, `engine-strict=true`.
- Every dependency is pinned to an exact version from the ADR-0005 table (verified on npm on 2026-12-06). A task
  that adds a dependency checks it with `npm view <pkg> version license` and records it in
  `THIRD_PARTY_LICENSES.md` (§8).
- npm 11 runs install scripts only for packages listed in `package.json` → `allowScripts` (for example
  `esbuild`). List the exact `name@version` entries needed; nothing else.
- Node tooling scripts are TypeScript run directly by Node 26 type stripping (`node scripts/x.ts`), so they use only
  erasable syntax (no enums, no namespaces, no parameter properties).

### 2. TypeScript
> Amended 2026-12-06 (A4 F6): no `composite` and no root `references`; `scripts/typecheck.ts` checks four configs independently.

- TypeScript **6.0.3** (typescript-eslint 8.74 supports `<6.1`; TS 7 is not supported yet).
- Base flags: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
  `noFallthroughCasesInSwitch`, `noImplicitReturns`, `verbatimModuleSyntax`, `isolatedModules`,
  `useDefineForClassFields`, `forceConsistentCasingInFileNames`, `skipLibCheck: true`, `moduleResolution: bundler`,
  `target`/`lib` ES2023, `jsx: react-jsx`. Path alias `@/*` → `src/*`.
- **Separate projects so purity is enforced by the compiler**, all checked by `npm run typecheck`:

  | Project | Includes | `lib` / `types` | Why |
  |---|---|---|---|
  | `tsconfig.app.json` | `src/**` except workers and `src/ink` | ES2023, DOM, DOM.Iterable | the app |
  | `tsconfig.ink.json` | `src/ink/**`, `src/lib/pure/**` | ES2023 only, `types: []` | ink math is pure: no DOM, no Node |
  | `tsconfig.worker.json` | `src/workers/**` (and what they import) | ES2023, WebWorker | worker code must not touch the DOM |
  | `tsconfig.node.json` | `scripts/**`, `e2e/**`, root config files | ES2023, `@types/node` | tooling |

  The projects are **not** composite: no config sets `composite` and the root `tsconfig.json` has no `references`
  (a composite project rejects any imported file outside its own file list with TS6307, and a `noEmit` project cannot
  be referenced). `tsconfig.json` is a plain IDE config that extends `tsconfig.app.json` and covers all of `src`.
  `npm run typecheck` runs `scripts/typecheck.ts`, which runs `tsc --noEmit -p <config>` on each of the four configs
  independently and fails if any fails. A config's includes are its roots: files it imports from other folders are
  type-checked again under the importing config. So the app project type-checks the `src/ink` files it imports,
  worker-reachable code (`features/<x>/worker.ts`, `ink`, worker-safe `lib`, ADR-0002 §2) is checked against the
  WebWorker lib, and the ink project must compile on its own. B0 applies this now.
- `any` only with a comment that says why. `@ts-expect-error` only with a reason; `@ts-ignore` is banned.

### 3. Lint and format
- ESLint **10** flat config: `@eslint/js` recommended, typescript-eslint **`strictTypeChecked`** (+
  `stylisticTypeChecked`), `eslint-plugin-react-hooks` 7 recommended for React folders, and the
  **import-boundary rules of ADR-0002 §2** via `no-restricted-imports` (one block per folder).
- `eslint-plugin-jsx-a11y` 6.10.2 peers on ESLint ≤ 9, so it is **not installed**. Accessibility is enforced by axe
  in every E2E project (§5) and by the reviewer's manual checks. Add it when it supports ESLint 10.
- `--max-warnings 0`. A disabled rule needs an inline reason (`-- reason`).
- Prettier 3.10: `printWidth: 100`, single quotes, trailing commas, LF line endings.

### 4. Unit, component and property tests (Vitest 5)
- `vitest run --coverage` (v8 provider). Default environment `node`; component tests (`*.test.tsx`) use **jsdom**.
  `fake-indexeddb` for storage tests (import `fake-indexeddb/auto` in the storage test setup only).
- **fast-check** property tests are required for: the stroke codec (encode → decode round-trip, bounded
  quantisation error), ink math invariants (no NaN, monotone timestamps, bounded outline), fractional ordering,
  HLC ordering, every Yjs merge rule in ADR-0003 (convergence in any delivery order, no lost strokes), undo/redo
  (undo∘redo is identity on local changes, never touches remote changes), and the sync engine against the fake
  Drive (ADR-0004: random interleavings, duplicates, crashes, network failures → all devices converge, nothing lost).
- Canvas output is not unit-tested in jsdom. Renderers take an injected 2D-context interface; unit tests use a
  recording mock (`src/test/recordingContext.ts`) to assert draw calls. Pixel-level checks run in Playwright (§5).
- Time, randomness and IDs are injected (clock, RNG, id factory) so tests are deterministic.
- **Coverage thresholds** (lines / branches), enforced in `vitest.config.ts`:

  | Folder | Lines | Branches |
  |---|---|---|
  | `src/ink/**`, `src/model/**`, `src/storage/**`, `src/sync/**`, `src/lib/**` | 85% | 80% |
  | `src/engine/**`, `src/features/**` | 75% | 65% |
  | `src/ui/**`, `src/app/**`, `src/platform/**` | 60% | 50% |

  A task that creates a folder adds its line; thresholds are never lowered without a coordinator decision.
  `src/main.tsx`, the thin entry files in `src/workers/**` and `src/test/**` are excluded from coverage (E2E covers
  the entry points).

### 5. End-to-end tests (Playwright 1.65)
- Playwright runs against a **production-mode build** served by `vite preview` (so the CSP meta tag and the service
  worker are real). The E2E build is `vite build --mode e2e` into `dist-e2e/`: identical to production except that
  it (a) adds the `harness.html` entry for engine-level tests and (b) installs the read-only `window.__nen` test
  hooks (state inspection, deterministic clock and ids, a `ready` promise). Both are compiled out of `npm run build`
  (guarded by `import.meta.env.MODE === 'e2e'`), and `scripts/check-dist.ts` fails if either appears in `dist/`.
- **Projects** (all with `deviceScaleFactor: 2`; touch projects use `hasTouch: true`):

  | Project | Browser | Viewport | Runs |
  |---|---|---|---|
  | `webkit-landscape` | WebKit | 1180×820 | full suite |
  | `webkit-portrait` | WebKit | 820×1180 | full suite |
  | `chromium-landscape` | Chromium | 1180×820 | full suite (+ trusted-pen tests, see below) |
  | `webkit-pro13` | WebKit | 1366×1024 | tests tagged `@layout` |
  | `webkit-1024` | WebKit | 1024×768 | `@layout` |
  | `webkit-split` | WebKit | 507×1180 | `@layout` (Split View ⅔ of an 11-inch iPad in portrait) |
  | `webkit-slim` | WebKit | 320×800 | `@layout` (narrowest Split View / Slide Over) |
  | `chromium-desktop` | Chromium | 1440×900, no touch, DPR 1 | tests tagged `@desktop` (mouse, trackpad, keyboard) |

  `@layout` tests cover every primary screen: no horizontal overflow, nothing clipped, all chrome reachable, axe
  clean, screenshot to `.shots/` when `SHOTS=1`.
- **Shared fixtures in `e2e/support/`** (created by B0, extended by later tasks; specs import `test` and `expect`
  from `e2e/support/test.ts`, never from `@playwright/test`):
  - an auto fixture that **fails the test** on any `console.error`, `pageerror` or CSP `securitypolicyviolation`
    unless the test declares that message as expected;
  - `expectNoAxeViolations(page)` — tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice`; any
    violation of any impact fails. A rule may be disabled only for a confirmed false positive, with a comment;
  - `setColorScheme(page, 'light' | 'dark')` and `setReducedMotion(page)`;
  - **`pen`**: draws strokes with `pointerType: 'pen'`, pressure, tilt/altitude/azimuth, coalesced samples and
    timing. *Synthetic mode* dispatches constructed `PointerEvent`s on the ink surface (all browsers). *Trusted
    mode* (Chromium only) sends CDP `Input.dispatchMouseEvent` with `pointerType: 'pen'`, so the real browser
    event path, coalescing and `touch-action` handling are exercised. **The engine must never require
    `isTrusted`**, must accept `getCoalescedEvents()` returning `[]` (fall back to `[event]`, R4a Bug 284852), and
    must work when `getPredictedEvents` is missing;
  - **`fingers`**: multi-touch gestures (1–4 fingers: tap, hold, drag, pinch) as synthetic touch-type
    `PointerEvent`s with distinct `pointerId`s and contact sizes (`width`/`height`), plus palm-shaped contacts for
    palm-rejection tests;
  - `shot(page, name)`: writes `.shots/<TASK_ID>/<project>-<name>.png` when `SHOTS=1` (gitignored; for reviewers).
- **Test titles start with PRD feature IDs** in brackets, one bracket per ID: `[INK-3][HIST-1] undo a stroke`.
  Every P0 feature in a task's scope has at least one E2E test; the hand-off note maps feature → test.
- Selectors: `getByRole` / `getByLabel` first; `data-testid` only for canvases and layers.
- Every primary screen and every dialog, sheet, popover and menu state is axe-checked in **light and dark**.
  Animated components are also checked with reduced motion (no transform/opacity animation longer than 100 ms).
- `retries: 0` (flaky tests are fixed, not retried); `workers` from `E2E_WORKERS` (default 2); traces on failure.
- **No committed visual baselines during the build phase.** Reviewers look at `.shots/`. Task V1 adds
  `toHaveScreenshot` baselines (WebKit, light + dark, landscape + portrait, each PNG < 1 MB) once the UI is stable.

### 6. Ports
`scripts/port.ts` derives a stable port in **5310–5809** from a hash of the checkout path. `npm run dev`,
`npm run preview` and Playwright's `webServer` all use it with `--strictPort`. `E2E_PORT` (or `PORT`) overrides it.
Never use 5173 or any fixed port.

### 7. The merge gate: `npm run ci`
> Amended 2026-12-10 (coordinator, C3 and C6 rulings): lazy kits for code a feature needs only sometimes (below).

`node scripts/ci.ts` runs these stages in order, prints each stage's duration, and stops at the first failure:

1. `format:check` (Prettier)
2. `lint` (ESLint, max warnings 0)
3. `typecheck` (all four TypeScript projects)
4. `tokens:check` (`src/design/tokens.css` is up to date with `docs/design/tokens.json`, and
   `python docs/design/tools/contrast.py` exits 0; the script fails with a clear message if Python 3 is missing)
5. `test:coverage` (Vitest + thresholds)
6. `build` (production) → `check:dist` (no test hooks, no `harness.html`, no source maps with source content, no
   secrets such as `GOCSPX-` or `client_secret`) → `check:bundle` (gzip budgets below)
7. `build:e2e` → `e2e` (all Playwright projects)
8. `check:deps` (§8: licences, singleton packages, excluded packages)
9. `audit` (`npm audit --audit-level=high --omit=dev`, then a non-failing full audit printed for information)

A task is mergeable only when `npm run ci` is green at its final commit, the tail of the output is pasted in its
note, and its independent review passes. The coordinator re-runs `npm run ci` after every merge.

**Bundle budgets (gzip, checked by `scripts/check-bundle.ts`):** initial JS for the library screen ≤ **200 KB**;
the editor chunk ≤ **250 KB** (TipTap, pdf.js, pdf-lib, KaTeX and onnxruntime-web are lazy or worker chunks outside
both budgets); total precache ≤ **12 MB raw** (uncompressed bytes in the Workbox precache manifest). The precache
includes the pdf.js cMaps, standard fonts and wasm decoders, the KaTeX fonts and the static export fonts; it excludes
the opt-in recognition models and the ORT wasm files, which are runtime-cached in `nen-models` (ADR-0005 §6).

**Lazy kits:** code a feature needs only sometimes is built as a lazy kit, so the editor chunk stays within its budget.
A kit is a loader module that owns one dynamic `import()`: `loadX()` starts the import once and returns a shared promise
that never rejects (a failed import resolves `null`, and the next call tries again), and `x()` returns the loaded kit or
`null`. Two kits exist: C3's `src/ink/shapes/arrowKit.ts`, which loads `src/ink/shapes/arrow.ts`, and C6's
`src/ink/dashKit.ts`, which loads `src/ink/dash.ts`.

- **Load:** `src/app/editor/installs.ts` starts both kits when the editor opens (`:286`, `:290`) and never awaits them,
  so nothing on the input path waits for a kit. Code that draws outside the editor waits for the kit or imports the
  module itself: library thumbnails await `loadDashKit()`, and PDF and SVG export import `@/ink/dash` in the export
  worker, which carries its own copy (`docs/notes/C6.md:84-108`).
- **Offline:** the kit chunks are in the service worker precache (`docs/notes/C3.md:80-81`, evidence at `:454`;
  `docs/notes/C6.md:108`).
- **Before a kit loads:** the feature behaves as it did before its task. Arrows are off, so an arrow held in that window
  may snap as a line (`docs/notes/C3.md:72-76`, `:534-535`). Dashed and dotted strokes draw solid and redraw dashed once
  the kit lands; the style stays in the model and the saved bytes (`docs/notes/C6.md:78-82`; `src/ink/dashKit.ts:4-9`).
  A failed load leaves this state, with no message, until the next editor open tries again.
- **No static imports:** no editor or library-entry module may import `src/ink/shapes/arrow.ts` or `src/ink/dash.ts`
  statically; type-only imports are fine (`docs/notes/C3.md:510-511`). At `1590bcc3` only the loaders (with `import()`),
  the export worker's `src/features/export/pdf/strokes.ts` and unit tests import them.
- **Tests:** no test scans the import graph for the kits at `1590bcc3`; C6's review checked it with `git grep`
  (`docs/notes/C6-review.md:117`). The kit tests pin the exports and the before-load behaviour: `src/ink/index.test.ts`
  (`RUNTIME_EXPORTS`, the test at `:207`), `src/ink/dashKit.test.ts`, `src/ink/shapes/arrow.test.ts:92`,
  `src/engine/render/dashLate.test.ts` (`:216`, `:275`, `:334`), `src/engine/tools/arrows.test.ts:256` and
  `src/app/editor/installs.test.ts:222`. C6b (T14m) adds an import-graph guard in the style of
  `scripts/catalogue-guards.test.ts`, which walks the library entry's static closure: it fails when `src/ink/dash.ts` or
  `src/ink/shapes/arrow.ts` joins the static closure of the library entry or of the editor route chunk; dynamic imports
  and the export chunk stay allowed.
- **Caps:** each feature got its own editor chunk cap: C4 +3.3 KB gz (`docs/notes/C4.md:100`, `:172`), C3 +3.0
  (`docs/notes/C3.md:65`) and C6 +4.0 (ruling 7, `docs/notes/C6.md:65`). The editor chunk was 243.7 KB gz in train 13's
  final CI (`0ab1b166`); C6 adds +4,111 B (`docs/notes/C6-review.md:114`), about 247.7 of 250 KB until train 14's CI
  measures it. The next editor feature needs a kit or a budget ruling (T14l).
- **Rulings:** C3's lazy arrow kit, ruling `msg_fa475c701c83` option B, ruled 06:02 (`docs/notes/C3.md:63-82`). C6's
  dash kit split under ruling 7's +4.0 KB cap, ruled 06:59 (`docs/notes/C6.md:3-5`, §3 at `:65-127`), with the load
  started from `installs.ts` at 07:33 (`:74-76`; commit `1270f84d` at `:286`; bundle history step 4 at `:121`).

### 8. Licences
> Amended 2026-12-07 (B1a review): vendored source may also use the SunPro (fdlibm) notice licence.

- `THIRD_PARTY_LICENSES.md` lists every runtime dependency, font, icon set and model: name, version, licence,
  source URL, and where it is used.
- Vendored source (upstream code copied or adapted into `src/`) follows the same allowlist, plus **SunPro** (the
  fdlibm notice: "Permission to use, copy, modify, and distribute this software is freely granted, provided that
  this notice is preserved"). The upstream notice stays verbatim in the file, and `THIRD_PARTY_LICENSES.md` §4 lists
  the file, source URL and commit, licence, and what was changed.
- `scripts/check-deps.ts` (`npm run check:deps`) reads the installed dependency tree (`npm ls --all --json` plus each
  package's `package.json`) and fails on:
  1. a licence outside the allowlist: MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, CC0-1.0, Unlicense,
     BlueOak-1.0.0, OFL-1.1, Python-2.0, Zlib. SPDX expressions are evaluated: every operand of `AND` must be
     allowed, and at least one operand of `OR` (so pako's `(MIT AND Zlib)` passes). Dev-only tools may also be
     MPL-2.0 (axe-core). AGPL, GPL, LGPL, SSPL, BUSL and CC-BY-SA are never allowed (ADR-0005 §10);
  2. more than one installed version of a singleton package: `yjs`, `prosemirror-model`, `prosemirror-state`,
     `prosemirror-view`, `prosemirror-transform` (duplicates break Yjs type identity and ProseMirror `instanceof`
     checks);
  3. any package on the ADR-0005 §10 exclusion list (for example `@huggingface/transformers`, `y-prosemirror`,
     `lamejs`).
- `scripts/licence-exceptions.json` starts empty. It may list a **dev-only** package with a licence outside the
  allowlist, each entry with `name@version`, licence, reason and the coordinator's approval date. A runtime
  exception needs an ADR amendment.

### 9. Performance and device verification (outside the gate)
> Amended 2026-12-06 (A4 F8): B1b defines the input-trace format (the single ink owner is retired).

- Performance numbers are not asserted in `npm run ci` (timing on a shared Windows machine is noisy). `npm run
  bench` (Vitest bench + a Playwright `@perf` project) measures the ADR-0002 budgets; Q1 owns it and records
  results with hardware details.
- **Input traces:** the engine records and replays normalised input sample streams (`.nentrace.json`: pointer
  type, id, x/y in CSS px, pressure, altitude/azimuth/twist, width/height, timestamps, plus viewport). The hidden
  diagnostics HUD (P1) exports traces from a real iPad; tests and benchmarks replay them. B1b defines the format.
- The real-iPad checklist (H1) covers what automation cannot: Pencil latency (240 fps slow-motion video), palm
  rejection while resting a hand, hover, Scribble interference, Home Screen install, offline start, storage
  persistence, memory on a 500-page PDF, rotation and Split View.

## Options considered
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| npm workspaces (packages for ink/model/sync) | Hard package boundaries | More config; the ink/model split is enforced as well by tsconfig projects + lint | Rejected |
| **Single package + tsconfig projects + lint boundaries** | Simple, fast, purity still compiler-enforced | Boundaries rely on lint config being right | **Chosen** |
| Vitest browser mode for canvas tests | Real canvas in unit tests | Extra dependency; Playwright harness already covers it | Rejected for now |
| Committed screenshot baselines from day one | Catches visual regressions early | Constant churn and merge conflicts while the UI is being built | Deferred to V1 |
| Retries in E2E | Greener runs | Hides real races in input/sync code | Rejected |

## Consequences
> Amended 2026-12-06 (A4 F8): B1b defines the trace format and the `pen` helper semantics (the single ink owner is retired).

- **Positive:** one command defines "done" for every worker; WebKit runs in every gate; purity and import rules are
  machine-checked; parallel worktrees never fight over ports.
- **Negative / risks:** the gate gets slower as E2E grows (mitigation: `@layout`/`@desktop` subsets, 2+ workers,
  E2E specs that seed state through the test hooks instead of long UI setups). Synthetic input cannot prove real
  Pencil behaviour (mitigation: trusted CDP pen events in Chromium, trace replay, H1/Q1 on a real iPad).
- **Follow-ups:** B0 builds all of this; B1b defines the trace format and the `pen` helper semantics; Q1 adds
  `npm run bench`; V1 adds visual baselines.

## Verification
- B0's note shows a green `npm run ci` on a clean clone, with every stage executed and WebKit included.
- A deliberately broken import, a DOM call inside `src/ink`, a CSP violation and an axe violation each make the
  gate fail (B0 demonstrates each once, then reverts).

## Amendment log
- 2026-12-06 · A4 F6 · §2 · no `composite`, no root `references`; `tsconfig.json` is a plain IDE config;
  `scripts/typecheck.ts` runs `tsc --noEmit -p` on the four configs independently; imported files are checked under
  the importing config.
- 2026-12-06 · A4 F8 · §9, Consequences · the retired single ink owner replaced by B1b (trace format, `pen` helper semantics).
- 2026-12-07 · B1a review · §8 · vendored source may use SunPro (fdlibm, `src/ink/detmath.ts`) with the notice kept
  verbatim and a `THIRD_PARTY_LICENSES.md` §4 entry.
- 2026-12-10 · coordinator (C3 and C6 rulings) · §7 · lazy kits: C3's arrow kit and C6's dash kit start loading when the
  editor opens, are never awaited and are precached; no editor or library-entry module imports a kit's module statically
  (an import-graph guard comes with C6b, T14m); per-feature editor caps C4 +3.3, C3 +3.0 and C6 +4.0 KB gz.
