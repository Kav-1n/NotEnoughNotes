# RT4a — review templates for B3e, Q1, Q3 and S1

## What I wrote

- `docs/task-specs/reviews/B3e-review.md` (author gemini-4-neon, reviewer claude-opus-5-5, port 5901).
- `docs/task-specs/reviews/Q1-review.md` (author claude-opus-5-5, reviewer gemini-4-carbon, port 5895).
- `docs/task-specs/reviews/Q3-review.md` (author gemini-4-hydrogen, reviewer claude-opus-5-5, port 5897).
- `docs/task-specs/reviews/S1-review.md` (author claude-opus-5-5, reviewer gemini-4-carbon, port 5898).

All four copy the B9b-review layout and its Linux server wording (CPU rules, "No full CI from you", the queued-CI
step). Accessibility and layout probes are in B3e and Q1 (they ship UI); Q3 and S1 say why they have none (S1 adds the
group conditionally if the diff adds UI). Every probe cites a spec item, ruling, ADR, ARCHITECTURE or PRD item.

## Open questions for the coordinator

1. B3e `E3`: which catalog key labels the toast's Rename action? `elements.rename` is "Rename…" (card menu); no
   `elements.savedAction` key exists in the spec table. Reviewer probes only "a Rename action exists".
2. B3e `E2`: `elements.tooLargeNotice` and the reworded `elements.limitReachedNotice` are missing from the spec's
   item 10 string table; the ruling adds them. Is the table to be read as amended?
3. B3e Tests section says "`E4` (`NoOp` services)". ARCHITECTURE §9 `E4` is the "during contact only input, wet ink,
   visible tiles and op writes" invariant, and ruling `E4` is the action ids. Which is meant? I probed neither.
4. B3e `E7` says "at least 100 runs in CI"; the spec's property-test line says "≥ 200". The review uses `E7`.
5. Q1 `R6`: "uses B7's PDF writer" versus the spec's `@cantoo/pdf-lib`. Probed as "B7's writer, no new dependency".
6. Q3: should the reviewer be allowed to mutate production modules? I allowed only scratch copies in
   `src/test/faults/`, never edits under `src/storage|model|sync`.
7. Q1/Q3: the review asks the reviewer to rerun one bench file or one fault file directly. Is that within the "single
   spec directly" CPU rule? I assumed yes.

## Contradictions found

- **S1 spec versus ADR-0004 §2:** the S1 Read list says `drive.appdata` for ADR-0004 §2; the ADR says `drive.file` and
  states `drive.appdata` is not used. Ruling `R1` agrees with the ADR; the review probes `drive.file`.
- **B3e item 3 versus `E3`:** the spec opens the popover after saving; `E3` says it never opens by itself.
- **B3e item 7 versus `E6`:** the minting rule is dropped by `E6`; the review checks that it is absent.
- **B3e item 1 versus `E2`:** the cap error uses `elements.limitReachedNotice` in the spec, `tooLargeNotice` for
  per-element caps in `E2`; the spec also says the caps throw, while `E2` says synced data over a cap stays readable.
- **Q3 spec versus ARCHITECTURE §9:** the Q3 Read list says §9 holds D1–D10; `D11` exists only in ADR-0003 §11.11, and
  the Q3 matrix already uses `D1`..`D11` and a line says "ARCHITECTURE §9 ... D1–D11" is acceptance. The review cites
  ARCHITECTURE for `D1`..`D10` and ADR-0003 §11 for `D11`.
- **S1 surface 5:** the 65,535-entry limit comes from `B11v` `V12`, not ADR-0003 §10 (which lists the 4 MiB, 64 MiB
  and 512 MiB limits). The review cites both.
