# B0t — Token Generator Catch-Up After D2f

- **Task:** `B0t` (`docs/task-specs/B0t.md`)
- **Branch:** `Kav1n/b0t-tokens` (child of `Kav1n/feat-notenoughnotes-ipad-app` at `5123c8a`)
- **Date:** 2026-12-07
- **Outcome:** Complete — `scripts/tokens.ts` emits every post-D2f CSS custom property, paper scope, and accessibility hook from `docs/design/tokens.json`; `PAPER_TOKENS` exposes an identical 14-key shape across all 5 papers; `npm run tokens -- --compare-specimen` reports **0 missing and 0 value differences**; `contrast.py` passes **294/294** checks; and all 9 stages of `npm run ci` are green (`177.06s`).

---

## 1. Outcome & What `U1` Can Rely On

1. **Paper-bound UI & badge tokens (`docs/design/tokens.json`, `docs/design/tokens.md`, `src/design/tokens.ts`):**
   - Added `surfaceSubtle`, `borderControl`, `selectedBg`, and `successBg` DTCG references on all 5 papers (`white`, `ivory`, `lavenderMist` referencing `color.semantic.light.*`; `dark`, `oled` referencing `color.semantic.dark.*`), plus coordinator-approved `badgeBg` and `badgeText` DTCG references on `ivory`, `lavenderMist` (`{paper.white.badgeBg}`, `{paper.white.badgeText}`) and `oled` (`{paper.dark.badgeBg}`, `{paper.dark.badgeText}`) so every `PaperId` in `PAPER_TOKENS` exposes the exact same **14 keys**: `label`, `mode`, `surface`, `ruleLine`, `marginLine`, `gridMinor`, `gridMajor`, `dotGrid`, `badgeBg`, `badgeText`, `surfaceSubtle`, `borderControl`, `selectedBg`, `successBg`.
   - Documented the paper-bound UI token aliases in `docs/design/tokens.md` §3.2.
2. **Theme, paper, and Okabe-Ito CSS custom properties (`src/design/tokens.css`):**
   - Light (`:root, [data-theme='light']`), system-dark (`@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) }`), and explicit dark (`[data-theme='dark']`) blocks now emit `--glass-rt-scrim` (`#e5e2f0` / `#111017`) and `--focus-ring-hc` (`#5e40a3` / `#d4c4fa`), alongside the deepened D2f `--status-warning` (`#844d00`), `--status-danger` (`#b5263b`), and `--glass-hc-border` (`#191820` / `#f5f3fa`).
   - Added Okabe-Ito color-blind safe adaptive pen variables (`--ink-oi-black`, `--ink-oi-orange`, `--ink-oi-sky-blue`, `--ink-oi-bluish-green`, `--ink-oi-yellow`, `--ink-oi-blue`, `--ink-oi-vermilion`, `--ink-oi-reddish-purple`) in `:root, [data-theme='light']` and `[data-paper='dark'], [data-paper='oled']`.
   - Added the grouped light-paper adaptive reset scope `[data-paper='white'], [data-paper='ivory'], [data-paper='lavenderMist']` (`--ink-*`, `--hl-*`, `--hl-blend`) and emitted `--paper-badge-bg`, `--paper-badge-text`, `--paper-surface-subtle`, `--paper-border-control`, `--paper-selected-bg`, and `--paper-success-bg` across `:root, [data-theme='light']`, `[data-paper='white'], [data-paper='ivory'], [data-paper='lavenderMist']`, and `[data-paper='dark'], [data-paper='oled']` in exact specimen order (asserting cross-paper value consistency in the generator).
3. **Accessibility media queries & root attribute hooks (`src/design/tokens.css`):**
   - `@media (prefers-reduced-transparency: reduce)` and `:root[data-reduce-transparency]:not([data-reduce-transparency='false'])` emit identical declarations: `--glass-bg`, `--glass-backdrop: none`, `--glass-border: 1px solid var(--glass-rt-border)`, `--glass-inner-highlight: none`, `--border-glass: var(--glass-rt-border)`, and `--bg-scrim: var(--glass-rt-scrim)`.
   - `@media (prefers-contrast: more)` and `:root[data-contrast='more']` emit identical declarations: `--glass-bg`, `--glass-backdrop: none`, `--glass-border: 2px solid var(--glass-hc-border)`, `--glass-inner-highlight: none`, `--border-subtle: var(--glass-hc-border)`, `--border-control: var(--glass-hc-border)`, `--border-glass: var(--glass-hc-border)`, `--text-secondary: var(--text-primary)`, and `--focus-ring: var(--focus-ring-hc)`.
   - Omitted dead `:root[data-tinted-chrome="true"]` from generator output and removed its selector line from `docs/design/specimen/tokens.css`.
4. **Specimen housekeeping (`docs/design/specimen/tokens.css`):**
   - Aligned `--border-glass` alphas (`0.22` light, `0.18` dark) and `--hl-*` alphas (`0.48` on light papers, `0.42` on dark papers) with `tokens.json` and `tokens.md`, and deleted the `:root[data-tinted-chrome="true"]` selector line without touching anything else.
5. **Automated tests (`scripts/tokens.test.ts`):**
   - Added assertions verifying all post-D2f theme, paper, and Okabe-Ito variables in raw and formatted outputs; declaration-for-declaration parity between both accessibility root attribute hooks and their `@media` blocks; absence of `data-tinted-chrome`; 14-key `PAPER_TOKENS` and exact `PaperId` parity; and `0` missing / `0` value differences on `compareWithSpecimen` against `docs/design/specimen/tokens.css`.

---

## 2. Files Changed (`git diff --stat 5123c8a...HEAD`)

Only allowed paths were modified:

- `docs/design/tokens.json` — Deliverable 1 paper-bound UI token DTCG aliases + coordinator-approved `badgeBg` / `badgeText` DTCG aliases on `ivory`, `lavenderMist`, and `oled`
- `docs/design/tokens.md` — One bullet in §3.2 documenting Deliverable 1 paper-bound UI tokens
- `docs/design/specimen/tokens.css` — Deliverable 3 housekeeping (`--border-glass` alphas, `--hl-*` alphas, deleted `:root[data-tinted-chrome="true"]` selector line)
- `scripts/tokens.ts` — Post-D2f CSS variable, scope, Okabe-Ito, and accessibility hook generation
- `scripts/tokens.test.ts` — Post-D2f token, hook parity, `PAPER_TOKENS` key shape, and zero-diff specimen tests
- `src/design/tokens.css` — Exact `npm run tokens` output
- `src/design/tokens.ts` — Exact `npm run tokens` output
- `docs/notes/B0t.md` — Hand-off note

---

## 3. Deliverable 1 Paper Token Mapping Table

**Unmapped specimen tokens:** **None (`0`).** Every specimen value matched an existing semantic or paper token in `docs/design/tokens.json`.

Per coordinator ruling (`msg_61dc4c3583ec`), `badgeBg` and `badgeText` were also added as DTCG references on `ivory`, `lavenderMist`, and `oled` (provenance: D2f `docs/design/specimen/tokens.css`, verified identical to `paper.white` on light papers and `paper.dark` on dark papers) as a `tokens.json` design-token fix under `B0t` so every paper in `PAPER_TOKENS` exposes the exact same 14 keys.

| Paper (`paper.<id>`) | Tone | Token Key | CSS Variable | DTCG Reference / Source in `tokens.json` | Resolved Value |
|---|---|---|---|---|---|
| `white` | `light` | `badgeBg` *(existing D2f)* | `--paper-badge-bg` | `#F0EEF7` *(literal from D2f R9)* | `#F0EEF7` |
| `white` | `light` | `badgeText` *(existing D2f)* | `--paper-badge-text` | `#3D4DB7` *(literal from D2f R9)* | `#3D4DB7` |
| `white` | `light` | `surfaceSubtle` | `--paper-surface-subtle` | `{color.semantic.light.bg.surfaceSubtle}` | `#F0EEF7` |
| `white` | `light` | `borderControl` | `--paper-border-control` | `{color.semantic.light.border.control}` | `#8C85A3` |
| `white` | `light` | `selectedBg` | `--paper-selected-bg` | `{color.semantic.light.bg.selected}` | `#EBE4FA` |
| `white` | `light` | `successBg` | `--paper-success-bg` | `{color.semantic.light.status.successBg}` | `#E6F6EF` |
| `ivory` | `light` | `badgeBg` *(B0t fix, D2f specimen)* | `--paper-badge-bg` | `{paper.white.badgeBg}` | `#F0EEF7` |
| `ivory` | `light` | `badgeText` *(B0t fix, D2f specimen)* | `--paper-badge-text` | `{paper.white.badgeText}` | `#3D4DB7` |
| `ivory` | `light` | `surfaceSubtle` | `--paper-surface-subtle` | `{color.semantic.light.bg.surfaceSubtle}` | `#F0EEF7` |
| `ivory` | `light` | `borderControl` | `--paper-border-control` | `{color.semantic.light.border.control}` | `#8C85A3` |
| `ivory` | `light` | `selectedBg` | `--paper-selected-bg` | `{color.semantic.light.bg.selected}` | `#EBE4FA` |
| `ivory` | `light` | `successBg` | `--paper-success-bg` | `{color.semantic.light.status.successBg}` | `#E6F6EF` |
| `lavenderMist` | `light` | `badgeBg` *(B0t fix, D2f specimen)* | `--paper-badge-bg` | `{paper.white.badgeBg}` | `#F0EEF7` |
| `lavenderMist` | `light` | `badgeText` *(B0t fix, D2f specimen)* | `--paper-badge-text` | `{paper.white.badgeText}` | `#3D4DB7` |
| `lavenderMist` | `light` | `surfaceSubtle` | `--paper-surface-subtle` | `{color.semantic.light.bg.surfaceSubtle}` | `#F0EEF7` |
| `lavenderMist` | `light` | `borderControl` | `--paper-border-control` | `{color.semantic.light.border.control}` | `#8C85A3` |
| `lavenderMist` | `light` | `selectedBg` | `--paper-selected-bg` | `{color.semantic.light.bg.selected}` | `#EBE4FA` |
| `lavenderMist` | `light` | `successBg` | `--paper-success-bg` | `{color.semantic.light.status.successBg}` | `#E6F6EF` |
| `dark` | `dark` | `badgeBg` *(existing D2f)* | `--paper-badge-bg` | `#2B2936` *(literal from D2f R9)* | `#2B2936` |
| `dark` | `dark` | `badgeText` *(existing D2f)* | `--paper-badge-text` | `#94A6FA` *(literal from D2f R9)* | `#94A6FA` |
| `dark` | `dark` | `surfaceSubtle` | `--paper-surface-subtle` | `{color.semantic.dark.bg.surfaceSubtle}` | `#1D1C24` |
| `dark` | `dark` | `borderControl` | `--paper-border-control` | `{color.semantic.dark.border.control}` | `#7A748F` |
| `dark` | `dark` | `selectedBg` | `--paper-selected-bg` | `{color.semantic.dark.bg.selected}` | `#2E234A` |
| `dark` | `dark` | `successBg` | `--paper-success-bg` | `{color.semantic.dark.status.successBg}` | `#173329` |
| `oled` | `dark` | `badgeBg` *(B0t fix, D2f specimen)* | `--paper-badge-bg` | `{paper.dark.badgeBg}` | `#2B2936` |
| `oled` | `dark` | `badgeText` *(B0t fix, D2f specimen)* | `--paper-badge-text` | `{paper.dark.badgeText}` | `#94A6FA` |
| `oled` | `dark` | `surfaceSubtle` | `--paper-surface-subtle` | `{color.semantic.dark.bg.surfaceSubtle}` | `#1D1C24` |
| `oled` | `dark` | `borderControl` | `--paper-border-control` | `{color.semantic.dark.border.control}` | `#7A748F` |
| `oled` | `dark` | `selectedBg` | `--paper-selected-bg` | `{color.semantic.dark.bg.selected}` | `#2E234A` |
| `oled` | `dark` | `successBg` | `--paper-success-bg` | `{color.semantic.dark.status.successBg}` | `#173329` |

---

## 4. `npm run tokens -- --compare-specimen` Output (Before vs After)

### Before (`5123c8a`)

```text
=== Token Generator vs docs/design/specimen/tokens.css ===
Missing in generated: 80
  [MISSING] (:root, [data-theme="light"]) --glass-rt-scrim: specimen="#E5E2F0"
  [MISSING] (:root, [data-theme="light"]) --focus-ring-hc: specimen="#5E40A3"
  [MISSING] (:root, [data-theme="light"]) --paper-badge-bg: specimen="#F0EEF7"
  [MISSING] (:root, [data-theme="light"]) --paper-badge-text: specimen="#3D4DB7"
  [MISSING] (:root, [data-theme="light"]) --paper-surface-subtle: specimen="#F0EEF7"
  [MISSING] (:root, [data-theme="light"]) --paper-border-control: specimen="#8C85A3"
  [MISSING] (:root, [data-theme="light"]) --paper-selected-bg: specimen="#EBE4FA"
  [MISSING] (:root, [data-theme="light"]) --paper-success-bg: specimen="#E6F6EF"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-black: specimen="#14131A"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-orange: specimen="#9A5B00"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-sky-blue: specimen="#1B6B9B"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-bluish-green: specimen="#007857"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-yellow: specimen="#7D6F00"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-blue: specimen="#00649E"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-vermilion: specimen="#B84900"
  [MISSING] (:root, [data-theme="light"]) --ink-oi-reddish-purple: specimen="#994C78"
  [MISSING] ([data-theme="dark"]) --glass-rt-scrim: specimen="#111017"
  [MISSING] ([data-theme="dark"]) --focus-ring-hc: specimen="#D4C4FA"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-obsidian: specimen="#191820"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-graphite: specimen="#544F66"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-lavender: specimen="#7151B8"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-lavender-display: specimen="#9373D1"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-indigo: specimen="#3D4DB7"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-cobalt: specimen="#1D5EC4"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-teal: specimen="#0E7278"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-forest: specimen="#1B7547"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-ochre: specimen="#8D5900"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-sienna: specimen="#B54516"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-crimson: specimen="#BD2B45"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-plum: specimen="#962B78"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --ink-espresso: specimen="#6A4632"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-yellow: specimen="rgba(252, 232, 122, 0.56)"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-lavender: specimen="rgba(203, 182, 247, 0.54)"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-mint: specimen="rgba(155, 234, 200, 0.52)"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-sky: specimen="rgba(158, 213, 250, 0.52)"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-peach: specimen="rgba(251, 193, 153, 0.52)"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-rose: specimen="rgba(248, 179, 204, 0.52)"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --hl-blend: specimen="multiply"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --paper-badge-bg: specimen="#F0EEF7"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --paper-badge-text: specimen="#3D4DB7"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --paper-surface-subtle: specimen="#F0EEF7"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --paper-border-control: specimen="#8C85A3"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --paper-selected-bg: specimen="#EBE4FA"
  [MISSING] ([data-paper="white"], [data-paper="ivory"], [data-paper="lavenderMist"]) --paper-success-bg: specimen="#E6F6EF"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-black: specimen="#F4F2FA"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-orange: specimen="#F2AE30"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-sky-blue: specimen="#6EC4F5"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-bluish-green: specimen="#38CCA0"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-yellow: specimen="#F0E442"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-blue: specimen="#62B3EB"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-vermilion: specimen="#F58642"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --ink-oi-reddish-purple: specimen="#E395C2"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --paper-badge-bg: specimen="#2B2936"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --paper-badge-text: specimen="#94A6FA"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --paper-surface-subtle: specimen="#1D1C24"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --paper-border-control: specimen="#7A748F"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --paper-selected-bg: specimen="#2E234A"
  [MISSING] ([data-paper="dark"], [data-paper="oled"]) --paper-success-bg: specimen="#173329"
  [MISSING] (@media (prefers-reduced-transparency: reduce) :: :root, [data-theme="light"], [data-theme="dark"]) --border-glass: specimen="var(--glass-rt-border)"
  [MISSING] (@media (prefers-reduced-transparency: reduce) :: :root, [data-theme="light"], [data-theme="dark"]) --bg-scrim: specimen="var(--glass-rt-scrim)"
  [MISSING] (:root[data-reduce-transparency]:not([data-reduce-transparency="false"]), :root[data-tinted-chrome="true"]) --glass-bg: specimen="var(--glass-rt-bg)"
  [MISSING] (:root[data-reduce-transparency]:not([data-reduce-transparency="false"]), :root[data-tinted-chrome="true"]) --glass-backdrop: specimen="none"
  [MISSING] (:root[data-reduce-transparency]:not([data-reduce-transparency="false"]), :root[data-tinted-chrome="true"]) --glass-border: specimen="1px solid var(--glass-rt-border)"
  [MISSING] (:root[data-reduce-transparency]:not([data-reduce-transparency="false"]), :root[data-tinted-chrome="true"]) --glass-inner-highlight: specimen="none"
  [MISSING] (:root[data-reduce-transparency]:not([data-reduce-transparency="false"]), :root[data-tinted-chrome="true"]) --border-glass: specimen="var(--glass-rt-border)"
  [MISSING] (:root[data-reduce-transparency]:not([data-reduce-transparency="false"]), :root[data-tinted-chrome="true"]) --bg-scrim: specimen="var(--glass-rt-scrim)"
  [MISSING] (@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]) --border-subtle: specimen="var(--glass-hc-border)"
  [MISSING] (@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]) --border-control: specimen="var(--glass-hc-border)"
  [MISSING] (@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]) --border-glass: specimen="var(--glass-hc-border)"
  [MISSING] (@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]) --text-secondary: specimen="var(--text-primary)"
  [MISSING] (@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]) --focus-ring: specimen="var(--focus-ring-hc)"
  [MISSING] (:root[data-contrast="more"]) --glass-bg: specimen="var(--glass-hc-bg)"
  [MISSING] (:root[data-contrast="more"]) --glass-backdrop: specimen="none"
  [MISSING] (:root[data-contrast="more"]) --glass-border: specimen="2px solid var(--glass-hc-border)"
  [MISSING] (:root[data-contrast="more"]) --glass-inner-highlight: specimen="none"
  [MISSING] (:root[data-contrast="more"]) --border-subtle: specimen="var(--glass-hc-border)"
  [MISSING] (:root[data-contrast="more"]) --border-control: specimen="var(--glass-hc-border)"
  [MISSING] (:root[data-contrast="more"]) --border-glass: specimen="var(--glass-hc-border)"
  [MISSING] (:root[data-contrast="more"]) --text-secondary: specimen="var(--text-primary)"
  [MISSING] (:root[data-contrast="more"]) --focus-ring: specimen="var(--focus-ring-hc)"
Value differences (tokens.json vs hand-written specimen): 15
  [DIFF] (:root, [data-theme="light"]) --border-glass: generated="rgba(147, 115, 209, 0.22)" vs specimen="rgba(147, 115, 209, 0.24)"
  [DIFF] (:root, [data-theme="light"]) --hl-yellow: generated="rgba(252, 232, 122, 0.48)" vs specimen="rgba(252, 232, 122, 0.56)"
  [DIFF] (:root, [data-theme="light"]) --hl-lavender: generated="rgba(203, 182, 247, 0.48)" vs specimen="rgba(203, 182, 247, 0.54)"
  [DIFF] (:root, [data-theme="light"]) --hl-mint: generated="rgba(155, 234, 200, 0.48)" vs specimen="rgba(155, 234, 200, 0.52)"
  [DIFF] (:root, [data-theme="light"]) --hl-sky: generated="rgba(158, 213, 250, 0.48)" vs specimen="rgba(158, 213, 250, 0.52)"
  [DIFF] (:root, [data-theme="light"]) --hl-peach: generated="rgba(251, 193, 153, 0.48)" vs specimen="rgba(251, 193, 153, 0.52)"
  [DIFF] (:root, [data-theme="light"]) --hl-rose: generated="rgba(248, 179, 204, 0.48)" vs specimen="rgba(248, 179, 204, 0.52)"
  [DIFF] ([data-theme="dark"]) --border-glass: generated="rgba(188, 165, 242, 0.18)" vs specimen="rgba(188, 165, 242, 0.20)"
  [DIFF] ([data-paper="dark"], [data-paper="oled"]) --hl-yellow: generated="rgba(201, 165, 34, 0.42)" vs specimen="rgba(201, 165, 34, 0.44)"
  [DIFF] ([data-paper="dark"], [data-paper="oled"]) --hl-lavender: generated="rgba(142, 111, 212, 0.42)" vs specimen="rgba(142, 111, 212, 0.46)"
  [DIFF] ([data-paper="dark"], [data-paper="oled"]) --hl-mint: generated="rgba(51, 166, 120, 0.42)" vs specimen="rgba(51, 166, 120, 0.44)"
  [DIFF] ([data-paper="dark"], [data-paper="oled"]) --hl-sky: generated="rgba(57, 143, 209, 0.42)" vs specimen="rgba(57, 143, 209, 0.44)"
  [DIFF] ([data-paper="dark"], [data-paper="oled"]) --hl-peach: generated="rgba(204, 114, 65, 0.42)" vs specimen="rgba(204, 114, 65, 0.44)"
  [DIFF] ([data-paper="dark"], [data-paper="oled"]) --hl-rose: generated="rgba(196, 88, 129, 0.42)" vs specimen="rgba(196, 88, 129, 0.44)"
  [DIFF] (@media (prefers-contrast: more) :: :root, [data-theme="light"], [data-theme="dark"]) --glass-border: generated="1.5px solid var(--glass-hc-border)" vs specimen="2px solid var(--glass-hc-border)"
Additional declarations in generated (system dark media query, font weights, tracking): 77
```

### After (`866030e`)

```text
=== Token Generator vs docs/design/specimen/tokens.css ===
Missing in generated: 0
Value differences (tokens.json vs hand-written specimen): 0
Additional declarations in generated (system dark media query, font weights, tracking): 79
```

*(The 79 intentional extra declarations in generated CSS are the 77 from `B0` — `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) { ... } }`, `--font-weight-*`, and `--text-*-weight` / `--text-*-ls` — plus `--glass-rt-scrim` and `--focus-ring-hc` inside the system-dark `@media` block.)*

---

## 5. Commands & Tests Run

| Command | Result |
|---|---|
| `. .\scripts\env.ps1; npm ci` | `added 602 packages in 2m` (exit `0`) |
| `. .\scripts\env.ps1; npm run tokens` | `Wrote src/design/tokens.css and src/design/tokens.ts.` (exit `0`) |
| `. .\scripts\env.ps1; npm run tokens -- --compare-specimen` | `Missing in generated: 0`, `Value differences: 0` (exit `0`) |
| `. .\scripts\env.ps1; npm run tokens:check` | `Token files match docs/design/tokens.json.` + `SUMMARY: 294/294 checks PASSED, 0 FAILED` (exit `0`) |
| `. .\scripts\env.ps1; npx vitest run scripts/tokens.test.ts` | `8 passed (8)` (exit `0`) |
| `. .\scripts\env.ps1; npm run test:coverage` | `12 passed (12)` files, `55 passed (55)` tests, `100%` line coverage across `src/` (exit `0`) |
| `. .\scripts\env.ps1; $env:E2E_WORKERS = '2'; npm run ci` | **ALL 9 STAGES PASSED** in **`177.06s`** (wall-clock `3m03s`, exit `0`) |

### Tail of Green `npm run ci` (Wall-Clock: `3m03s` / `177.06s`)

```text
  4 skipped
  25 passed (58.6s)
<<< [7/9] e2e passed in 65.00s
         projects: webkit-landscape: 6 ran, 2 skipped · webkit-portrait: 6 ran, 2 skipped · chromium-landscape: 8 ran, 0 skipped · webkit-pro13: 1 ran, 0 skipped · webkit-1024: 1 ran, 0 skipped · webkit-split: 1 ran, 0 skipped · webkit-slim: 1 ran, 0 skipped · chromium-desktop: 1 ran, 0 skipped

>>> [8/9] check:deps — Licences, singletons & exclusions

> notenoughnotes@0.1.0 check:deps
> node scripts/check-deps.ts

check:deps passed (599 packages verified, 105 runtime; singletons: yjs@13.6.33, prosemirror-model@1.25.13, prosemirror-state@1.4.4, prosemirror-view@1.44.1, prosemirror-transform@1.12.8).
<<< [8/9] check:deps passed in 6.67s

>>> [9/9] audit — Security vulnerability audit

> notenoughnotes@0.1.0 audit
> node scripts/audit.ts

Running production vulnerability gate (`npm audit --audit-level=high --omit=dev`)...
found 0 vulnerabilities

Running informational full audit (`npm audit`)...
...
4 moderate severity vulnerabilities
<<< [9/9] audit passed in 4.00s

==================================================================================
NotEnoughNotes CI Summary
==================================================================================
  [1/9] format:check   PASS     4.32s  Prettier format check
  [2/9] lint           PASS    57.33s  ESLint (max warnings 0 + boundaries)
  [3/9] typecheck      PASS     5.72s  TypeScript (4 isolated projects)
  [4/9] tokens:check   PASS     0.73s  Design tokens & WCAG contrast audit
  [5/9] test:coverage  PASS     4.56s  Vitest unit tests & coverage thresholds
         projects: node: 52 ran, 0 skipped · jsdom: 3 ran, 0 skipped
  [6/9] build          PASS    28.72s  Production build, dist hygiene & bundle budgets
  [7/9] e2e            PASS    65.00s  E2E build & Playwright (8 WebKit/Chromium projects)
         projects: webkit-landscape: 6 ran, 2 skipped · webkit-portrait: 6 ran, 2 skipped · chromium-landscape: 8 ran, 0 skipped · webkit-pro13: 1 ran, 0 skipped · webkit-1024: 1 ran, 0 skipped · webkit-split: 1 ran, 0 skipped · webkit-slim: 1 ran, 0 skipped · chromium-desktop: 1 ran, 0 skipped
  [8/9] check:deps     PASS     6.67s  Licences, singletons & exclusions
  [9/9] audit          PASS     4.00s  Security vulnerability audit
----------------------------------------------------------------------------------
  Result: ALL STAGES PASSED · Total duration: 177.06s
==================================================================================
```

---

## 6. Decisions, Deviations & Open Issues

1. **Coordinator-approved `tokens.json` design-token fix (`msg_61dc4c3583ec`, provenance: D2f specimen):**
   - `D2f` had added `badgeBg` and `badgeText` only to `paper.white` and `paper.dark` in `docs/design/tokens.json`, leaving `PAPER_TOKENS` with 14 keys on `white`/`dark` and 12 keys on `ivory`/`lavenderMist`/`oled`. Per coordinator ruling, added `{paper.white.badgeBg}` / `{paper.white.badgeText}` to `ivory` and `lavenderMist` and `{paper.dark.badgeBg}` / `{paper.dark.badgeText}` to `oled` (after confirming identical specimen values across those scopes) so every paper in `PAPER_TOKENS` exposes the same 14 keys.
2. **Cold-cache `jsdom` fork startup observation on heavily loaded Windows host (no config files modified):**
   - On the very first `vitest run --coverage` right after `npm ci` while sibling worktrees were saturating CPU and Windows Defender was cold-scanning `node_modules/jsdom`, Vitest's internal 60 s `waitForStart` IPC timer (`[vitest-pool-runner]: Timeout waiting for worker to respond`) timed out starting the `jsdom` worker for `src/app/App.test.tsx`. Once `node_modules/jsdom` had been scanned, both standalone `npm run test:coverage` (`55/55` tests) and full `npm run ci` (`4.56s` for Stage 5, `177.06s` total) passed cleanly. No changes were made to `vitest.config.ts` (outside `B0t` allowed paths).
3. **Open issues:** None. `U1` is unblocked.
