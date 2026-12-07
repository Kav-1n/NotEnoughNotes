# B0-fix — coordinator rulings on the B0 review (2026-12-06)

Source: `docs/notes/B0-review.md` (commit `3552f22` on `Kav1n/b0-scaffold`). Verdict: FIX NEEDED, with 0 blockers,
4 major, 7 minor and 1 nit. **I accept every finding** except where a ruling below changes it. Fix everything here in
the B0 worktree, on branch `Kav1n/b0-scaffold`, inside B0's allowed paths. Then re-run the full gate.
B0 is the gate every later task copies, so every fix fails closed and gets a test.

## Required fixes

1. **Issue 1: the flaky keyboard E2E** (`e2e/shell.spec.ts:258`).
   - Find the real cause, for example a re-render that replaces the skip link after first paint, or Tab arriving
     before the document has focus.
   - Fix whichever side is wrong, the app or the test. Wait for `window.__nen.ready` and give the document focus
     explicitly, either with `page.bringToFront()` plus focus on `body` or with a click on a neutral point.
   - Assert with the auto-retrying `toBeFocused()`. No fixed sleeps.
   - Keep `retries: 0` (ADR-0007 §5).
   - Proof: both of these runs finish with zero failures, and both tails go in the note:
     - `npx playwright test --project=chromium-desktop -g keyboard --repeat-each=20`;
     - the full Playwright suite with `--repeat-each=3`.
2. **Issue 2: `.only` skips tests silently.**
   - (a) `scripts/ci.ts` sets `CI=1` in the environment of every child stage.
   - (b) Vitest and Playwright both forbid `.only` when `CI` is set: `allowOnly: !process.env.CI` and
     `forbidOnly: Boolean(process.env.CI)`. Local ad-hoc runs may still use `.only`.
   - (c) Add a local lint rule, `nen/no-only-tests` (error, all test and e2e files). It catches `.only` on `it`,
     `test`, `describe`, `suite`, `test.describe` and `test.describe.serial`/`parallel`.
   - (d) `ci.ts` reads Playwright's JSON report and fails unless each of the 8 projects ran at least one test.
     Fail the same way unless both Vitest projects, `node` and `jsdom`, ran at least one test.
   - (e) Print the skipped count per project in the stage summary.
   - RuleTester cases for (c).
3. **Issue 3: the editor budget must fail closed.**
   - The editor route entry is fixed as **`src/app/editor/index.tsx`**. B1b creates it, and the router loads it with
     a dynamic `import()`.
   - Put the pattern in one exported constant in `scripts/check-bundle.ts`. Document it in `src/app/README.md`.
   - Editor bytes = gzip total of the editor entry chunk plus its static-import closure, minus every chunk already
     in the library's initial closure. Splitting the editor into sub-chunks then cannot hide bytes. Measure the
     initial budget with the same closure method.
   - Dynamic imports from the editor stay outside both budgets (ADR-0007 §7), for example TipTap.
   - Fail with a clear message when any file exists under `src/app/editor/` but no manifest entry matches. Today no
     such folder exists, so the check prints `not built yet` and passes.
   - Add `scripts/check-bundle.test.ts` with a fixture manifest. Cover:
     - key matching;
     - closure arithmetic, including a chunk shared with the initial closure;
     - an editor overrun that fails;
     - a missing editor chunk while editor sources exist, which fails;
     - no editor yet, which passes.
4. **Issue 4: dynamic imports.**
   - Run the same folder and package table on every `ImportExpression` whose source is a literal: a string, or a
     template literal without expressions.
   - A non-literal `import()` in `src/` is an error everywhere. An `eslint-disable` with a reason is the escape
     hatch.
   - `import.meta.glob` in `src/` is banned the same way.
   - RuleTester cases for each case, and re-run the reviewer's `import('@/engine/foo')` probe from `src/model`.
5. **Issue 5: the boundary table.**
   - (a) `features/text` loses direct `prosemirror-*`. ADR-0002 §2 allows `@tiptap/*` (including `@tiptap/pm/*` and
     `@tiptap/y-tiptap`) and `katex`, so ProseMirror is imported only through `@tiptap/pm/*`. Direct
     `prosemirror-*` imports would be undeclared phantom dependencies.
   - (b) **Deny by default for bare package imports.** Each folder row lists its allowed packages, from the ADR-0002
     §2 table and the ADR-0005 §1 usage column. Any other bare specifier fails, type-only imports included. Node
     built-ins stay limited to `scripts/`, config files and `e2e/`.
   - (c) One shared module holds the excluded-package list. Both the ESLint plugin and `check-deps.ts` use it.
   - (d) Any file directly under `src/` fails lint, except `main.tsx` and `*.d.ts`.
   - (e) Compute the `src`-relative path from the repo root, not with `lastIndexOf('/src/')`.
   - RuleTester cases for (a), (b) and (d).
6. **Issue 6.** The README says that stage 9 runs `npm audit --audit-level=high --omit=dev` (ADR-0007 §7). It also
   says the stage needs the network, fails offline, and prints the full audit for information only.
7. **Issue 7.** Use `process.env.npm_execpath` when it is set. Otherwise keep today's fallback. Put this in one
   shared helper used by `ci.ts`, `audit.ts` and `check-deps.ts`.
8. **Issue 8: licence exceptions.**
   - Normalise licence ids before the never-allowed check: case-insensitive, with version and `+`/`-or-later`
     suffixes stripped. The check must catch `GPLv3`, `GPL-3.0+`, `AGPL-3.0-only`, `LGPL-2.1`, `SSPL-1.0`,
     `BUSL-1.1` and `CC-BY-SA-4.0` (ADR-0007 §8).
   - `approvedDate` must be an ISO `YYYY-MM-DD` date that is not in the future.
   - The key must be `name@exact-version`, scoped names included.
   - An exception that matches no installed package prints a warning.
   - Runtime packages still can never be excepted.
   - Unit tests for each rule.
9. **Issue 9.**
   - Ban `setHTMLUnsafe`, `parseHTMLUnsafe` and assignment to `outerHTML`.
   - The e2e import ban covers `@playwright/test` and every subpath.
10. **Issue 10: `check-dist` validates the manifest.**
    - Required: `name`, `short_name`, `id`, `start_url`, `scope`, `display: standalone`, `theme_color` and
      `background_color`.
    - Icons: 192 and 512 with purpose `any`, plus a 512 `maskable`. Each icon file must exist in `dist/`.
    - Narrow the `client_secret` detector to an assignment of a quoted literal of 16 or more characters, and keep
      `GOCSPX-`.
    - `.vite/manifest.json` stays because `check-bundle` needs it. Assert that it is not in the precache.
    - Unit tests.
11. **Issue 11: test configuration.**
    - (a) Keep `pool: 'forks'`, `maxWorkers: 1` and `isolate: false` for the node project.
      - Add `restoreMocks`, `unstubGlobals` and `unstubEnvs`. Check the option names in the installed Vitest 5.1.2.
      - Add a testing rule to the README: no cross-file state, and storage tests use a fresh `IDBFactory` or unique
        database names per test.
    - (b) Coverage: a task must no longer be able to forget its threshold line.
      - If Vitest passes when a threshold glob matches no files, add every ADR-0007 §4 line now. Verify this, and
        say what you found in the note.
      - If it does not pass, add a `ci` check that fails when a `src/<folder>` with source files has no threshold
        line.
    - (c) `allowCspViolation` takes the expected directive or message and allows only matching violations.
    - (d) `ci --from` keeps exit 0 but prints `PARTIAL - NOT A MERGE PASS`. The README says only a full run counts.
12. **Issue 12.** Keep both `E2E_PORT` and `PORT`, since ADR-0007 §6 allows both. Hash the repo root, resolved from
    the script location, not `process.cwd()`.

## Not required now
- A WebKit keyboard test and a skip budget: Q2 owns them.
- The specimen alpha diffs: the coordinator handles them with the D2f merge, because D2f edits
  `docs/design/specimen/`.
- The coordinator updates `docs/task-specs/B0.md` §2 to match A4 F6.

## Proof required
Add a `## Review fixes` section to `docs/notes/B0.md` with all of the following:
- A table: issue → fix → files → test or probe → result.
- The reviewer's probes re-run, each one now failing:
  - dynamic `import()`;
  - `setHTMLUnsafe`;
  - `.only` in Vitest and in Playwright;
  - a `GPLv3` exception;
  - a bad `approvedDate`;
  - a garbage manifest;
  - an unrecognised editor entry while editor sources exist.
  Create the probes as `__probe__*` files and delete them afterwards.
- The repeat runs from fix 1.
- A full, clean `npm run ci` with all 9 stages at the final commit, with the tail pasted.

Commit on `Kav1n/b0-scaffold` with clear messages. Then send `worker_done` with the final commit hash.
