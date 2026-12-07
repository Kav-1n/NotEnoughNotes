# Screen 10 — Onboarding (Welcome Notebook, Tips & Install Coach Mark)

*Routes / Presentation: `#/n/welcome` (seeded deterministic Welcome Notebook, `ADR-0003 §1`); non-modal `ToastPill` tips (`ONB-2`); non-modal Safari tab Install Coach Mark card*  
*PRD IDs: `ONB-1`, `ONB-2`, `SET-2`, `APP-1`*  
*Mockup: [`../mockups/onboarding.html`](../mockups/onboarding.html)*

---

## 1. Design Philosophy (Zero Carousels, Zero Traps)

Per `R3 §6` and `ONB-1`, NotEnoughNotes **never** shows upfront marketing swipe decks or blocking modal tours. Clean first launch opens directly onto a real, editable ruled notebook (**"Welcome to NotEnoughNotes"**) so the user's Apple Pencil works on the very first second, with an always-visible **`Skip & Start Writing`** button (`44×44+ pt`) pinned top-right.

---

## 2. Interactive Welcome Notebook (`ONB-1`)

- **Masthead on Page 1:** Compact brand lockup (**NotEnoughNotes** + muted **Made by Kav1n**), subtitle *"Learn five quiet shortcuts right on this page—or skip anytime."*
- **Always-Visible Exit & Progress:**
  - Floating top-right pill (`top: 20 pt, right: 20 pt`, clearing `72×44` and `20 pt` edges): progress pill (`"3 of 5 done"`) + **`Skip & Start Writing`** (`accent.solid` pill button, `height: 44 pt`).
- **Five Live Interactive Exercises on Real Paper** (each inside a subtle dashed zone with live `status.success` checkmark on completion AND a single-pointer/keyboard button equivalent for WCAG SC 2.5.1 parity):
  1. **Write your name** — blank ruled signature line (`✓ Done` lights up on first stroke; auto-detects Pencil vs finger; offers quiet 1-tap `Right / Left-handed` toggle!).
  2. **Undo & Redo** — pre-drawn lavender squiggle; prompt *"2-finger tap to Undo, 3-finger tap to Redo — or tap Undo above."*
  3. **Scribble to erase** — handwritten `"typooo"` word; prompt *"Scratch back and forth over the typo with your pen — no tool switch needed."*
  4. **Draw & hold a circle** — dashed ring guide; prompt *"Draw a rough circle and pause briefly to snap it clean."*
  5. **Pinch to zoom** — miniature `"Secret note: Made by Kav1n · 100% free & offline"` text inside a tiny frame; prompt *"Pinch open (or press ⌘+) to read the hidden note."*
- **Re-openable Anytime:** Available forever under **Settings → Help → Reopen Welcome Notebook** (`SET-2`).

---

## 3. Contextual One-Time Tip Pills (`ONB-2`)

- **Trigger Examples:** Tapping toolbar Undo 3× → *"Tip: 2-finger tap anywhere to Undo"*; switching to Eraser 4× → *"Tip: Scribble over ink with any pen to erase"*; first hardware keyboard keypress → *"Tip: Press ⌘/ anytime for keyboard shortcuts"*.
- **Appearance:** Compact `ToastPill` (`bottom: 24 pt`, Lavender Glass, `sparkles` icon, text, `44×44` dismiss `×`).
- **Strict Non-Interruption Invariant:** Tips **never** appear between `pointerdown` and `pointerup`, while audio is recording, or in Focus Mode. Permanently disableable in Settings → General.

---

## 4. Safari Tab "Add to Home Screen" Coach Mark (`SET-2`, `APP-1`)

Shown **only** when running inside a regular iPad Safari browser tab (hidden automatically once `display-mode: standalone` is active):
- **Presentation:** Calm, non-modal floating Lavender Glass card (`width: min(440px, calc(100vw - 40px))`, anchored top-right below Safari's Share button in portrait/landscape, or bottom card on compact, zero blocking scrim).
- **Plain-Language "Why It Matters":**
  - Title: **"Add NotEnoughNotes to your Home Screen"**
  - Two honest reasons:
    1. **Storage protection:** iPadOS protects Home Screen web apps from Safari's 7-day automatic storage cleanup.
    2. **Full-screen writing:** Removes browser bars for maximum paper space and clean `⌘N` / `⌘F` shortcuts.
  - **2 Visual Steps:**
    - `1.` Tap Safari's **Share** (`share`) button in the toolbar
    - `2.` Choose **"Add to Home Screen"** (`plus` in rounded square)
- **Actions (`44×44+`):** **`Remind later`**, **`Don't show again`**, and `×` close button.
