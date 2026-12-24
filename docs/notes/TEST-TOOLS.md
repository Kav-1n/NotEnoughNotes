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
  before the next test starts, only when no context can still need them (below). Trace settings, tests and checks are
  unchanged.
- It relies on Playwright internals (folder name, files named after the test id, the context lists and the private
  `_reuseContext` fixture). After an upgrade, re-measure: a moved folder or a missing list means nothing is deleted; a
  removed `_reuseContext` fails every spec at setup with an "unknown parameter" message.

### Fix 1, after review (F1 to F6)
- F1: a context writes each resource once, so one outliving a test still needs old files. Nothing is deleted while any
  browser context (`playwright._allContexts()`, every browser this worker launched) or API request context
  (`playwright.request._contexts`) is open. These are the lists Playwright's runner traces. Electron and Android
  contexts are not in them and cannot be seen this way; the suite has none.
- F4: the open-context check does not cover reuse (by code reading, a reused context leaves the client list), so the
  fixture also skips when Playwright's `_reuseContext` is true, which combines `PW_TEST_REUSE_CONTEXT`, the
  `reuseContext` option and the test server's mode. Only the option was run.
- F2: `public/about.html`, `privacy.html` and `legal.css` now run `check-dist.test.ts`. A `<script>` added to
  `privacy.html` made `check-changed.sh` fail (1 of 37); removed.
- F3: more read calls are detected (`openSync(` only with a bracket: a variable named `openSync` gave a false failure).
- F5, F6: a last line without a newline is read; git no longer quotes non-ASCII names.

Traces of a test failing on purpose, referenced files missing from `trace.zip` (temporary specs, since removed; one
worker):

| Case | Project | No fixture | First fixture | Now |
|---|---|---|---|---|
| `beforeAll` context, second test fails | Chromium / WebKit | 0 / 0 | 26 of 117 / 17 of 23 | 0 / 0 |
| page loaded in `beforeAll`, first test fails | Chromium / WebKit | 0 / 0 | 9 of 92 / 4 of 37 | 0 / 0 |
| `beforeAll` request context | Chromium / WebKit | 0 / 0 | 1 of 3 / 1 of 2 | 0 / 0 |
| page tests, third fails (clean-up active) | Chromium / WebKit | 0 / 0 | 0 / 0 | 0 / 0 |
| `reuseContext: true` | Chromium / WebKit | 0 / 0 | 10 of 15 / 11 of 15 | 0 / 0 |

### Disk peak
Peak size of `test-results` (sampled each second, `chromium-landscape`, 2 workers, same `build:e2e` output),
`d4c-editor` and `b4-pages`, 23 tests passed both times: **161 MB without the clean-up, 93 MB with it** (the first,
unsafe version gave 89 MB).

Without the clean-up the size grows with each test until a worker exits. With it, it falls back between tests, so the
peak is what the tests running at that moment write (one `d4c-editor` axe test alone traces about 75 MB) and should not
grow with the length of the run. A full-length run, and disk use on WebKit, were not measured. A spec that leaves a
context open would stop the clean-up in its worker: safe, but no saving.

`e2e/shell.spec.ts` on all projects: 21 passed, 2 skipped (as before).
