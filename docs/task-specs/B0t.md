# B0t — Token generator catch-up after D2f

- **Agent / model:** Antigravity `gemini-4-carbon` (high) · **Worktree:** new child branch `b0t-tokens` of
  `Kav1n/feat-notenoughnotes-ipad-app` · **Reviewer:** the coordinator (diff review plus a clean `npm run ci`)
- **Date:** 2026-12-06 · **Depends on:** B0 and D2f merged into the feature branch (both are in your base)
- **Blocks:** U1 (it uses the new variables and hooks). B1a and B2 read no tokens and run in parallel with you.

Read `docs/task-specs/_build-common.md` first. Its rules apply in full. This is a small, mechanical task: keep the
generator's existing structure and style; do not redesign it.

## Goal
`docs/design/tokens.json` is the single source of truth for design tokens (B0 note §6). D2f (R7, R9) added tokens
and accessibility hooks to `docs/design/tokens.json` and to the hand-written `docs/design/specimen/tokens.css` that
B0's hand-structured generator (`scripts/tokens.ts`) does not emit yet. Bring the generator up to date so that
`src/design/tokens.css` and `src/design/tokens.ts` cover every post-D2f variable and scope, generated from
`tokens.json`, and `npm run tokens -- --compare-specimen` reports **0 missing and 0 value differences**.

## Read
- `docs/notes/B0.md` §6 (generator and the 14 specimen alpha differences) and `scripts/tokens.ts`,
  `scripts/tokens.test.ts`.
- `docs/notes/D2f.md` rows R7 and R9 and its token table; `docs/design/tokens.md` §2–§3 (highlighter alphas 0.48 on
  light papers and 0.42 on dark papers; reduced transparency and increased contrast).
- `git diff dfa38e9 f75028f -- docs/design/tokens.json docs/design/specimen/tokens.css` shows exactly what D2f added.

## Allowed paths
`scripts/tokens.ts`, `scripts/tokens.test.ts`, `src/design/tokens.css` and `src/design/tokens.ts` (only as
`npm run tokens` output), `docs/design/tokens.json` (deliverable 1 only), `docs/design/specimen/tokens.css`
(deliverable 3 only), `docs/design/tokens.md` (one short paragraph documenting deliverable 1), `docs/notes/B0t.md`.
Nothing else.

## Deliverables
1. **Paper-bound UI tokens in `tokens.json`.** The specimen declares `--paper-surface-subtle`,
   `--paper-border-control`, `--paper-selected-bg` and `--paper-success-bg` on every paper scope, but `tokens.json`
   has no source for them. First check that each specimen value equals a semantic token of the paper's tone (light
   papers `white`, `ivory`, `lavenderMist`: the light theme; `dark`, `oled`: the dark theme), for example
   `bg.surfaceSubtle`, `border.control`, the selected-row background and `status.successBg`. If every value matches,
   add `surfaceSubtle`, `borderControl`, `selectedBg` and `successBg` to each paper in `tokens.json` as DTCG
   references to those semantic tokens (with a `$description` citing D2f R9), and document them in `tokens.md`. If
   any value matches no semantic token, stop and report it in the note instead of inventing a value.
2. **Generator output** (values from `tokens.json`; selectors and `var()` wiring stay generator code, as today):
   - Each theme block (light, dark and the system-dark media block): `--glass-rt-scrim`
     (`material.glass.reducedTransparency.lightScrim` / `darkScrim`) and `--focus-ring-hc`
     (`material.glass.highContrast.lightFocusRing` / `darkFocusRing`). The changed `highContrast` borders and the
     deepened `warningLight` and `dangerLight` follow automatically; confirm they do.
   - Every paper scope the specimen uses: `--paper-badge-bg`, `--paper-badge-text` and the four tokens from
     deliverable 1, in the same scopes and order as the specimen.
   - The accessibility section exactly as the post-D2f specimen has it: the reduced-transparency media block also
     sets `--border-glass` and `--bg-scrim`; the increased-contrast media block uses a 2 px glass border and also sets
     `--border-subtle`, `--border-control`, `--border-glass`, `--text-secondary` and `--focus-ring`; and the two root
     attribute hooks `:root[data-reduce-transparency]:not([data-reduce-transparency="false"])` and
     `:root[data-contrast="more"]` carry the same declarations as their media blocks. **Do not emit
     `:root[data-tinted-chrome="true"]`**: it is a dead alias (the mockups map `?tinted=true` to
     `data-reduce-transparency`); the in-app toggle is "Reduce transparency".
   - `tokens.ts`: `PAPER_TOKENS` picks up the new paper keys through its generic loop; check that every paper still
     exposes the same keys and that `PaperId` is unchanged.
3. **Specimen housekeeping (coordinator ruling).** `tokens.json` and `tokens.md` agree and the hand-written specimen
   is the outlier. In `docs/design/specimen/tokens.css`, set `--border-glass` to the `tokens.json` alphas (0.22 light,
   0.18 dark) and every `--hl-*` alpha to 0.48 on light papers and 0.42 on dark papers, and delete the
   `:root[data-tinted-chrome="true"]` selector line (keep the block's other selector). Change nothing else there.
4. **Tests** in `scripts/tokens.test.ts`: the new variables appear in the right scopes with the `tokens.json` values;
   both attribute hooks match their media blocks declaration for declaration; `compareWithSpecimen` on the real
   files returns zero missing and zero value differences (so a future specimen or `tokens.json` change without a
   generator change fails the suite); no `data-tinted-chrome` in the output.
5. Run `npm run tokens`, then `npm run tokens:check` (it also runs `docs/design/tools/contrast.py`; every check must
   pass), then a full `npm run ci`.

## Acceptance checklist
- [ ] `npm run tokens -- --compare-specimen`: 0 missing, 0 value differences (paste the output in the note).
- [ ] `src/design/tokens.{css,ts}` are byte-for-byte `npm run tokens` output; `tokens:check` and contrast.py pass.
- [ ] Only allowed paths changed (`git diff --stat <base>...HEAD`).
- [ ] `npm run ci` green; tail and wall-clock time in the note.

## Hand-off (`docs/notes/B0t.md`)
Outcome; files changed; the deliverable 1 mapping table (paper → token → semantic reference → value); the
compare-specimen output before and after; commands with results; anything you could not map. Commit on your branch
as `feat(design): generate post-D2f tokens` (plus a separate `docs(notes): B0t` commit if you like), then report with
`worker_done`.
