# STATUS (coordinator-owned) — read this second, after AGENTS.md

**Phase:** 4 — Build, on `google-cloud-orca-server` (Linux) · **Coordinator:** Antigravity claude-opus-5-5 (Orca
dispatch `ctx_40af21d8fb33`, since 2026-12-07 ≈ 20:10 UTC) · **Last checkpoint:** CP-10 (Stage B merged; B3s final
round; B4 and G1 built, 2026-12-08) · **Branch:** `Kav1n/feat-notenoughnotes-ipad-app` (pushed
to `origin`) · **Target:** feature-complete ≈ 2026-12-09 evening, tested PWA ≈ 2026-12-10 midday (± 1 day each)

## Server state (2026-12-08 ≈ 05:55 UTC)

- **Merged and green:** B0, B0t, U1 (+ P1–P3, P5), B1a, LX1, B2, B2w, B1b (wave 1), B14 (CP-6, `3ae30bc`), the Codex
  fixes (`f4775a1`), AM3b (`663924b`), B1b-fix Stage A (`1f4e771`), B9 (`d2f69d5`) with B9-fix3 (`d063374`, CP-8),
  B9i (`37f14da`), OB3b (`1151d02`), B9b (`4c23e46`, CP-9), B1b-fix Stage B (`66ef1c6`, CP-10), `d6c083e`
  (property-test timeouts under load) and `9d186bd` (node Vitest files isolated). Research R7 merged (`82857c2`).
- **WebKit unload data loss:** fixed on integration by Stage B (`66ef1c6`): uncommitted ops are stashed in
  localStorage at `pagehide` and recovered at the next start. Branches that have not merged it still fail
  `e2e/editor-core.spec.ts:7` on WebKit.
- **Google Drive:** B11 (sync core) review FIX NEEDED: two blockers, both cross-device data loss in purge recovery;
  the 15 rulings in `reviews/B11-fix.md` (`5eab0ed`) are being fixed. B11w (sign-in, wiring, UI) builds on B11's
  unchanged API. Kavin's OAuth web client exists (External, Testing, origin `http://localhost:5878`); the client id
  stays out of git (B11w's uncommitted `.env.local`). SP1a, the live sign-in check, ran on Kavin's laptop through his
  laptop bot at 06:02–06:04 UTC (commit `60f34aa`): 19 passed, 1 failed, 2 skipped, 1 info. The secretless PKCE
  exchange fails ("client_secret is missing"), so ADR-0004 §13.3 is not adopted and §13.1 (token response plus
  `prompt=none` renewal) stays; every §13.1 and Drive check passed (amendment in ADR-0004 §13.3).
- **Owner picks (2026-12-08):** UI direction 3 (Tldraw Ink) with the lavender accent, applied after feature-complete
  and before V1 Phase B (D4a–D4d; `Kav-1n/ui-directions` `f991e42` README §7, never merged). R7: laser pointer and
  presentation mode as B14p before Dec 9 (spec `f1188d7`); selection export, tool lock and Option-drag duplicate,
  alignment guides, ink-native arrows and shape fill with dashed strokes after feature-complete, in that order. No
  importers beyond PDF (B7) and images (IMG-1), and no page rotation (04:33 UTC).
- **Owner rules (2026-12-08):** UI design work (directions, themes and tokens, icons and glyphs, screen restyles, UI
  reviews) uses Antigravity gemini-4-neon and claude-opus-5-5 together, one authoring and the other reviewing
  (`MODEL_ROUTING.md`). Every icon or glyph we draw follows `iconography.md` §0 (the grid, stroke, caps and radius of
  the Lucide icons beside it, checked at 1x and 2x in light and dark), and Kavin sees a real-size sheet before it
  merges.
- **Queue:** 2 server slots shared with fitnessAppAttempt; waits of 30–60 min; load 20–40 on 8 vCPU. Critical path:
  Stage B2 → B12 → B3x → B3e and wave 4 → H1.
- **In flight** (no fixed worker cap; heavy runs only through `scripts/ci-slot.sh`, see the CPU rules):

| Task | Worker (model, dispatch) | Worktree / port | State |
|---|---|---|---|
| B3 tools | gemini-4-neon `ctx_d0214f4ae85d` (B3-fix2); re-check 2 claude-opus-5-5 | `b3-tools` / 5881 | fix round 2 (`reviews/B3-fix2.md`, eraser default on); then merge integration, `editor-core:7` 20/20 on WebKit, full CI; U2 next |
| B3s selection | app half claude-opus-5-5 `ctx_6e2c93d1856b`; engine half claude-sonnet-5-5 `ctx_4640e578ef13` | `b3s-ui` / 5902, `b3s-selection` / 5882 | final round (`reviews/B3s-fix2.md`): part A running; ruling 8 done `f779e1b`; ruling 9 (merge, CI) on the coordinator's go; re-check gemini-4-carbon |
| B1p pencil + tape | claude-opus-5-5 `ctx_166cd92a3cfa`; re-check gemini-4-carbon | `b1p-pencil` / 5886 | fix round; full CI on the merged head |
| B11 sync core | claude-opus-5-5 `ctx_f577cf05b2cc`; re-check gemini-4-carbon | `b11-drive-sync` / 5874 | fix round (16 rulings; ruling 16 gates sync on `docStore.recovered()`) |
| B11w sync UI | claude-opus-5-5 `ctx_7262fd746ec7`; review gemini-4-neon | `b11w-sync-ui` / 5878 | building; SP1a package due 08:15 (relay deadline 10:15) |
| B5 text boxes | claude-sonnet-5-5 `ctx_e3bb87f0b8ee`; re-check gemini-4-neon | `b5-text` / 5885 | fixes done `fe68b4b`; merge Stage B, then full CI |
| B4 pages | gemini-4-neon `ctx_cb9ef737745f`; review claude-opus-5-5 `ctx_e448d3befc9f` | `b4-pages` / 5884 | built `12ca275` (CI 9/9); review running |
| B12 gestures | claude-opus-5-5 `ctx_97e9e940d0c9`; review gemini-4-carbon | `b12-gestures` / 5883 | building; merges integration (Stage B) now |
| U2 preset slots | gemini-4-neon `ctx_35e7615d6b9c`; review claude-opus-5-5 | `u2-presets` / 5908 | building on B3; sheet to Kavin before merge |
| G1 glyphs | gemini-4-neon (done); review claude-opus-5-5 | `g1-glyphs` / 5907 | built `26f6f76`; review and Kavin's sheet sign-off |
| P1 initial JS | claude-sonnet-5-5 (stage 1 done) | `p1-headroom` / 5893 | stage 1 report `docs/notes/P1.md`; stage 2 ruling next |
| B7 + B10 specs | claude-opus-5-5 `ctx_33a9fa18b6ee` | `draft-b7-b10` | `B7.md` done, `B10.md` in progress |

- **Specs ruled, waiting on dependencies:** B14p (after B3 and Stage B), B6, B8, B3x, B13, B11v, B3e and wave 4
  (Q1, Q2, Q3, S1, V1, H1). Planned: U2 (preset slots, after B3) and G1 (glyph redraw, no dependencies). Models,
  reviewers and ports in `docs/TASKS.md`.
- **Re-review rule (owner):** work after 13:05 on 2026-12-07 that one model family both built and reviewed gets a
  re-review by the other family; findings are fixed as normal tasks (B1b → B1b-fix).

## Rules on the server

- `--agent antigravity` only (the claude and codex agents are the owner's backup). The reviewer's model family
  (Gemini or Claude) differs from the builder's. If Antigravity hits a usage limit, stop dispatching and report the
  reset time.
- **No fixed worker cap (owner, 2026-12-07 16:25 EST):** add a worker whenever the schedule needs it, including
  docs-only drafters; prefer workers that run no browsers (specs, reviews, unit-only fixes) when the queue is long.
- **Server CPU rules (owner, 2026-12-07 21:42 UTC; they replace the load-12 rule; full text in `AGENTS.md`):**
  heavy runs (full CI, full or multi-spec Playwright suites, coverage, repeat loops) only through the main
  checkout's `scripts/ci-slot.sh` (by absolute path from every worktree, `-r "$PWD"`), which queues them in the
  shared server queue `/home/kav1nraavii/orca/shared/heavy.sh` (live since 2026-12-07 21:58 UTC; at most 2 heavy
  runs server-wide for both projects); Playwright `--workers=2`, Vitest `--maxWorkers` at most 2; changed-file
  checks while building (`scripts/check-changed.sh`); `nice -n 10` for loops and WebKit; WebKit only for Safari
  behaviour; E2E on one `build:e2e` output with `vite preview`.
- Disk (owner, 06:25 and 06:26 UTC): workers delete nothing; the coordinator cleans up only with the owner's OK,
  only regenerable output, only in merged, stopped, unused workspaces (first clean-up 06:30: 11 workspaces,
  0.15 GB; 27 GB free after); check `df -h /` before each new workspace; under 10 GB free start no new workspace,
  install or heavy run; release each settled worker; push with `git push --no-verify origin <branch>`; never delete
  branches or force-push the feature branch.
- Briefs live in `docs/notes/server-handoff/brief-*.md`; launch pattern in `docs/notes/server-handoff.md` §10.
- Merge: `--no-ff`, full CI on the merge unless its non-docs tree equals the tested commit, checkpoint, push.

## Exact next steps

1. Stage B is merged (`66ef1c6`): B12, B5, B3, B1p and B11 merge integration now; B11w after its SP1a package; B4
   in its fix round; B3s in ruling 9.
2. B3 re-check → merge `Kav-1n/b3-tools` (or a fix round that includes U2) → U2 (gemini-4-neon, review
   claude-opus-5-5, port 5908; sheet to Kavin first). Launch B14p (gemini-4-neon, review claude-opus-5-5, port 5904)
   once B3 and Stage B are in.
3. B11 fix round → re-check → merge (ADR-0004 §6, §9 and §10 amendments) → B11w merges the integration branch. B1p
   fix round → re-check → merge.
4. B11w: SP1a is done (report forwarded for `docs/notes/B11w.md` §SP1); Deliverables 3–8, CI, review by
   gemini-4-neon.
5. B5 (full CI running) and B4 (ticket 75): a review after each green CI (gemini-4-neon, claude-opus-5-5), fixes,
   re-check, merge. Whichever of B3 and B5 merges second restores the pointer tap on *Text box* in
   `e2e/support/text.ts`.
6. B3s: the engine half merges the app half and runs the final E2E and CI → re-check by gemini-4-carbon → merge.
   Then B8 (port 5890, after B3 and B3s) and B6 (port 5888, after B3, B3s and B5).
7. B12 review → merge. B7 + B10 specs: rule and merge; B7 (port 5889) after B4, B5 and B9; B10 (port 5891) after
   B3s, B5 and B9.
8. G1 (gemini-4-neon, review claude-opus-5-5, port 5907): redraw the eight U1 glyphs to `iconography.md` §0; sheet
   to Kavin before merge.
9. Wave 3b as dependencies land (B3x 5887, B13 5892, B11v 5894), then B3e → feature-complete.
10. After feature-complete: the D4 apply (D4a–D4d; gemini-4-neon authors, claude-opus-5-5 reviews) with Q1, Q3 and
    S1, then Q2, V1 Phase B and H1; then the R7 picks C2, C8, C4, C3 and C6.

## Blockers / questions for the user (ask only when work reaches them)

- Google Drive OAuth: the web client exists (2026-12-08); SP1a passed on Kavin's laptop (06:04 UTC); SP1b (iPad
  Safari and the Home Screen app) needs his iPad later. Still needed from Kavin: H1's HTTPS origin added to the
  client, and the consent screen moved to Production before release.
- Real-iPad checks (Pencil latency and feel, palm rejection, Stage Manager safe areas) — at Q1 / H1.
- Approval + host for deployment (needs login + explicit OK) — at H1.
- Approval to create a GitHub repo for macOS CI builds of a native shell — at B15.
