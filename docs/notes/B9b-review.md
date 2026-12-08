VERDICT: FIX NEEDED

# B9b review: Smart Views (independent reviewer)

- **Reviewed head:** `55793fe` on `Kav-1n/b9b-smart-views` (merge-base `bef8885`). Reviewer: claude-sonnet-5-5 (author gemini-4-hydrogen). Date 2026-12-08.
- **Method:** read the diff (model, router, evaluator, sidebar section, sheet, library wiring, tests); wrote temporary probes (`src/app/library/smartViews/__probe__r.test.ts`, deleted); re-ran the two requested Playwright/CI checks. Real-iPad behaviour, VoiceOver and Pencil are **unverified**.

**Summary:** the model layer, router and evaluator are solid (per-field CRDT layout, D3 unknown keys kept, read-only guard, DST-correct day maths, R1/R2 done). One real data-loss defect: the Edit sheet writes every field from a stale snapshot, so it wipes a concurrent rename or tag change from another device. Also missing: the long-press menu trigger and several spec'd tests.

## CI taken (not run by me)

Builder's queued `npm run ci`: log `~/.local/state/NotEnoughNotes/ci-logs/b9b-smart-views-20261208-014524.log`, 1430.6 s, ran on `adc0a56`. `55793fe` differs from it only by `docs/notes/B9b.md` (docs-only), so the non-docs tree is identical: **valid for the reviewed head**. Stages 1-6 pass (851 unit tests). Stage 7: 271/274; failures are WebKit `e2e/editor-core.spec.ts:7` and `:30` (webkit-portrait, B1b-fix Stage B's open issue; not chased) and webkit-landscape `e2e/b2w-boot.spec.ts:451`.

My extra checks:
- `e2e/b2w-boot.spec.ts` alone, webkit-landscape, E2E_PORT=5893 E2E_WORKERS=2, nice 10: **7/7 passed, twice** (46.7 s, 25.7 s); `:451` passed (8.5 s, 6.6 s). It is a load flake, not a B9b regression (the spec does not touch Smart Views).
- `npm run ci -- --from 8`: `[8/9] check:deps` PASS 2.50 s, `[9/9] audit` PASS 2.06 s (4 moderate advisories in a dev-only `minimatch`; unchanged by B9b, no package added).
- Note: the 3 CI stage-7 failures are all unrelated to B9b; all 10 `b9b-smart-views` e2e runs passed in the builder's CI.

## Probe table

| Property | Probe | Expected | Actual | Result |
|---|---|---|---|---|
| Concurrent rename (A) + tags (A) vs sheet save from stale view (B) | two `Y.Doc`s, A `update({name:'Renamed', tags:['t1','t9']})`, sync, B `update` with the sheet's full value from its stale snapshot, sync | rename and tag `t9` survive | name back to `Old`, `t9` gone | **DEFECT** (issue 1) |
| D3 unknown key on entry survives `update` and `move` | set `future=42` on entry map, `update` name+tags, `move` | key kept | kept | OK |
| Read-only `lib` blocks create; reads write nothing | `isReadOnly:()=>true`; `create` throws; `list()`; state vector compared | throws; no update | threw; vector unchanged | OK |
| Read of empty doc creates no update | author's test, plus mine above | none | none | OK |
| Local-midnight edge, `America/Los_Angeles` spring-forward day, preset `today` | notebook created 1 min before / at / 1 min after 00:00 PST | 0 / 1 / 1 | 0 / 1 / 1 | OK |
| `CURRENT_SCHEMA.lib` unchanged | grep `src/model/library.ts:383` | 1 | unchanged | OK |
| No package added | `git diff` on `package.json` | empty | empty | OK |
| `en.ts` B9b keys carry `// src:` | grep | all | 45 `src:` comments for 37 key lines | OK |

## Issues

### Major

**1. Edit filter overwrites a concurrent rename or tag change from another device (D3 / whole-record overwrite).**
`src/app/library/smartViews/SmartViewSheet.tsx:132-135` calls `onSave({ name, ...filter })` with **every** field, and `src/app/library/index.tsx:1060-1063` passes it straight to `lib.smartViews.update(panel.view.id, val)`. `panel.view` is the snapshot taken when the sheet opened. `update` (`src/model/library.ts:1371-1396`) uses `setMapFieldIfChanged` against the *current* value, so any field the other device changed in the meantime differs from the stale value and is overwritten. `syncSmartViewTagsInTx` (`library.ts:572-594`) also deletes tags added remotely, because they are not in the sheet's set. Evidence: probe above (final name `Old`, tag `t9` lost). The student renames on the laptop while the iPad has the Edit sheet open and loses the rename. The builder's accessor test covers only patch-level merging, not this sheet-to-update path.
Fix: in `index.tsx` compute a patch against `panel.view` (only fields the user changed) before calling `update`, and for tags apply only added and removed ids, not the whole set. Add a test: stale-snapshot save keeps a concurrent rename.

### Minor

**2. Row menu has no long-press trigger.** Spec deliverable 3 (`B9b.md:170`): row menu via button, long-press and right-click. `SmartViewsSidebarSection.tsx:88-100` wires only `onContextMenu` (mouse) and the ellipsis button. The button keeps the action reachable (and WCAG-fine), but a touch long-press does nothing (iPad Safari does not fire `contextmenu` on long-press for links reliably, **unverified**). Fix: reuse the pointer long-press helper used elsewhere, or document the deviation.

**3. Missing tests the spec lists or the review needs.** None of these is covered: library Undo and Redo of created / edited / moved / deleted view (spec R6 and review spec); single midnight timer, cleared on unmount, and re-evaluation on `visibilitychange` (R5); router tests for Back from a view and Editor Back to a view (spec R1 asks for both; `router.test.ts` has the round trip and normalisation only); axe on `SmartViewSheet` at unit level (e2e axe in light and dark partly covers this). `grep` for `useFakeTimers|visibilitychange|undo` in the new tests returns nothing. Fix: add the tests.

**4. Delete navigates even if the write failed.** `index.tsx:1095-1100`: `mutate` swallows errors (toast), then `router.navigate({kind:'library'},{replace:true})` runs regardless. Harmless (the view still exists and you reach All notebooks), but misleading. Fix: have `mutate` return a boolean and navigate only on success. The same applies to `smartViewCreate` where `createdId` is checked (that one is fine).

### Nit

**5.** `library.ts:1364-1367` uses `instanceof Y.Map` where the neighbouring code uses `isYMap`; use one helper.

**6.** `docs/notes/B9b.md` lists the CI run as "unrelated WebKit flakes under load" and calls `:451` flake without evidence; my two solo runs now back that up. Record that in the note.

## Deliverables and rulings

- **Done:** model accessor (get/list/create/update/move/delete, nested tag sets, observation incl. nested changes), evaluator (tags any/all, starred tri-state, edited/created, today/last7d/last30d/custom, trashed and purged excluded, no `nb:` / `pg:` opens), route `#/view/<id>` (R1: parse, format, `screenKindForRoute` = library, `back()` to `#/`), R2 empty state with **All notebooks** and live replacement, delete uses `replace: true`, no `activeSmartViewId`, sidebar section with `aria-current`, live count, sheet validation (empty name, no predicate, inverted range), delete `alertdialog`, undo labels, read-only disabling, `// src:` comments, `CURRENT_SCHEMA.lib` untouched, e2e including `@layout` 320 pt.
- **Partly done:** row menu (no long-press, issue 2); tests (issue 3).
- **Missing:** nothing else found.

## Checked and fine

- Smart View delete only removes the entry; no write to notebooks, folders or tags anywhere in the new code (grep and test).
- `getMap('smartViews')` at construction produces no update; reads write nothing; `assertWritable` on all mutators (`D4`).
- Evaluator uses `Intl.DateTimeFormat` calendar days, so DST and zones are handled by calendar day, not by 24 h arithmetic; custom bounds are inclusive with `null` open; `last7d` is 7 calendar days including today.
- One timer for midnight, cleared on unmount (`index.tsx:264-284`); `nowMs` from `services.clock.now()`.
- Marked `// region B9b` blocks and edits confined to allowed files.

## Unverified

VoiceOver names, long-press and context-menu behaviour on a real iPad, Pencil Scribble in the name field, visual quality of the new sheet (screenshots not re-inspected).

## Author's note, proposals

Design gap about the missing sheet mockup (`01-library.md` §3, `ia.md` §8) is reasonable; V1 should fold the keys into `ia.md`. The note should list the CI result as "stage 7: 3 unrelated WebKit failures" and drop the claim that all stages passed (it does not make it).
