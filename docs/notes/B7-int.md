# B7-int: B7 integration for merge train 9

Task `task_6b503c28b18a` (dispatch `ctx_e8642f26dabf`). Worker: Antigravity, claude-opus-5-5, 2026-12-08 to
2026-12-09 UTC. Worktree `b7-int`, branch `Kav-1n/b7-int`. It starts at `80c807e` (the B7 builder's head:
code `a712bb1` plus `docs/notes/B7.md`). I never pushed and never touched `b7-pdf` or `Kav-1n/b7-pdf`.

## Outcome

All four integration steps are done; the fifth (leave the other open issues alone) was kept.

1. **Train 9 merged.** The only conflict was the expected one in `src/features/README.md`. The merged tree had one
   type error, a duplicate `registerSlotFill` import in compose, and one B7 unit test (the CSP scan in
   `csp.test.ts`) that failed once `dist/` held a train 9 build. Both are fixed. There was no TS2590: no B7 test
   narrows a union over the string catalogue.
2. **R8 wiring.** It is in compose region B7 and checked against B11w's merged API. B7.md open issue 1's
   (unverified) `account === null` test is now verified. Unit tests cover the new lines, and a trim keeps their cost
   in the library entry down.
3. **`[SYNC-3]` Export PDF backups.** This is a Playwright row in `e2e/b7-pdf.spec.ts`. It runs against B11w's fake
   Google and B11's FakeDrive and checks the row, the progress, Cancel and the Drive files.
4. **Tape export row** (B7 open issue 13, R1). It reveals one strip and leaves one covered, then checks the stored
   `/ca` of each in the saved PDF.
5. **Untouched:** the orphan doc (B7 open issue 2) and every other B7 open issue.

**Checks** (on the head's code, `af81a18`): typecheck, Vitest (80 files, 792 tests), build, `check:bundle` (entry
190.5 KB gz, editor 203.1 KB gz, precache 9.58 MB), `check:dist` and `build:e2e` pass. The full `npm run lint`
passed on `59e6bbd`, and the three files changed after it pass ESLint. On chromium-landscape, `e2e/b7-pdf.spec.ts`
has 20 passed and 1 skipped (a webkit-split row), and the two new rows pass on webkit-landscape too.
`e2e/b11w-sync-status.spec.ts` has 8 passed and 2 failed. Both failures are foreign: B13's first run meets B11w's
`newDevice()`. Train 9's `d38dd7e`, which landed after my merge, fixes exactly these two (open issue 3).

**P1:** B7's library entry is +1,032 B over `63cc156`, 8 B over B7's +1,024 B limit; the R8 lines cost about
+166 B of it after the trim (open issue 4).

## Commits

| Commit | What |
|---|---|
| `8f06e43` | `merge: train 9 into B7`: `Kav1n/train-9-stage` at `63cc156`, `--no-ff` |
| `3cbb673` | `fix(pdf)`: region B7 uses the merged `registerSlotFill` import |
| `54f1c0c` | `feat(pdf)`: the R8 wiring (`compose.ts`) and its unit tests (`compose.b7.test.ts`, `bootGraph.test.ts`) |
| `59e6bbd` | `test(pdf)`: the `[SYNC-3]` row and the Study Tape export row (`e2e/b7-pdf.spec.ts`, `e2e/support/pdf.ts`) |
| `16f29b5` | `fix(pdf)`: B7's CSP unit scan finds the export worker by its `new Worker(new URL(…))` reference (`csp.test.ts`) |
| `af81a18` | `perf(pdf)`: the R8 compose lines trimmed for the library entry (`compose.ts`, `bootGraph.test.ts`) |
| (this) | `docs(notes)`: this note |

Files I changed after the merge: `src/app/compose.ts` (region B7 only), new `src/app/compose.b7.test.ts`,
`src/features/pdf/bootGraph.test.ts`, `src/features/pdf/csp.test.ts`, `e2e/b7-pdf.spec.ts`, `e2e/support/pdf.ts`
and this note.

## Step 1: the merge

- I ran `git merge --no-ff Kav1n/train-9-stage` (`63cc156`). That brings in train 8 (B11 and B11w), B3x, B13,
  B11v, the U2 focus fix, C6a and the two small train fixes.
- **Conflict:** only `src/features/README.md`. I kept both sides: B7's `features/pdf/` and `features/export/`
  rows, and train 9's `features/audio/` row as B8 rewrote it.
- **Auto-merged:** the shared files B7 also edits (`src/app/compose.ts`, the editor installs, the toolbar items and
  the editor shell) merged without conflicts.
- **Typecheck right after the merge:** one error, TS2300 `Duplicate identifier 'registerSlotFill'` in `compose.ts`.
  In train 8, B8 had added `registerSlotFill` to the shared `./slots` import line, and region B7 still had its own
  `// B7` import. I dropped B7's line (`3cbb673`) and region B7 now uses the shared import. After that, all four
  TypeScript projects passed.
- **TS2590** (the `8264ff1` kind of failure): none. No B7 test narrows a union over every string key.
- **A B7 unit test broken by the merge (`16f29b5`).** This one showed only once `dist/` held a train 9 build.
  - `src/features/pdf/csp.test.ts` ("the built pdf.js, export worker and font chunks never evaluate strings") picked
    the export worker as the one `dist/assets/export-*.js`. On train 9 there are two.
  - The second is `src/features/export/index.ts`, the lazy `.nen` backup loaders. It is a shared chunk now that
    B11v's version history imports it, and Rolldown names an `index` module's chunk after its folder.
  - The test now takes the `export-*` chunk that a built `new Worker(new URL(…))` names, still exactly one.
    It passes on the merged build, and the scan still covers the worker.
  - CI runs Vitest (stage 5) before the build (stage 6). So the old test failed wherever `dist/` was left from an
    earlier train 9 build, and passed on a clean checkout. My first full Vitest run passed because `dist/` was
    still B7's own build then.

## Step 2: the R8 wiring, as written (compose region B7)

```ts
import {
  exportLibraryNotebooks,
  exportPdfBackups,
  installExportBoot,
} from '@/features/export/boot'; // B7
// … region B7:
const requestBlob = createLateRequestBlob(() => services.sync); // B8's line-1 import of lateRequestBlob
installPdfBoot({ …, requestBlob, … }),
installExportBoot({
  …,
  requestBlob,
  // Signed in (`status().account` is set while auth is verified or in Reconnect), the backups go to Drive's
  // `Exports/`; signed out or without a sync engine, they save locally. Read once per notebook.
  writeExport: () => {
    const sync = services.sync;
    return sync?.engine.status().account ? sync.writeExport.bind(sync) : null;
  },
  …,
}),
// …
{
  let exporterDisposed = false;
  let offExporter: (() => void) | null = null;
  void import('./sync/extensions')
    .then((extensions) => {
      if (!exporterDisposed) offExporter = extensions.registerPdfBackupExporter(exportPdfBackups);
    })
    .catch(() => undefined);
  cleanups.push(() => {
    exporterDisposed = true;
    offExporter?.();
  });
}
```

### Checked against B11w's merged API

- **`registerPdfBackupExporter`** is `pdfBackupExporter.register` (`src/app/sync/extensions.ts`). It takes a
  `PdfBackupExporter = () => void | Promise<void>` and returns an unregister that clears only its own value. The
  Settings row calls the exporter through `controls.run('exportPdfBackups', exporter)`. That is `attempt()` in
  `src/app/sync/ui/controls.ts`, which calls `task()` with no arguments. So passing `exportPdfBackups` (no
  parameters, `Promise<void>`) directly is the same as the note's `() => exportPdfBackups()`.
- **`createLateRequestBlob(getSync)`** (`src/app/sync/lateRequestBlob.ts:17`) rejects with
  `BlobUnavailableError('signedOut')` while `getSync()` is absent. Otherwise it returns
  `engine.requestBlob(sha256, priority)`.
- **`SyncHandle.writeExport(notebookId, title, pdf: Blob): Promise<void>`** is at `src/sync/engine/types.ts:111`,
  implemented in `src/sync/engine/factory.ts:1838`:
  - It writes `Exports/<exportName(title)>`, which is `<title>.pdf`, with type `application/pdf` and
    `appProperties {k: 'export', nb}`, and updates an existing export in place.
  - It throws `Sync is off` unless `gateOpen()`.
- **`account === null`: verified.** `services.sync` exists whenever the engine is composed, signed in or out, so
  testing `services.sync === undefined` alone would send signed-out backups to a writer that throws.
  `SyncStatus.account` (`types.ts:54`) comes from `computeStatus()` (`factory.ts:528`). It is non-null only while
  `signedIn()`: the auth status is `verified` or `reconnect` with an account, and the binding is not a mismatch.
  See open issue 1 for Reconnect.
- **Boundary (R8).** B7 code outside compose still imports nothing from `src/sync/**`, and `nen/import-boundaries`
  passes. `BlobUnavailableError` is still read structurally (by `name`).

### Decisions

1. **One `requestBlob` for both boots.** The note sketched one `createLateRequestBlob` call per boot. The closure
   reads `services.sync` late, so one shared instance behaves the same.
2. **The exporter registers through `import('./sync/extensions')`, not through a static import as the note
   sketched.**
   - `extensions.ts` (its registries plus the `useSyncExtension` hook) is not in the library entry today. Its only
     other app importer is `src/app/onboarding/install.ts`, which B13 loads by `import()`.
   - A static import would move the module into the entry. The dynamic import leaves only the call there; the sync
     chunks already hold the module.
   - It follows B13's `void import('./onboarding/install')` pattern.
   - The `exporterDisposed` flag covers a dispose before the import resolves. B14's preloadError handler makes a
     failed chunk resolve `undefined`, and the `.catch` covers the callback that then throws.
   - The cost: the row appears one microtask-plus-chunk-load after boot rather than at boot. The `[SYNC-3]` row
     checks that it is there by the time Settings → Sync renders.
3. **Captured through `vi.mock` in the compose test.** `src/app/compose.b7.test.ts` captures the boots' deps by
   wrapping `@/features/{pdf,export}/boot` in `vi.mock(import(…))`. App code, tests included, may deep-import only a
   feature's `boot` (`nen/import-boundaries`).
4. **Trimmed for the library entry (`af81a18`).** The wiring as first written (`54f1c0c`) cost +186 B gzip in the
   entry. Two changes keep the behaviour and the tests and save about 20 B (measured in archive builds, see Bundle):
   - `writeExport` returns `sync.writeExport.bind(sync)` instead of a three-argument arrow, and tests the account
     by truthiness: `account` is `{ email } | null`, and `sync?.` covers the missing engine.
   - The `import()` is not destructured. Vite rewrites `import(x).then(({ a }) => …)` into a tree-shaking wrapper
     that repeats the name, and that wrapper sat in the entry. `bootGraph.test.ts` pins the undestructured form.

### Unit tests

- **`src/features/pdf/bootGraph.test.ts`:**
  - Updated: the expected `// B7` imports (now including `exportPdfBackups`) and the region's dynamic imports
    (`@/app/editor/installs`, `./sync/extensions`).
  - Two new tests pin the `requestBlob`/`writeExport` lines and the lazy exporter registration, including the
    undestructured `import()`.
- **New `src/app/compose.b7.test.ts`** (jsdom, `fake-indexeddb/auto`):
  - The exporter is registered after compose and gone after dispose.
  - The shared `requestBlob` rejects with `{ name: 'BlobUnavailableError', reason: 'signedOut' }` without sync, and
    delegates to `engine.requestBlob(sha, 'soon')` with it.
  - `writeExport` is `null` without sync and `null` while `status().account` is `null`. While signed in, it is a
    writer that delegates to `sync.writeExport(notebookId, title, pdf)`.

## Step 3: `[SYNC-3]` Export PDF backups (`e2e/b7-pdf.spec.ts`, chromium-landscape and webkit-landscape)

The row moved here from B11w by B11w.md ruling 5.

- **Setup.**
  - `test.use({ serviceWorkers: 'block' })`, as B11w's specs do (`context.route` does not see a service worker's
    fetches).
  - `createSyncWorld` plus `world.connect(context)`: B11w's fake Google and B11's FakeDrive (`e2e/sync/routes.ts`),
    with the helpers from `e2e/sync/app.ts`.
  - The existing `holdExportWorker` helper holds the export worker's messages until release.
  - The new `recordBackupPills` helper records every `tone|message` the backups pill shows. It is a
    MutationObserver in an init script. Outcome pills hide after 3.5 s (`DEFAULT_TOAST_MS`), so a poll alone could
    miss one.
- **Signed out:** Settings → Sync shows the off card (`section[data-sync-settings="off"]`) and no
  `[data-sync-action="exportPdfBackups"]` row.
- **Sign in and seed:** Library, Turn on sync, Connect Google Drive, through the fake Google. Then it seeds
  `Biology lecture` (2 pages) and `Trip plans` (1 page) and syncs until `synced`.
- **Signed in:** the row reads "Export PDF backups", because compose registered the exporter at boot.
- **Run 1 (Cancel):**
  - Tap the row. The pill reads `Exporting PDF backups · 0 of 2 notebooks`, with Cancel, and the first notebook's
    export waits in the held worker.
  - Cancel. The outcome pill is `warning` "0 of 2 PDF backups exported", and Drive holds no export.
- **Run 2:**
  - Release the worker and tap again.
  - The recorded pills, in order, are 0 of 2, then 1 of 2, then `success` "PDF backups exported". The order check is
    a subsequence: React may batch "2 of 2" into the outcome, since `reportBackup` and `finishBackupRun` run in the
    same tick.
- **Drive:**
  - Exactly `Biology lecture.pdf` and `Trip plans.pdf`, `application/pdf`, with `appProperties.nb` set to each
    notebook's id.
  - Both sit in a folder named `Exports` whose parent is the account's NotEnoughNotes root folder.
  - Both parse, with 2 and 1 pages. `world.escaped` is empty.
- **Not covered here:** the signed-out local-file path. The row exists only while signed in, so that path stays
  unit-tested in `src/features/export/backupExporter.test.ts`.

## Step 4: the tape export row (`[PDF-2] export`, chromium-landscape and webkit-landscape)

B7 open issue 13: B3x merged first, so B7 adds it (R1).

- **Draw:** it opens a notebook and picks Study Tape. It draws two strips (viewport y 240 and 340, x 160 to 380,
  synthetic pen, as B3x's spec does). After each, it waits for the stroke count and for the ink tile's alpha to go
  above 200 (covered).
- **Reveal:** B3x's gesture. Pick the Pen, wait out the palm shield's 300 ms pen lockout, then a one-finger tap on
  the first strip. That strip's tile alpha drops below 200 and the other stays above 200.
- **Export:** export sheet, with "Include paper lines & grid" switched off so the strips' fills set the page's only
  graphics states. Then Prepare and Save.
- **Check:** the new support helper `pageFillAlphas(bytes, index)` (`e2e/support/pdf.ts`) reads each `/<name> gs` in
  the page content and that state's `/ca` in `/ExtGState`. The result is `[0.302, 1]`:
  - the revealed strip at its stored alpha (0x4D / 255);
  - the covered strip opaque.

  This is the check `src/features/export/pdf/build.test.ts` makes on the writer.

## Checks and results

All ran in the foreground, one at a time, under `nice -n 10` and `timeout`, on the head's code (`af81a18`; this note
changes no code). The one exception is the full `npm run lint`, which ran on `59e6bbd`. The three files changed after
it (`compose.ts`, `bootGraph.test.ts`, `csp.test.ts`) pass ESLint on their own (first row), and none of their
exports changed, so no other file's typed lint result can differ. Playwright used `E2E_PORT=5942` and
`--workers=2`, one spec per command, against the head's `build:e2e` output.

| Check | Result |
|---|---|
| Prettier `--check` on every changed file, ESLint `--max-warnings 0` on the files changed after the full lint (`compose.ts`, `compose.b7.test.ts`, `bootGraph.test.ts`, `csp.test.ts`) | Clean |
| `npm run typecheck` | Pass, all four projects |
| `npm run lint` (`59e6bbd`) | Pass, `--max-warnings 0` (5 min 17 s) |
| Vitest `--maxWorkers=2` on `src/features/pdf`, `src/features/export`, `src/app/sync` and `src/app/compose.b7.test.ts` | 80 files, 792 tests passed (199 s). `bootGraph.test.ts` is in `src/features/pdf`. `dist/` held the head's build, so the CSP test scanned it. |
| `npm run build` | Pass |
| `npm run check:bundle` | Pass (see Bundle) |
| `npm run check:dist` | Pass: 359 files, CSP verified in `index.html` |
| `npm run build:e2e` | Pass |
| `e2e/b7-pdf.spec.ts`, chromium-landscape | 20 passed, 1 skipped (1.8 min). The skipped row is the `@layout` row, which runs only on webkit-split. The first-paint row logged 1599, 569 and 902 ms. The export-size row measured 7538 B (budget 7954 B). |
| `e2e/b11w-sync-status.spec.ts`, chromium-landscape | 8 passed, 2 failed (6.5 min): `:350` and `:557`, the same two as on `59e6bbd`'s build (8 passed, 2 failed, 6.7 min). Both failures are foreign: see open issue 3. |
| The two new rows (`-g "Study Tape\|SYNC-3"`), webkit-landscape | 2 passed (1.1 min with the server start) |

Earlier runs agree. On `59e6bbd`'s build, the full B7 spec had 20 passed and 1 skipped on chromium-landscape (3.3 min
on a busier server; first paint 4327, 1068 and 1836 ms; export 7541 B), and the two new rows passed on
webkit-landscape (1.1 min). Alone on chromium-landscape, the tape row passed in 10.9 s and `[SYNC-3]` in 15.1 s.

## Bundle

`npm run check:bundle` on the head's code (`af81a18`):

| Measure | Size | Budget |
|---|---|---|
| Initial JS (library entry, gzip) | 190.5 KB | ≤ 200 KB, pass |
| Editor route chunk (gzip) | 203.1 KB | ≤ 250 KB, pass |
| Precache | 9.58 MB, 355 files | ≤ 12 MB, pass |

On `59e6bbd`, before the trim, the editor chunk read 203.2 KB and the other two rows were the same.

### Library entry over train 9 (P1; B7 acceptance: at most +1,024 B)

`node scripts/bundle-report.ts` builds a commit from `git archive` in a temp folder, never in `dist/`. These are its
gzip bytes for "Initial JS (library entry, gzip)":

| Build (from `git archive`) | Entry, B | Over `63cc156` |
|---|---|---|
| `63cc156`, train 9 as I merged it | 194,019 and 194,037 (two runs) | |
| `3cbb673`, B7 merged, before the R8 wiring | 194,903 | +866 to +884 |
| `59e6bbd`, the R8 wiring as first written | 195,089 | +1,052 to +1,070 |
| `af81a18`, the trimmed wiring (head) | 195,069 | **+1,032** (same run) to +1,050 |

- **Result: just over the limit.** B7 adds +1,032 B over `63cc156` in the final run (`--head HEAD --base 63cc156`),
  8 B over +1,024 B. At `check:bundle`'s 0.1 KB resolution it is 189.5 → 190.5 KB, +1.0 KB. See open issue 4.
- **The R8 wiring cost +186 B as first written** (`59e6bbd` over `3cbb673`). The trim (`af81a18`) took off about
  20 B.
- **Why `63cc156`.** B7's acceptance names `git merge-base HEAD Kav1n/feat-notenoughnotes-ipad-app`, which is
  `c2d9813`. That commit has neither train 8 nor train 9, so a delta over it would count every staged feature.
  `63cc156` is the tree B7 merged, so the delta over it is B7's alone.
- **Noise.** Archive builds of one commit differ by up to 18 B between runs (`63cc156`: 194,019 and 194,037 B). Each
  run builds in a new temp folder. Working-tree builds, always in the same folder, repeat exactly: `59e6bbd` gave
  195,099 B twice. The likely cause is the build path changing the chunk file names the entry carries (unverified).
- **Editor chunk:** 188,036 → 208,027 B gzip (+19,991 B, about +19.5 KB). The B7 builder reported +19.8 KB on its
  own base. The R8 wiring changed the editor chunk by +21 B, then the trim by about −20 B.
- **B7's share of the entry, by module** (estimated gzip, from the report): `src/features/pdf` 0.35 KB (`boot.ts`
  0.30), `src/app` 0.30 KB (`compose.ts`, region B7), `src/features/export` 0.27 KB (`boot.ts` 0.21), bundler glue
  0.20 KB. B7 adds no packages and no Lucide icons to the entry (61 → 61).

## Open issues

1. **Reconnect sends the backups to a writer that throws (review or fix round to rate).**
   - In Reconnect, `status().account` is set (`signedIn()` accepts `reconnect`), so compose's `writeExport` returns
     the Drive writer.
   - B11w's `writeExport` then throws `Sync is off` (`gateOpen()` needs `verified`). Each notebook fails with a
     `console.warn`, and the pill ends "0 of N PDF backups exported". Nothing is saved locally either.
   - The same happens while a binding check or the stash recovery keeps the gate closed.
   - Options, none implemented because each changes behaviour:
     - (a) Compose also returns `null` while `status().state === 'reconnect'`, so the backups save locally.
     - (b) B11w hides or disables the row unless the gate is open.
     - (c) The pill names the cause: "Reconnect to export PDF backups".
   - B7.md item 11 says "through B11w's late `writeExport` while signed in, else to a local file". It does not say
     whether Reconnect counts as signed in, so I followed the note's sketch.
2. **B8's step-6 line keeps its own `createLateRequestBlob(() => services.sync)`** (`compose.ts`, B8's audio
   `requestBlob`). It could reuse region B7's `requestBlob`. I left it because it is B8's line.
3. **Two foreign failures in `e2e/b11w-sync-status.spec.ts` on the merged tree (not B7's code).**
   - The failing tests are `:350` ("a corrupt file is quarantined…", timeout 360 s) and `:557` ("a notebook moved to
     Trash on another iPad…", timeout 120 s). Both wait forever for `Turn on sync` in `signIn(device.page)`.
   - The cause: `newDevice()` (`e2e/sync/app.ts`) opened a fresh context without B13's `__nenSkipFirstRun` init
     script. Only the fixture's page had it. So the second iPad seeded and auto-opened the Welcome notebook, and it
     never reached the Library. The error context shows the "Welcome to NotEnoughNotes" editor.
   - Train 9's `d38dd7e` (00:08 UTC, after my merge of `63cc156`) adds that init script to `newDevice()`. Its message
     names these two tests (b11w-sync-status 10/10 there). It touches no B7 file, and B7's spec opens no second tab
     or device, so its context-level skip in `e2e/support/test.ts` changes nothing for B7's rows.
   - I did not merge it: the task named `63cc156`, and this is not B7's code. B7's fix round or the train merge brings
     it in.
   - Artifacts: `test-results/b11w-sync-status-*`.
4. **B7's library entry delta is just over its limit: +1,032 B over `63cc156` against +1,024 B (see Bundle).**
   - Before the R8 wiring, B7 was at +866 to +884 B. The R8 lines cost +186 B, and my trim took off about 20 B.
     Nothing else in compose region B7 can be cut without changing behaviour or the lines R8 asks for.
   - R8 made these lines B7's because B11w merged first. Had B11w merged second, B11w would have added the same
     lines and counted the bytes against its own budget.
   - Options for the coordinator and the fix round:
     - (a) Name a number for B7 that covers the R8 lines (the P1 rule allows "unless its spec or a ruling names
       another number").
     - (b) Trim B7's two boots (`src/features/pdf/boot.ts`, about 0.30 KB, and `src/features/export/boot.ts`, about
       0.21 KB, in the entry).
   - I left both alone: (a) is a ruling, and (b) edits code the review is rating now.
5. **Untouched as the task asks:** the orphan doc after a failed import (B7 open issue 2) and B7 open issues 3 to 12
   and 14 to 18. Open issues 1 and 13 are done here; the fix round may close them in `docs/notes/B7.md`.
