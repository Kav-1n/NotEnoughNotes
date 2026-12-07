# Rulings B11w — hand-off note

Task `task_f78c1b77207f` (2026-12-07): apply the coordinator's B11w rulings to `docs/task-specs/B11w.md`, make the
cross-spec amendments A1–A8, and write `docs/task-specs/reviews/B11w-review.md`. Docs only; no code, no commits
(shared worktree).

## Outcome

- **B11w.md:** every ruling applied; all confirm marks removed (the S15 sign-out dialog now reads "(S15 dialog)");
  a 16-item "Coordinator rulings (2026-12-07)" section closes the spec. Depends on now names B1b and U1 as well.
- **A1, U1.md and reviews/U1-review.md:** "Coordinator amendments during build (2026-12-07)" records the four seams
  sent at 04:18 (`app.overlay`, `showToast` queue, statusStore `syncState`, slot presentation render prop); one
  review check each. Amendment 1 states that the earlier "U1 adds no names" yields to `app.overlay`.
- **A2, B9.md and reviews/B9-review.md:** `library.sync` slot (`sidebarRow`, `chipFull`, `icon`; a null fill leaves
  no gap) replaces `registerSyncIndicatorSlot`; `src/app/library/restore.ts` exports `restoreTrashedNotebook`; every
  toast goes through `showToast` (no ToastPill of B9's own); SlotMap owner block in allowed paths; Seams, tests,
  acceptance and Wave-1 names updated; five review checks.
- **A3, B2w.md and reviews/B2w-review.md:** a B11w owner block with exactly one optional writable member,
  `canCollect?`, in `AppServices` and `TestServices`; B2w's GC reads `services.canCollect` at run time (absent means
  B2's default); one unit test; three review checks.
- **A4, B14.md:** the Deliverable 2 idle-gate note now says the work condition is B11w's own check on top of the
  gate, which knows nothing about uploads. `reviews/B14-review.md` quoted no old wording, so it is unchanged.
- **A5, B1b.md and reviews/B1b-review.md:** item 14 camera rule on return (`zoom`, `topPt` when `?page=` matches
  `editor.lastView`); item 17 sync slots (`syncSlot` render prop, `statusRow`, statusStore `syncState` into
  EditorChrome); item 19 `editor.banner` slot; Read §9 → §11 fix; SlotMap owner block; five review checks.
- **A6, ARCHITECTURE.md:** §2 gains rows for `app/slots/` (U1), `app/status/toasts.ts` (U1) and `app/sync/**`
  (B11w), an Amended line and a log entry. §5 and §7.6 already match R1 and R11, so they are unchanged.
- **A7, PRD.md:** §5.11 Amended line; the `SYNC-3` row splits the purge check (B11/B11w) from the Export PDF Backups
  Playwright check (B7, with the B11w Settings row); log entry.
- **A8, ADR-0004:** §5 meta list gains `auth.redirect` (additive, device-only, never synced, written only by B11w's
  redirect code, shape per ruling 14); §13.1 names the key; Amended lines and a log entry.
- **reviews/B11w-review.md:** new; `gemini-4-carbon` (high) reviewing `claude-opus-5-5` (high) in `..\b11w-sync-ui`,
  branch `Kav1n/b11w-sync-ui`, E2E port `5878`, with every requested probe; SP1 is never run by the reviewer.

## Open issues / follow-ups

- **ARCH §2 `sync/**` row** still says B11w adds the chip, popover and Settings → Sync. Not edited: the table row
  cannot wrap and the edit would pass 120 characters. The new `app/sync/**` row states where that UI lives.
- **V1 wording (design docs not editable here):** ia.md §4.1 has no singular offline announcement
  (`sync.announceOfflineOne` is a coordinator derivative); 01-library's "omitted when off" sidebar wording versus
  ruling 4's quiet `sync.turnOn` row; quarantine and badge wording that differs between D3-recheck and ia.md §8.
- **Unverified:** `https://one.google.com/storage` as the Drive-full CTA for Google Workspace accounts; revoke CORS
  and `prompt=none` in an iPadOS Home Screen app (both SP1 items).
- **PRD amendment log** is not in date order (a 2026-12-06 B1a entry sits after 12-07 entries); the new entry was
  appended at the end, not reordered.
