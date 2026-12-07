# Rulings B2w/B11 — hand-off note

Task `task_11b73377de3a` (2026-12-07): apply the coordinator's rulings to the B2w and B11 specs, record the ADR and
PRD amendments, and write the two review specs. Docs only; no code, no commits (shared worktree).

## Outcome
- **B2w.md:** rulings 1–10 applied. Fallback branches removed (`compose()` is async, awaited once in main.tsx,
  App gets `composition`, B2w wraps App in `ServicesProvider`); `en.ts` (B2w block) added to Allowed paths for
  `state.storageUnavailableTitle`/`Body`; `storageActions.register` replaces the optional sheet callbacks;
  `keys.ts` and `AppServices` owner blocks plus compose seam lines; `nen-device` on B2's broadcast abstraction;
  `__nen.services` as a `declare global` augmentation in B2w's own file; injected `indexedDB` for `failNextTx`;
  confirm marks removed; "Coordinator rulings (2026-12-07)" added; all line citations converted to sections.
- **B11.md:** rulings 1–8 applied. `src/test/sync/**` accepted; `SyncHandle`, `nen-sync-status`,
  `sync.purgeTrashed`, gunzip cap cited as ADR-0004 amendments; README text, `sync/vN`, runtime budget accepted;
  `adoptAccount` rewritten (confirmed prompt, merge-or-create, Cancel) with tests; B11v named; design path set to
  chinook `docs/design/ia.md` (D2f, 6bb9d27); SP1 and UI rows → B11w; confirm marks removed; rulings section added;
  line citations converted to sections.
- **ADR-0003:** §10 amended line and `.nen` bullet (`version: 1`, `totalBytes`, `omitted`, writer in
  `features/export/nen`); Amendment log entry.
- **ADR-0004:** §4 gunzip cap, §5 `sync.purgeTrashed`, §14 `nen-sync-status` channel, §15 `SyncHandle` block and
  `src/test/sync/` row, Consequences (SP1 → B11w, B11v named), Amendment log entry.
- **PRD:** §5.11 owners add `B11w`; `SYNC-2`/`SYNC-3` rows tagged per owner (engine Vitest `B11`, UI/sign-in/renewal
  Playwright `B11w`); one "> Amended" line and an Amendment log entry.
- **Reviews:** `reviews/B2w-review.md` (claude-sonnet-5-5 reviewing gemini-4-carbon) and `reviews/B11-review.md`
  (gemini-4-carbon reviewing claude-opus-5-5), modelled on `reviews/B2-review.md`, with the requested probes.

## Decisions
- B2w `nen-device`: reuse `createDocBroadcast`'s `{ post, subscribe, close }` shape; if B2's validator accepts only
  doc messages, B2w wraps a `BroadcastChannel` in the same shape inside `device/` and notes it.
- B2w `storageActions`: a second registration of a kind replaces the first; each `Unsubscribe` removes only its own.
- PRD §5.11 heading owner list gained `B11w` so the tagged rows match it.

## Open issues
- PRD `SYNC-4` and `SYNC-5` still name `B11` as owner (B11v per ruling B11-5); outside this task's allowed text.
- The reviewer worktree paths and branches (`b2w-storage-wiring`, `b11-drive-sync`) are assumed by analogy with B2.
- PRD rows edited in place keep their pre-existing long single-line form (> 120 characters), like the rest of the PRD.
- B2w's two `state.storageUnavailable*` strings have no copy yet: B2w proposes it, V1 folds it into `ia.md` §8.
