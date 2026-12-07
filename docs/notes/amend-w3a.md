# amend-w3a: wave-3a companion amendments

Task: task_9d4c11a6e384 (AM3a), 2026-12-07. One consistent pass that writes the B4, B5, B12, B3/B3s and B2
Amendment 6–7 rulings into the specs, ARCHITECTURE, PRD and ADRs. No new design. No code (B2w is not built in
chinook).

## Outcome

Done. Source priority when rulings overlapped (later wins): B4 N1–N12, B5 T1–T19, B12 J1–J18, B3/B3s S1–S7 and
B3-x/B3s-x, B2 Amendments 6 and 7. Every changed section carries a dated amendment line and each ARCH, PRD and ADR
file has an amendment log entry.

## Files changed

Paths are under `docs/`. T = B5 T1–T19, J = B12 J1–J18.

| File | Sections | Source rulings |
|---|---|---|
| `task-specs/B1b.md` | new wave-3a coordinator amendments, items 1–19 | J1–J12, T17–T18, N2–N3, S1–S5 |
| `task-specs/reviews/B1b-review.md` | probes for the wave-3a items | same |
| `task-specs/B2w.md` | new wave-3a section, items 1–4 | B2 Am. 6–7, J1, J9, N8 |
| `task-specs/reviews/B2w-review.md` | read item 2; keys.ts, AppServices; wave-3a probes 1–4 | same |
| `task-specs/_build-common.md` | device-keys bullet; "Editor seams"; "B12 only" | J9, S1–S3 |
| `task-specs/B3, B3s, B5, B12.md` | rulings folded in (ids, hooks, point, Escape, seams) | S1–S7, T, J |
| `ARCHITECTURE.md` | §2, §3, §6.3–§6.7, §11, §12, log | S1–S5, T5, T17–T18, N2–N3, N8, J4, B2 Am. 6–7 |
| `PRD.md` | §5.4, §5.5, §5.13, §7.3, log | S1, T11, J11, N7 |
| `adr/0002-*` | §8 (no hand tool; pan is a gesture or `view.panHold`), log | J5, B3-2 |
| `adr/0003-*` | §2 `bookmarkLabel?`, prefs `textDefaults`, §9 transient tool state, log | N4, T5, B3-x |
| `adr/0005-*` | §2 PDF links; §4 `onInvalidContent`, `onBeforeFlush`, links, lazy chunk; log | T1–T19 |
| `adr/0006-*` | §3 tap; §5 point, ids, keymap, Space, Escape; §8; §9; §11; log | J1, J5, J6, J10–J12, T11, T17, N2 |
| `KNOWN_ISSUES.md` | Open: page rotate90; device-local templates; newer style field | N7, N5, T16 |

## Conflicts resolved

| Conflict | Resolution |
|---|---|
| `point` in viewport CSS px (J10, S1) vs client coordinates (T17, N2) | client coordinates |
| `onTap` with 3 params (B3s-12) vs 4 with env (T18) | T18 |
| `prepareClone` per S5 (no payload, `ItemRecordInput`) vs T18/N8 | T18/N8: payload, `CreateItemInput` |
| single background registration | N3 stack |
| page `role="img"` | T11 `role="group"` with ink `role="img"` |
| fixed `bottom` edge deferral | J6 `edgeProtection`, applied by B1b |
| B12 item 3 pen-down rule | T4 |
| "temporary hand tool" (ADR-0006 §5, ADR-0005 §2) | J5/B3-2 `view.panHold`, no hand tool |
| `createRouter({ recognizer })` | J4 `installGestures` |
| "focus (B12)" | `view.focusToggle` is B3's (J11) |
| B11w-review "no B3/B3s/B12 slots" | J9 slots |
| ADR-0006 §3 tap hit-test branches | J11 actions plus `ItemKind.onTap?` |
| ARCH §12 edge B3 → B10 | B3s → B10 (matches TASKS "after B3s + B5") |

## Not applied (V1 design pass)

- 11-settings §2.3 hold range 300–1500 vs ADR-0006 400–1200.
- 05-pages-templates: drawer width 356 → 320, Rotate rows, "Move to another notebook" row.

## Notes

- U1 code changes needed: none.
- B5's open item (`onBeforeFlush`) is resolved by B2 Amendment 7 (ARCH §6.3, ADR-0005 §4).
- B1b's older "Coordinator rulings" paragraph (14 keys, 1-finger ignored until B12) stays as history; the wave-3a
  section supersedes it.
- Checks: new and edited lines ≤ 120 characters; long-line counts in ARCH, PRD and ADRs not above baseline; a blank
  line before every heading.
