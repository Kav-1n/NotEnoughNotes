# amend-w3b: wave-3b companion amendments

Task: task_12b8a690fb7f (AM3b), 2026-12-07. One consistent pass that writes the wave-3b rulings (B1p, B3x, B6, B8),
the seven B1b seams and the C1 clipboard ruling into the specs, ARCHITECTURE, PRD, ADR-0006 and KNOWN_ISSUES
(`docs/notes/server-handoff.md` §5 item 2). No new design. No code.

## Outcome

Done on `Kav-1n/am3b`, a child of the integration branch at `9e644f7`. Source priority when rulings overlapped (later
wins): the B1b seams (`b1b-seams-2026-12-07.md`); B1p P1–P7 and `B1p.md` ruling 8, B3x X1–X12; B6/B8 S1–S5, I1–I10
(I3 and I8 as replaced by `rulings-B6-I3-revised.md`) and A1–A15; then C1, the coordinator's clipboard ruling
`docs/notes/server-handoff/ruling-C1-clipboard.md` (integration branch, `12e179a`), written after dispatch because
the checklist's "full C1 clipboard rules" were not written down anywhere. B1b is merged, so every seam was checked
against `src/engine/**` and `src/app/editor/**`, and the shipped names win where they differ. Each changed spec has
dated `wave-3b amendments` lines in its rulings section; ARCH, PRD and ADR-0006 have amendment-log entries.

## Files changed

Paths are under `docs/`. Seam n is item n of `b1b-seams-2026-12-07.md`; B1p-8 is ruling 8 in `B1p.md`.

| File | Sections | Sources |
|---|---|---|
| `task-specs/B1b.md` | header, items 2, 5, 15–17, Seams, Tests; new "wave-3b seams" section 1–7 | seams 1–7 |
| `task-specs/reviews/B1b-review.md` | read item 2; focus probes for seams 1–7 | seams 1–7 |
| `task-specs/B3s.md` | items 1, 3, 7–9, 14, 16, 17; Seams; tests | C1 1–9, S2, S3, I4, I5, X1, X6, X10, B1p-8, seam 7 |
| `task-specs/B3.md` | header, items 1, 3, 7, 12, Seams, Out of scope | X1 (exception 1), X10, B1p-8, seam 3 |
| `task-specs/B12.md` | item 6 (keymap rule 8), Seams, Tests | C1 rule 7, S2, seam 7 |
| `task-specs/B2.md` | §2 Notebook, Seams, new wave-3b section | A10 |
| `task-specs/B11w.md` | Deliverable 5 (banner fills), Seams, Wave-1/2 names | S4 |
| `task-specs/B6.md` | Deliverable 2 (inserted images are selected with a `SelectionSnapshot`) | seam 7 |
| `task-specs/B8.md` | Allowed paths, item 1, Seams, Acceptance, ruling 3 (`mountEngine.ts`) | seam 5, A5 |
| `adr/0006-*` | §5 later-blocks sentence, added ids, clipboard chords; log | X9, I2, I5, I9, A9, A13, C1 rule 7 |
| `ARCHITECTURE.md` | §6.5 tap order; §6.8 audio block and prose; log | S2, seam 7, A3–A5 |
| `PRD.md` | §5.3 owners (`INK-7`, `INK-8` → B3x; `INK-10` → B3e); §5.9 `AUD-3` backlog; log | B3x scope, X10, A1 |
| `KNOWN_ISSUES.md` | Open: pencil; tape LWW; canvas paste; WebKit chords; HEIC; tap seek; WebM | X4, C1, I3, A2, A6 |

`SYNC-4` and `SYNC-5` already name B11v, so the PRD needed no change there.

## Conflicts resolved

| Conflict | Resolution |
|---|---|
| Seam 5 and A5 put the `// B8` line in `EditorScreen.tsx`; B1b ships it in `app/editor/mountEngine.ts` | shipped file |
| Seam 7 adds two `SelectionApi` members; B1b also ships `subscribe` and `set(selection: SelectionSnapshot)` | shipped |
| B6 selected images with `set(pageId, [], newItemIds)` | shipped `set({ empty, pageId, strokeIds, itemIds })` |
| A10 `rename(recordingId, title, origin)`; B2's shipped siblings and B8.md take `origin?: WriteOrigin` | `origin?` |
| ARCH §6.8 `play(recordingId, atMs)` and `setRate(r: number)` vs A3 (notebook first) and `B8.md` item 1 | A3, B8.md |
| ARCH §6.5 "calls the hit kind's `onTap?` first" vs S2 (tap handlers before `onTap?` and selecting) | S2 |
| Checklist "with finger drawing on, a tap seeks" vs A6 (in finger Draw mode a finger tap draws) | A6: scrubber |
| Checklist "tape uses last-writer-wins" and "the B3x concurrency limit" | one issue (X4), one entry |
| Checklist "pen settings accept pencil and tape" | B3x named exception 1 (X1) |
| Checklist "`AUD-3` to P2": the row was already `P2`, owned by B8 | A1: `P2` backlog with no owner |
| HEIC: the revised I3 drops the H1 HEIC bullet | entry rests on ADR-0005 §7 and its H1 Verification |
| B11w banner tones and icons: no ruling gives them | U1's shipped gallery (`68e9890`) |

## Code follow-ups for merged tasks

- None for the seven seams: B1b shipped all of them (`docs/notes/B1b.md`).
- **Coordinator decision:** `B6.md` gives `image.insert` the group `insert`, which B1b's shipped `ActionGroup`
  (`src/engine/actions/types.ts`) and the ADR-0006 §5 `group` union lack. Either B6 picks an existing group (`edit`
  is closest; a B6 spec change) or B1b's union and ADR-0006 §5 gain `insert` (a B1b code follow-up). No ruling
  covers it, so both are unchanged.

## V1 backlog additions (for `docs/TASKS.md`)

- The ballpoint and pencil icon pair (X2).
- `toolbar-rows.json` lacks the tape, zoom box and Recordings rows (X11, A9).
- B3x design gaps: the Pencil segment, tape options and the zoom box layout (X11).
- S13 copy drift; `ia.md` wins (A11).
- Screen 06 future-stroke opacity 0.28 against the ADR's 0.25 (A7).
- U1's duplicate region and menu name (U1 P4).
- Already in the V1 row of `docs/TASKS.md`: the 11-settings hold range, the 05 drawer width and the Rotate rows.

## Not applied or open

- `B8.md` gives its seven audio actions no `group` (which `ActionGroup` requires) and no shortcuts, and A9 and A13
  do not either. The B8 builder or the coordinator picks the groups; ADR-0006 §5 lists only the ids.
- ADR-0006 §3 is unchanged: it does not contradict S2, and `B3s.md` item 3 and ARCH §6.5 give the order.
- `B3x.md` item 15 still says the coordinator adds its actions to ADR-0006 §5. That is now done; the line stays.

## Notes

- Heading fixes found on the way: a blank line before `B2.md` §1 and before ARCH §7.1.
- PRD rows `INK-7`, `INK-10` and `AUD-3` were reflowed to two lines to stay within 120 characters.
- Checks: every changed line is 120 characters or less; long-line counts against `9e644f7` did not rise
  (ADR-0006 19 → 19, ARCH 78 → 77, PRD 223 → 220, KNOWN_ISSUES 2 → 2, specs 0); a blank line before every heading
  in the changed files; no line-number citations. No prettier (docs are ignored) and no CI (docs only).
