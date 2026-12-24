# TEST-TOOLS review (T14k, T14r), 2026-12-24, claude-sonnet-5-6

Reviewed `5a2b215b..44d3c794` on `Kav-1n/test-tools-review`. No code changed; temporary specs and probes removed.

## Verdict: FIX NEEDED

Two defects (F1, F2). Neither touches app code. Both fixes are small.

## Findings

### F1. Medium: the trace cleanup breaks kept traces of a context that outlives one test
`e2e/support/test.ts:60-74` (`dropFinishedTraceFiles`), comment at `:57-58`.

The kept names are those starting with `testId`. Files in `traces/resources/` (named by hash) and `traces/screencast/`
(named by page id) never do, so all of them are deleted. Playwright writes each resource once per tracing object
(`_appendResource` skips names in `_allResources`, `playwright-core/lib/coreBundle.js`), so a context that lives on
never writes them again, and the zip step silently skips missing files. The comment's "each new context writes again
every resource it needs" holds only for new contexts.

Shown with a `browser.newContext()` made in `beforeAll` (files referenced by the trace but missing from `trace.zip`):

| Case | Chromium | WebKit | Without the fixture |
|---|---|---|---|
| second test in the context fails | 27 of 89 missing | 17 of 25 missing | 0 |
| page loaded in `beforeAll`, first test fails | 6 of 93 missing | 0 of 24 | 0 |

The missing files are stylesheets, fonts, scripts, HTML, images and the web manifest. The trace still opens and
`playwright trace snapshot` still renders a DOM tree, but what it needs to look and load like the page is gone.

The same applies by code reading to a worker-scoped context or `APIRequestContext` (not run). No spec uses `beforeAll`
or a worker fixture today (`grep` of `e2e/`), so no current trace is affected. It would fail silently the day one does,
on exactly the failure someone needs to debug.

Possible fix: delete only files named after a finished test id and leave `resources/` alone (less saving), or skip
deletion once a context has survived a test.

### F2. Medium: a change to three public pages runs no test, though a test reads them
`scripts/scan-tests.txt:12`. `scripts/check-dist.test.ts:621-622` copies `public/about.html`, `public/privacy.html`,
`public/terms.html` and `public/legal.css`; the pattern lists only `index.html` and `public/terms.html`.
Shown: a `<script>` added to `public/privacy.html` gives `check-changed: PASS`, while `check-dist.test.ts` fails
(1 of 37). This is the miss T14k set out to remove. Fix: add the three paths to the pattern.

Method: I logged every `fs` read in a full unit run against the reading test and compared tracked files with the
patterns and each test's import graph. These three files were the only real gap (the other hit was `scan-tests.test.ts`
calling `existsSync` over every tracked file). Reads made outside the test runtime (child processes, Vite transforms)
are not covered by that log.

### F3. Low: `scan-tests.test.ts` does not see every disk read
`scripts/scan-tests.test.ts:10`. `DISK_READ` omits `existsSync`, `statSync`, `copyFileSync` and others: an unlisted
test using only `existsSync` passes. It also flags the word `readFile` in a comment (false failure; the `-` entry is
the way out). It does fail for a new unlisted `readFileSync` test. It cannot see reads through a helper (already noted
by the builder). It should not fail in a clean checkout with git (patterns only need tracked files).

### F4. Low: the reuse guard misses one way of reusing a context
`e2e/support/test.ts:62`. Playwright 1.65.2 also turns reuse on with the `_optionContextReuseMode` option, set by the
test server (`playwright/lib/runner/index.js:7117`) without `PW_TEST_REUSE_CONTEXT`, or with the `reuseContext`
option. Editor integrations can use this (unverified, not run). Effect is as F1, only in such a session.

### F5. Nit: the last list line is skipped without a final newline
`scripts/check-changed.sh:58-62`. `while read` drops it, while the JavaScript test still passes. Shown with
`truncate -s -1`. Use `while read -r test pattern || [ -n "$test" ]`.

### F6. Nit: non-ASCII file names are not matched
`scripts/check-changed.sh:54`. Git prints them quoted and escaped, so `\.css$` and the like do not match
(`-c core.quotePath=false` would fix it). Prettier already fails on such names (older behaviour), so the run does not
pass silently. No tracked file has such a name.

## Checked, no problem found
- Other workers and other paths: the folder is `<outputDir>/.playwright-artifacts-<workerIndex>/traces`, worker
  indexes are unique, and it matches the runner's `artifactsFolderName`. Only regular files under it are removed.
- Video, downloads, HAR files and temporary screenshots are written outside `traces/` (read in the source).
- `testId` does start the `.trace`, `.network`, `.stacks` and zip names, including `-retryN` and `-recordingN`.
  Retries are 0 in the config; `trace` is `retain-on-failure`, `off` in perf projects and `b10-search`.
- Writes still in flight: each chunk is synced and zipped before the test's teardown ends.
- Page fixture tests and a test with two contexts: complete traces on Chromium and WebKit, 0 missing files.
- "Pass, fail, pass in one worker" cannot happen: Playwright starts a new worker after a failed test. The order was run
  as written with `--workers=1`.
- All specs import `support/test.ts`.
- Bash `grep -E` and JavaScript regexes match the same files for every pattern (2,309 tracked files).
- Empty change list and unmatched file: PASS, no Vitest run. A name with spaces is matched and its test runs.
- `?raw` imports are followed by `vitest related` (Vitest strips the query).

## Cost of the added scans (one-file change, server load 6 to 10)
| Changed file | Before | After |
|---|---|---|
| `src/app/status/StatusHost.tsx` | 86 s, 65 files | 114 s, 72 files |
| `src/features/export/runtime.ts` | 113 s, 50 files | 132 s, 56 files |

About 20 to 30 s more (17 to 33 %). Acceptable for a pre-commit check, in my view.

## Checks
| Check | Result |
|---|---|
| `format:check`, `typecheck` (4 projects), `lint` | pass |
| All unit tests (`vitest run --maxWorkers=2`) | 443 files passed, 1 skipped; 5,924 tests passed, 2 expected fail, 3 skipped |
| `e2e/shell.spec.ts`, all 8 projects | 21 passed, 2 skipped (offline reload on the two WebKit full projects) |
| Temporary trace spec, Chromium and WebKit landscape, with and without the fixture | 3 passed, 4 failed on purpose in each of the 4 runs |
| `playwright trace snapshot` on 10 of those traces | all rendered a DOM tree |

## Unproven
- The builder's disk figures (160 MB to 89 MB) and any full-length run were not re-measured.
- UI mode, `--headed` debugging and editor integrations were not run.
- Video, download and HAR cases were read in the source, not run (the config records no video).
- A worker-scoped context or request context was not run.
- Trace completeness was checked by file references and Playwright's `trace` command, not in the graphical viewer.
