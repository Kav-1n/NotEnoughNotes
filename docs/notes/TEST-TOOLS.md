# TEST-TOOLS (T14k, T14r), 2026-12-24, claude-sonnet-5-6

Branch `Kav-1n/test-tools` from `5a2b215b`. No app code changed.

## T14k: tests that read files from disk
- How the list was built: one full unit run with every `fs` read logged against the test file that made it, plus a
  search for `?raw` and `import.meta.glob`. The list is `scripts/scan-tests.txt` (test file, path regex).
- `check-changed.sh` adds each listed test whose regex matches a changed, deleted or renamed file, in the same
  `vitest related` run. This also covers non-code files (CSS, HTML, JSON, Markdown, SVG, PDF fixtures), which the
  script never passed to Vitest before.
- `scripts/scan-tests.test.ts` fails if a test with a direct disk read is not listed, or a line goes stale. Limit: it
  does not see a test that reads only through a helper in another file; add such a test by hand.
- Shown: `<p>Probe literal text</p>` appended to `src/app/status/StatusHost.tsx`. Old script: Vitest ran 65 files, all
  passed. New script: 72 files, `noLiterals.test.ts` failed on that literal. A `#ff0000` rule appended to
  `Indicators.module.css` (no code file changed) ran 3 tests and failed the raw-colour test. Both probes removed.
- Cost: a change under `src/` now also runs the whole-tree scans (catalogue guards, boot graph, CSS variables, three
  security tests).

## T14r: trace disk use
- Cause (Playwright 1.65.2): every context writes its trace, network log, screencast frames and snapshot resources to
  `test-results/.playwright-artifacts-<worker>/traces`, and the folder is removed only when the worker exits.
- Fix: an automatic fixture in `e2e/support/test.ts` (every spec imports it) deletes the finished tests' files there
  before the next test starts. Trace settings, tests and checks are unchanged.
- It relies on Playwright internals (folder name, files named after the test id). If an upgrade changes the folder,
  the fixture does nothing; re-measure after an upgrade.

Peak size of `test-results` (sampled each second, `chromium-landscape`, 2 workers, same `build:e2e` output):

| Specs | Tests | Before | After |
|---|---|---|---|
| `d4c-editor` | 12 | 112 MB | 93 MB |
| `d4c-editor`, `b4-pages` | 23 | 160 MB | 89 MB |

Before, the size grows with each test until a worker exits. After, it falls back between tests, so the peak is what the
tests running at that moment write (one `d4c-editor` axe test alone traces about 75 MB) and should not grow with the
length of the run. A full-length run and WebKit were not measured.

- A failing trace still opens: a temporary spec (three passing tests, then a failing one, one worker) left a
  `trace.zip` with 47 referenced files, none missing; `npx playwright trace open` and `trace actions` read it. The spec
  was removed.
