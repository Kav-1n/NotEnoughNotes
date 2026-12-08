# P1-fix2 — coordinator rulings on the P1 review (2026-12-08)

Review: `docs/notes/P1-review.md` (`e3a6304` on `Kav-1n/p1-headroom`), by gemini-4-carbon, of `e7f6419` (code
`a621066`). Verdict: FIX NEEDED (0 blocker, 1 major, 4 minor, 2 nits). Bundle numbers verified: library entry
190.4 → 184.5 KB gz, editor chunk 54.4 → 61.2 KB gz. The coordinator accepts every finding.

The fixer is claude-sonnet-5-5, the P1 builder, in its worktree on `Kav-1n/p1-headroom` (port 5893); gemini-4-carbon
re-checks. First merge integration `dc6a857` or later (`git merge-tree` shows it clean) and run
`npx vitest run src/ui/strings --maxWorkers=2` on the merge. No full CI in this round: P1 merges through a merge train
whose CI runs on the merged tree.

**Paths:** `scripts/catalogue-guards.test.ts`, `src/ui/strings/**`, the TSDoc lines in `src/ui/icons/editorIcons.ts`
and `src/ui/icons/Icon.tsx`, `scripts/bundle-report.ts` (and its test), `docs/notes/P1.md`. **Named exception:**
`src/app/status/toasts.ts` and `src/app/status/status.test.tsx`, for ruling 5 only.

## Rulings

1. **Major 1: registration is never inherited from the parent.** A lazy chunk counts as registered only when its own
   static closure contains `REGISTER_FILE`. Walk `import()` edges from the initial closure and explore the children
   of unregistered chunks only. The children of a registering chunk load after it has registered, and any other path
   to them is walked from that path's own chunk. Flag every unregistered chunk that uses an editor key or icon.
   Visits may be memoized, because the result no longer depends on the path. Tests: the P9 diamond (the editor and a
   non-registering route both `import()` one shared chunk that uses an editor key) fails the guard; a chunk reached
   only through the editor passes; the guard still fails with a temporary edit in a real file, then `git restore`.
2. **Minor 2: no false alarms on ordinary strings, and no silent misses.** Keep scanning every string literal. A
   `// catalogue-guard: not-an-icon` comment on the same line or the line above exempts icon names on that line
   only. It never exempts string keys (dotted names). The error message names both remedies: move the icon to
   `CORE_ICON_MAP` if a library route renders it, or add the comment if the string is not an icon name. Tests: P6b
   (`'copy'` in `src/app/services/index.ts`) fails without the comment and passes with it; a commented line that also
   holds an editor string key still fails.
3. **Minor 3: type-only clauses are not runtime edges.** `import { type A, type B } from …` and
   `export { type A } from …` are no edge when every specifier in the braces is `type` and there is no default or
   namespace binding. A mixed clause (`{ type A, B }`) stays an edge. `dynamicImportSpecifiers` accepts a trailing
   comma (`import('x',)`). Tests: the P10 cases, a mixed clause, and the trailing comma.
4. **Minor 4: `tPlural` keys are checked.** `checkCatalogueKeys` reads the `zero`, `one` and `other` keys of the forms
   object passed to `tPlural(`. No named `PluralKeySet` constant exists in `src/` today; the note says so and names
   the limit. Test: a `tPlural` call with an unknown key fails (P5).
5. **Minor 5: toasts use the same lookup as `t()`.** `t.ts` exports one formatter that `t()` and `tPlural()` share:
   lookup with the dev warning, the raw-key fallback, and interpolation. `toasts.ts` calls it for the message and the
   action label, and its own `interpolate` goes. The live catalogue is no longer exported as `en` from
   `@/ui/strings`. Its only importer was `toasts.ts`, and nothing may index the sparse catalogue directly. The
   formatter's TSDoc says that callers must type-check keys and params themselves, as `showToast`'s overloads do.
   Tests: `showToast` with an unregistered key and params gives the raw key and does not throw (P11); a registered
   key still interpolates; the action label resolves.
6. **Nit 6.** The note names `EditorScreen.tsx:67` (`` t(`editor.${reason}`) ``) and says why it is safe: the screen's
   static closure registers the editor catalogue. It lists template keys as a limit of the guards.
7. **Nit 7.** Both TSDoc comments point at `registerEditor.ts`. `bundle-report.ts` strips `/\.m?js$/` from the
   Lucide names, with a test.

## Hand-off

Run `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/check-changed.sh`, then
`npx vitest run scripts/catalogue-guards.test.ts scripts/bundle-report.test.ts src/ui/strings src/app/status
--maxWorkers=2` and `npm run typecheck`. Then `npm run build` and `npm run check:bundle`, and give the entry and
editor numbers. Commit (`fix(bundle): …`, `test(bundle): …`, `docs(notes): …`) and never push. Add a section
"Fix round 2" to `docs/notes/P1.md`: each ruling with what was done, its evidence and the probe results. Finish with
worker_done giving the head.
