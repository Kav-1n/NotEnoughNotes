# B2 Ruling 2 flaky test fix

On the unchanged re-check at `69d85b1`, five of ten isolated Vitest runs of
`recovers from P2` timed out after 20 seconds. The test advanced the fake clock
in fixed steps through persistent failures. Depending on jitter and IndexedDB
event timing, its final Retry call could land during a failing transaction. The
call found no retry timer to cancel, the failure scheduled a fresh timer, and the
test waited for both flush promises with the fake clock stopped. A separate
regression test reproduced the in-flight race against the old implementation
with a single injected `ConstraintError` and no clock advancement.

This was a data-safety bug. Retry could leave edits pending in memory until the
next backoff expired, prolonging the time during which closing the tab could
lose those edits. The failed transaction requeued its batch. The reproduction did
not show lost edits.

- `src/storage/docStore.ts` now honors a flush received during an attempt by
  retrying immediately if that attempt fails. Each attempt consumes the request
  once, so existing waiters leave subsequent backoff in effect. The store
  accepts an optional jitter source and defaults to `Math.random`.
- `src/storage/docStore.test.ts` uses fixed jitter and waits for the persistent
  failure probe to enter a known backoff before testing Retry. The in-flight
  regression exercises the other timing. The original probe still checks the
  watchdog, export, one report per streak, and durable replay of all strokes.

## Verification

Linux used Node 26.14.0 from the local nvm installation because this checkout
contains `scripts/env.ps1` only. `npm ci` succeeded with the required Node version.

- `npx vitest run src/storage/docStore.test.ts -t 'recovers from P2'` passed 30
  consecutive isolated runs on the final code.
- `npx vitest run --project node --project jsdom src/model src/storage src/lib`
  passed all 97 tests across 10 files. These directories contain Node tests only
  under the Vitest project globs. Two earlier runs timed out in separate blob GC
  and crash-point tests. The crash-point timeout also reproduced against
  unchanged `69d85b1`. The causes of those timeouts remain open.
- `npm run lint`, `npm run format:check` and `npm run typecheck` passed.
  Full CI was outside the requested verification.
