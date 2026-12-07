# Screen 12 — Keyboard Shortcuts (`⌘/`), Help & Cold-Boot Splash

*Presentation: Centered `ShortcutOverlay` modal (`⌘/`); Full-screen themed Splash (`APP-1`)*  
*PRD IDs: `GEST-4`, `APP-1`, PRD §6.3, PRD §8*  
*Mockups: [`../mockups/shortcuts.html`](../mockups/shortcuts.html), [`../mockups/splash.html`](../mockups/splash.html)*

---

## 1. Keyboard Shortcuts & Gesture Help Sheet (`⌘/`, `GEST-4`)

### 1.1 Anatomy & Responsive Reflow
- **Trigger:** `⌘/` from any screen, **Library overflow (`…`) → Gestures & shortcuts**, **Editor More → Gestures & shortcuts**, or **Settings → Help** (`D3 14`).
- **Dimensions:** Centered Lavender Glass / elevated modal (`width: min(720px, calc(100vw - 40px))`, `max-height: calc(100vh - 88px)`, `radius.xl`, `shadow.lg`).
- **Header:**
  - Title *"Gestures & shortcuts"* + `SegmentedControl` (**Keyboard** · **Touch & Pencil**) + `44×44` Close (`x`) button.
  - Instant `SearchField` (`min-height: 44px` input, *"Filter shortcuts…"*) directly below header; matching rows highlight smoothly while non-matching categories collapse.
- **2-Column Grid at `regular+` (`≥ 744 pt`), 1-Column Stack at `compact`/`medium`:**
  1. **Tools:** `P` Pen · `H` Highlighter · `E` Eraser · `L` Lasso · `S` Shapes · `T` Text
  2. **Size & Presets:** `[` / `]` Width down/up · `1`–`9` Favorite presets · `X` Switch back to previous tool · `R` Open radial palette
  3. **History & Clipboard:** `⌘Z` Undo · `⇧⌘Z` Redo · `⌘X`/`C`/`V`/`D` Cut/Copy/Paste/Duplicate · `Backspace` Delete
  4. **Zoom & Pages:** `⌘+` / `⌘-` / `⌘0` Zoom / Fit · `PageUp`/`PageDown` (`⌥↑`/`⌥↓`) Prev/Next page · Hold `Space` Pan
  5. **Search & Chrome:** `⌘F` Find · `⌘G`/`⇧⌘G` Next/Prev match · `⌘.` Focus Mode · `⌘N` New notebook · `⌘\` Toggle Sidebar · `⌘/` This Sheet
  6. **Text Formatting (focused text box):** `⌘B` Bold · `⌘I` Italic · `⌘U` Underline
- **Footer Note:** Calm footnote in `text.tertiary`: *"Bare letter/digit keys pause automatically inside text fields. iPadOS reserves ⌘W, ⌘T, ⌘Q, and ⌘H."*

---

## 2. Cold-Boot Splash Screen (`APP-1`, PRD §8)

- **Background:** Exact app background matching active theme (`#F8F7FC` light / `#191820` dark; synced with `<meta name="theme-color">` and `manifest.webmanifest` so there is zero white flash on Dark Mode launch).
- **Centered Composition:**
  - Original **NotEnoughNotes** app icon (`88×88 pt` rounded squircle, soft `shadow.md`)
  - **"NotEnoughNotes"** in `Plus Jakarta Sans Variable` Bold (`28 pt`, `-0.025em` tracking, `text.primary`)
  - Subtle **"Made by Kav1n"** directly beneath (`14 pt`, `text.secondary`)
- **Motion & Loading Restraint:**
  - Appears immediately; if local IDB hydration finishes in `< 400 ms`, cross-fades directly into the Library or last open notebook with **zero spinner**.
  - Only if cold boot exceeds `400 ms`, a quiet `3 pt` lavender indeterminate shimmer rail fades in `24 pt` below the lockup (static `"Opening library…"` label under `prefers-reduced-motion: reduce`).
- **Accessibility:** `<main>` landmark wrapping a child `<div role="status" aria-live="polite" aria-label="Opening NotEnoughNotes">` (never `role="status"` on `<main>`, `R5`), with one `<h1>` (`NotEnoughNotes`) and zero focus traps.
