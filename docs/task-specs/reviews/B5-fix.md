# B5-fix — coordinator rulings on the B5 review (2026-12-08)

Review: `docs/notes/B5-review.md` (`668a761` on `Kav-1n/b5-text`), by gemini-4-neon, of the code at `d8b64ea`.
Verdict FIX NEEDED: 0 blocker, 3 major (issues 1 to 3), 6 minor (4 to 9) and 1 nit group (10). The coordinator accepts
every finding, rules on issue 2 (the reviewer's fix, with an ARCHITECTURE amendment), tightens issue 3 to WCAG 2.5.2,
and agrees with the reviewer's two coordinator answers (the unfocused checkbox tap belongs to B12 and B3s; the bundle
finding is a B5 defect).

The fixer is claude-sonnet-5-5, the B5 builder, in its worktree on `Kav-1n/b5-text` (port 5885); gemini-4-neon
re-checks. First run `git merge Kav1n/feat-notenoughnotes-ipad-app` (integration now holds B9b and later docs; keep
both sides of every region block). Paths: B5's allowed paths (`docs/task-specs/B5.md`) plus the named exceptions
below.

## Rulings

1. **Issue 1 major, remote delete during an open typing burst.** A remote delete of the box being typed in must be
   voided by the open burst (B5.md item 9, B2 Amendment 7); a local delete must never be undone by a stamp.
   - In the `page.observe` handler, the remote-removal path with an open burst ends the burst with an explicit void:
     write back the size, then `page.markEdited(itemId, 'system')` even though `page.isDeleted(itemId)` is true. Use
     a dedicated burst path (for example `burst.end({ voidDelete: true })` or a `stamp` argument); do not drop the
     `isDeleted` guard from the ordinary stamp, which protects local deletes.
   - Afterwards check `page.isDeleted(itemId)`. False: keep editing (the box and the typing survive). Still true:
     stop with `'remote-delete'` and announce it; never keep a live editor on a deleted box.
   - Tests on a real `PageAccessor`: (A) remote delete, no open burst: editing stops, 0 writes, still deleted;
     (B) remote delete during an open burst: not deleted, still editing, the typed text is in the doc; (C) local
     delete (undo of the creation, and a delete through the page accessor with a local origin) during an open burst:
     stays deleted, no stamp.
2. **Issue 2 major, +14.6 KB in the library entry.** Accepted as the reviewer proposes. Move `installText(...)` from
   `src/app/compose.ts` into `installEditor` in `src/app/editor/installs.ts` (region B5), so the kind, the tool and
   the extension register when the lazy editor chunk loads, before the engine mounts. Named exceptions:
   `src/app/compose.ts` (remove B5's import and call only) and `src/app/editor/installs.ts` (region B5).
   - Item kinds, tools and editor extensions are editor registrations; ARCHITECTURE §6 step 4 is amended to say so in
     the commit that carries these rulings. Nothing on the library screen uses the `items` registry today (only
     `src/engine/core/pageView.ts`). A later library-side consumer (for example B7's export from the library) loads
     the editor installs first; that is B7's seam, not yours.
   - Measure with `npm run build && npm run check:bundle` at your merge base and at your head after the change.
     Target: the library initial JS at most **+1.0 KB** over the merge base (your `en.ts` keys are the only expected
     cost) and no B5 module, `@/ink/color` or TipTap code in an initial chunk. Put both numbers, and the editor
     chunk's, in your note. Add a unit test that fails if `src/app/compose.ts` imports `@/features/text` again (a
     source scan like `pure.test.ts`'s is enough).
3. **Issue 3 major, touch arm-then-tap.** Accepted and tightened to WCAG 2.5.2 (Pointer Cancellation) as well as
   2.5.7:
   - A handle armed by any pointer can be placed by a primary single-finger tap, as by pen or mouse. Check
     `consumeTap` before the touch early return in `controller.ts`.
   - Placement completes on the **up-event** for every pointer type: remember the primary down while a handle is
     armed, place on its `pointerup` if no other pointer went down in between, it moved less than 10 pt and lasted
     under 500 ms. A second pointer cancels the placement and leaves the handle armed, so a pinch or pan to find the
     target still works. `pointercancel` cancels too.
   - Expose the armed state as `handleArmed: HandleKind | null` in `TextSnapshot`, so B12's tap routing can leave
     that tap to B5 when it merges (the coordinator tells B12). Call `preventDefault()` on the up-event you consume;
     do not stop propagation.
   - Tests: touch arm then touch tap moves the box and disarms; a second finger during the tap cancels and keeps it
     armed; pen and mouse place on up, not down.
4. **Issue 4 minor, unmount does not stop editing.** Accepted: when the mounted box being edited unmounts, stop with
   `'page'` (stamp and write-back as usual). Test with a virtualised unmount.
5. **Issue 5 minor, `'invalid'` still stamps, and a synchronous `onInvalidContent` during creation.** Accepted:
   `burst.destroy` takes a skip-stamp flag (or add `cancel()`), and after `createLiveEditor` returns, if the session
   changed, destroy the new editor and return `false`. Test both.
6. **Issue 6 minor, `autoWidth` on a locked box.** Accepted: `if (text && !locked) autoWidth = false;`, with a test.
7. **Issue 7 minor, FormatBar.** Accepted, all three parts: bar controls go through the action registry with
   `source: 'toolbar'` (use the registry's real `invoke` signature; `controller.run` also refuses when read-only);
   the bar root gets `data-palm-guarded="true"`; the colour in the snapshot follows the active `textStyle` mark,
   falling back to the box colour, so the swatch's `aria-pressed` is right. Test the swatch state.
8. **Issue 8 minor, `document.fonts.load` with `var(...)`.** Accepted: pass the concrete `@font-face` family names
   (a map next to `FACE_VAR`, checked against the font CSS by a test), not custom properties.
9. **Issue 9 minor, test gaps.** Accepted: assert the toggle and exactly one undo step at `integration.test.ts:405`;
   add the remote-delete (ruling 1), touch (ruling 3), unmount (ruling 4), invalid-nesting and 100 ms versus 600 ms
   merge tests; extend the source scan to static `./editor/*` imports from outside `editor/`.
10. **Nit group 10.** Accepted, all five: `caret-color: var(--accent-solid)` while editing; the live textbox's
    `aria-label` is its first line of text, falling back to `editor.toolText`; each Font Family option renders in its
    own face; `destroy()` removes any remaining `locked` fragment listeners; remove the stale line 39 of
    `docs/notes/B5.md`.

## Coordinator decisions

- **Unfocused checkbox taps:** not a B5 finding. B12 (the 1-finger tap recogniser) and B3s (`selection.selectAt`
  calling `ItemKind.onTap`) wire it; the coordinator records it in `KNOWN_ISSUES.md` at the merge and tells both.
  The link-chip E2E, the unfocused-checkbox E2E and the `selectTextTool` keyboard workaround stay recorded follow-ups.
- **Merge order:** B5 merges after B1b-fix Stage B. If Stage B lands while you work, merge integration again before
  your final CI.

## Done means

- Rulings 1 to 10 done, each with its test; the B5 Vitest suite and `e2e/b5-text.spec.ts` green on
  `chromium-landscape` and `webkit-portrait`.
- One full CI through the queue at your final head:
  `/home/kav1nraavii/orca/projects/NotEnoughNotes/scripts/ci-slot.sh -p 5885 -r "$PWD" -c 'timeout 2700 npm run ci'`.
  The WebKit `editor-core.spec.ts:7` failure is known until Stage B lands; report it and do not chase it.
- A "Fix round (2026-12-08)" section in `docs/notes/B5.md`: per ruling, the commit and the test; the three bundle
  numbers; the CI log path and result.
