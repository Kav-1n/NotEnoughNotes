VERDICT: FIX NEEDED

# U1 review (reviewer run 2026-12-07, commit under review `bef6b17`, base `9119395`)

Reviewer: independent model. Scope: U1 spec, amendments A1–A8, A9. Four major defects, all in focus and ARIA behaviour that the author's own tests do not exercise. The visual and geometric work is solid: R10 is clean, the D2f rows match, CI is green.

## 1. `npm run ci`

All 9 stages passed, exit 0, wall-clock **14 min 10 s** (849.6 s reported by the script) on a loaded shared machine, with `E2E_WORKERS=2 E2E_PORT=5880`.

```
[1/9] format:check PASS 2.78s     [2/9] lint PASS 88.11s        [3/9] typecheck PASS 8.67s
[4/9] tokens:check PASS 1.23s     [5/9] test:coverage PASS 54.99s (node 90 ran, jsdom 41 ran)
[6/9] build PASS 63.05s (initial JS 98.8 KB gz of 200 KB; precache 4.15 MB)
[7/9] e2e PASS 604.33s (78 passed, 4 skipped)   [8/9] check:deps PASS 22.05s   [9/9] audit PASS 4.39s
Result: ALL STAGES PASSED · Total duration: 849.63s
```

Note: the e2e stage took 604 s, and `playwright.config.ts` has `globalTimeout: 600_000`. It passed only because Playwright counts the run, not the build. On a loaded machine this suite sits at the limit; see issue 9.

## 2. Probe table

| Property | Probe | Expected | Actual | |
|---|---|---|---|---|
| `overflowFor` equals D2f §3 / `toolbar-rows.json` at every row min and max | Own vitest (temp file, deleted): all 18 horizontal rows × 21 slots, compared token by token, plus the corner and More lists | exact match | exact match | OK |
| Every integer width 320..1700 fits | Own width model (title 64, chip 116/190, Undo–Redo +8, separator 5, class margins) | row ≤ width | no overflow at any width, including 319, 321, 374, 413, 505, 508, 558, 560, 589, 591, 743, 745, 819, 821, 859, 861, 1023, 1025, 1180, 1365, 1367 | OK |
| Each slot placed exactly once (bar, corner or More) | same | yes | yes | OK |
| Items drop in spec order while shrinking | same | monotone | monotone except 506→507, where Highlighter leaves the bar. This is **the spec row itself** (D2f §3 `medium-507` has no Highlighter) | OK (spec quirk) |
| Below 320 | 319 and 280 | first row | first row | OK |
| `largeText` | override | title in More, icon sync | yes | OK |
| Missing items pruned, separators pruned | no `previous` or `undo` | no orphan separators | clean | OK |
| Dock rows (vertical) 409…768 | dump | 7 rows | match | OK |
| R10 geometry, own sweep | Own Playwright (chromium-landscape): 12 widths (320, 375, 414, 506, 507, 590, 744×1133, 820, 834, 1024, 1180, 1366) × light/dark × 10 fixtures (toolbar synced and reconnect, overlays sheet, menu, dialog, popover, status cant-save, storage-full, update-ready, primitives). Own `getBoundingClientRect` over button, a[href], input, role=menuitem/radio/tab/switch/slider and so on; checks ≥44×44, 20 pt edge band, top-left 72×44, horizontal overflow | zero findings | **zero findings** | OK |
| Gate measures real boxes | Read `e2e/support/geometry.ts` | real rects, not `[data-hit]` | real `getBoundingClientRect` over a selector. It exempts elements it classes as "clipped" from the edge-band and 72×44 checks, and `[role=slider/option/link]` and `contenteditable` are not in its selector (nit) | OK |
| axe (wcag2a/2aa/21a/21aa/22aa) | Own: 10 fixtures × 375/600/820/1366 × light/dark (chromium) | 0 violations | **0 on all fixtures at rest** | OK |
| axe with the More menu open | Own, same widths and themes | 0 | **`aria-required-children` on `._menu_*` in every case (8/8)** | **DEFECT (issue 4)** |
| One `main`, one h1, exactly one polite/status live region | Own DOM count on every fixture | 1 / 1 / 1 | OK everywhere | OK |
| Overlay focus in, Escape closes and returns to the invoker | Own: More at 375/600/820/1366 | focus returns to More | yes | OK |
| Overlay re-render stability | Own jsdom: Sheet open with the second button focused, parent re-render with an inline `onClose` | focus unchanged | **focus jumps to the first focusable (close button)** | **DEFECT (issue 1)** |
| Stack order Sheet + Dialog after re-render; `closeTopOverlay()` | Own jsdom | Dialog closes first | OK here (both re-register in tree order) but the same fragility exists | OK / see 1 |
| Settings over inert base keeps base mounted | Own jsdom with registered library and settings screens plus mount counter | base mounted once | **library unmounted and remounted (mounts 1→2, unmounts 1)** | **DEFECT (issue 2)** |
| Roving tabindex with the sync slot | Own DOM at 375/600/820/1366 | one tab stop per toolbar, on the first item | at 600 **two tab stops** (sync button tabindex 0 and More 0); at 375 the single stop is "More options", not Back | **DEFECT (issue 3)** |
| Production bundle has no gallery or `__nen` | grep `dist/` | none | none (`dist-e2e` has `__nen`, as intended) | OK |
| Boundary imports | grep `src/ui|app|platform` | none forbidden | zero storage/model/sync/engine/ink/features/@capacitor imports. `zustand` only in `src/app`. `src/ui` imports only react and lucide-react. Raw colours: none. `git diff -- src/design`: empty | OK |
| Allowed paths | `git diff --stat` | no `src/app/editor/`, no package.json, token or config edits | OK (`vitest.config.ts` +1 line to exclude the gallery, which is justified) | OK |
| A9 | Read `EditorChrome.tsx` and `toolbar.test.tsx:683` | corner Add Page only when `addPageItem !== undefined \|\| onAddPage !== undefined`; indicator area kept | logic matches. The test covers three cases: neither (no button, indicator kept), `onAddPage` only, item only. R10 gate green in CI | OK |
| `noLiterals` scanner reach | Own node probe | catches multi-line JSX text, `alt`, `aria-label={'…'}` | **catches none of the three** | see §6 |

## 3. `overflowFor` table (D2f §3 against actual)

Compared programmatically against `docs/design/toolbar-rows.json` and by eye against `docs/notes/D2f.md` §3. All rows match, including order, separators, the 8 pt Undo–Redo gap (`gap:true` from 414), Page pill and Add page placement, and sync presentation.

| Width | Row | Bar (abridged) | Sync | Corner | |
|---|---|---|---|---|---|
| 320–374 | compact-320 | Back Pen Eraser Lasso Undo More | moreBadge | pagePill | OK |
| 375–413 | compact-375 | Back Pen Hl Eraser Lasso Undo More | moreBadge | pagePill | OK |
| 414–506 | compact-414 | … Undo ⟂8 Redo More | moreBadge | pagePill | OK |
| 507–523 | medium-507 | Back Sync Pen Eraser Lasso \| Undo Redo More | icon | pagePill | OK |
| 524–572 | medium-524 | Back Sync \| Pen Hl Eraser Lasso \| Undo Redo More | icon | pagePill | OK |
| 573–616 | medium-573 | + previousTool | icon | pagePill | OK |
| 617–660 | medium-617 | + Shapes | icon | pagePill | OK |
| 661–704 | medium-661 | + Preset1 | icon | pagePill | OK |
| 705–743 | medium-705 | … | icon | pagePill | OK |
| 744–911 | regular-776 (three-island) | L:Back Sync, C: Pen…Shapes \| prev Preset1 Preset2 \| Undo Redo, R: Record More | icon | pagePill + addPage | OK |
| 912–955 | regular-912 | L:Back Title Sync | chipShort | pagePill + addPage | OK |
| 956–999 | regular-956 | + Text | chipShort | pagePill + addPage | OK |
| 1000–1043 | row-1000 | + Preset3 | chipShort | pagePill + addPage | OK |
| 1044–1087 | expanded-1044 | + Image | chipShort | pagePill + addPage | OK |
| 1088–1179 | expanded-1088 | R: Record Add page More | chipShort | pagePill | OK |
| 1180–1365 | expanded-1180 | R: Record Add page Share Focus More | chipShort | pagePill | OK |
| ≥1366 | wide-1366 | all 21 slots placed, More empty | chipFull | pagePill | OK |

Slot width model: 236/277/325/354/428 px at 1180/1365/…/1700 (deterministic formula). The sum at 1180 is 1176 ≤ 1180.

## 4. Issues, most severe first

### 1. MAJOR: any parent re-render while a Sheet, Popover, Dialog or ContextMenu is open resets focus to the first control
`src/ui/overlays/OverlayHost.tsx:49-98`. The `useOverlayBehavior` effect depends on `onClose` (line 98). Callers pass a fresh inline closure each render (`EditorChrome.tsx:533`, the `MoreMenu` pass-through). Each re-render therefore runs the cleanup (unregister, refocus the invoker) and the setup (re-register at the top of the stack, focus the first focusable).
- **Proof:** jsdom probe. Sheet open, focus on the 2nd button, parent state bump: `document.activeElement` becomes the first control (close button).
- **Impact:**
  - In the More sheet, adjusting the zoom stepper or a sync-state change moves focus away mid-interaction. VoiceOver and keyboard users are thrown to the top.
  - Registration order can also change if only one of two stacked overlays re-renders, so Escape or `closeTopOverlay()` can close the wrong one. The probe showed correct order only because both re-registered in tree order.
- **Fix:** keep `onClose` in a ref (`onCloseRef.current = onClose`, call via the ref) and drop it from the deps. Add a test: re-render with a new `onClose` and assert focus and stack order are unchanged.

### 2. MAJOR: opening Settings unmounts and remounts the base screen
`src/app/App.tsx:117-131`. The outlet changes from a bare `renderScreen(route)` element to a fragment containing `<div inert>{renderScreen(baseRoute)}</div>`. React sees a different element type at the same position and remounts the base.
- **Proof:** probe with a registered library screen and a mount counter: mounts 1→2, unmounts 1 when navigating to `#/settings/general`.
- **Impact:** the editor or library loses local state, scroll position and any canvas on every Settings open or close. This breaks the spec's "Settings over an inert base" intent.
- **Fix:** always render the same structure. Put the base in a stable wrapper `<div inert={settingsOpen}>` and the settings layer as a keyed sibling that appears only when open. Add a test with a mount counter.

### 3. MAJOR: roving tabindex broken by the sync slot and the keyboard index mismatches
`ToolbarCapsule.tsx:195-221, 243-249`. The `syncSlot` button (`SyncStatusIndicator`, a plain `<button>`, tabindex 0) is inside `role="toolbar"` but outside the roving item counter. The arrow handler queries every `button:not([disabled])`, including the sync button, and stores that index as `activeIndex`, which counts items only.
- **Probe, 600 pt:**
  - Two Tab stops (sync 0, More 0) and every other tool at -1.
  - The first tool (Back) has tabindex -1, so Tab skips it.
  - By code reading (not probed): ArrowRight onto or past the sync button stores a button-list index that does not match the item index, so the wrong item can hold tabindex 0.
- **Probe, 375 pt:** the single stop is "More options", not the first item.
- **Fix:**
  - Give the sync slot the roving tabindex (render prop receives `tabIndex`), or exclude it from the key handler.
  - Use one index space: assign roving positions in DOM order and drive the key handler from `[data-roving-item]`.
  - Test: tab stop count is exactly 1 and arrows traverse everything at 507–743 with a sync fill.

### 4. MAJOR: the More menu fails axe `aria-required-children`
`ContextMenu.tsx:90,134`. `role="menu"` contains `bottomSlot`, the zoom `Stepper` with plain buttons. That is not a valid child of `menu`. The same violation appeared 8 of 8 times in my axe runs (375, 600, 820 and 1366 pt, both themes). The author's axe gate never opens More, so CI is green. A real WCAG A rule, in the control every compact user opens.
- **Fix:** render `bottomSlot` outside the `role="menu"` element, as a sibling in the same sheet or popover container. Add an axe run with More open at 375 and 820 pt in both themes to `u1-a11y-and-shell.spec.ts`.
- Also in `ContextMenu.tsx`: all menu items are tabbable, whereas the menu pattern is roving tabindex. Arrow keys work; the Tab order is longer than needed.

### 5. MINOR: `noLiterals` scanner has blind spots
`src/ui/strings/noLiterals.test.ts:15,29`. Own probe: it misses multi-line JSX text (the format Prettier produces for long text), `alt="…"`, and `aria-label={'…'}`. It also misses string literals in object properties (for example `shortcut: '⌘F'` at `MoreMenu.tsx:130`, a catalog-less literal). Comment stripping `//[^\n]*` can also eat the rest of a line that contains `https://`.
- **Fix:** see §6, the proposed lint rule.

### 6. MINOR: `isTouchBlockedByPalmGuard` blocks events with `pointerType === undefined` while the pen is active
`src/ui/a11y/palmGuard.ts`. Keyboard-generated clicks in WebKit can lack a pointer type and would be blocked while the pen is down. Narrow the check to `pointerType === 'touch'`. (unverified on a real iPad)

### 7. MINOR: smaller items
- `StatusHost`: the Can't save banner's Export button calls `handlers.onExportNotebook?.()`, a silent no-op until B2w sets the handler. Make it disabled-with-reason or hide it until the handler exists (B1b rule: no dead controls).
- `FillErrorBoundary` in `src/app/slots/index.tsx` stays dead after one throw even if a fill is re-registered under the same id.
- FocusPuck: `suppressClickRef` can swallow the next keyboard Enter after a drag or `pointercancel` when no click follows (read only, not probed).
- MoreMenu groups Record and Focus under "Page". This is a design choice; the doc is silent. Fine, but note it.
- `src/app/gallery/GalleryScreen.tsx` imports their own module through `@/app/...` instead of relative paths (style).
- Geometry gate selector omits `[role=slider|option|link]` and `[contenteditable]` (nit).

### 8. NIT: tests
- `toolbar.test.tsx:91-114` checks roving for only Pen and Highlighter. That is why issue 3 passed.
- `overlays.test.tsx` has no re-render case (issue 1). `shell.test.tsx` has no mount-count case (issue 2).

### 9. NIT: CI e2e duration
604 s against `globalTimeout` 600 s on a loaded machine. Raise `globalTimeout` (for example 1_200_000) or shard, otherwise CI will go flaky under load.

## 5. Deliverables and acceptance

Every deliverable area (§1–§15, amendment 3 slots) has code and tests in the tree, spot-checked rather than line-by-line audited. The numbers I could check match the note: 98.8 KB gz initial JS, e2e counts (webkit-landscape 22 ran, 2 skipped; chromium-landscape 24 ran), 18 horizontal and 7 vertical rows. Allowed-path discipline holds.
- **Partly done:** the spec's accessibility lines "roving tabindex in each toolbar" (issue 3) and "overlay focus stays put" (issue 1); More axe-clean (issue 4); Settings over inert base (issue 2).
- **Missing:** none outright.
- **A1–A8:** A1 (`app.overlay` slot rendered once inside OverlayHost after StatusHost), A3 (More badge name only for reconnect or error), A4 (`syncSlot` render prop, 507+), A5 (anchorRect, long-press, contextmenu, Shift+F10), A7 (dock drag threshold 24, four zones) are implemented as written. A6 and A8 read as correct but were not exercised by my own probes (see §8).
- **A9:** done, see the probe table.

Views on the author's note:
- **29 added string keys:** acceptable. They are owned by the right blocks and used. Keep the parity test.
- **No new tokens:** confirmed (`git diff -- src/design` empty, raw colours none).
- **Canvas share table:** plausible, measured by the gate, which uses honest union area.

## 6. View on `nen/no-inline-ui-literals`

**Add it later, not now.** It is not redundant, but it is not urgent either.
- The test-based scanner already enforces the contract today and runs in CI.
- Own probe: it misses multi-line JSX text, `alt`, `aria-label={'…'}`, and object-property literals such as `shortcut: '⌘F'`.
- An AST rule (`JSXText` with letters; `JSXAttribute` on `aria-label|aria-description|title|placeholder|alt`; `Literal` or `TemplateLiteral` inside `JSXExpressionContainer`) is exact, gives editor-time feedback, and can be scoped to `src/features/*/ui/**`, which the test does not scan.
- It needs an allowlist for symbols (`+`, `−`, `⌘`) and for CSS class strings.
- Keep `noLiterals.test.ts` for the raw-colour check.
- Do it with B1b or whichever task first adds `src/features/*/ui`, so the rule has a second consumer.

## 7. Checked and fine

- All 9 CI stages. R10 gate green and independently reproduced. D2f rows exact at every integer width.
- Axe at rest on all gallery fixtures, both themes, four widths. One `main`, one h1, one live region.
- Overlay Escape and focus return to the invoker (More). `closeTopOverlay()` returns the right boolean in the author's tests and in my probe.
- Router: `history.state.index`, garbage and unknown routes normalised to `#/` with `replaceState`, `dispose()` clears listeners, gallery only with `allowGallery`.
- Boundary imports, raw colours, tokens untouched, production bundle clean.
- A9 logic and test.

## 8. Unverified or not exercised by me

- Real iPad: visualViewport and keyboard behaviour, pen palm-guard timing, WebKit reduced-transparency and file-input cancel (the sandbox has no Mac).
- Reviewed by reading only; I ran no own probe: slots (ordering, throwing fill, StrictMode), toasts (FIFO, 8 s action minimum, pause on hover), router fast-check round-trip, `t()` param typing, FocusPuck (A6) snap and long-press, dock drag (A7), A5 click suppression, A8 extra More rows at ≥1366, platform web bridge contract. The author's unit and e2e tests for these passed in CI.
- The 200% root-font and display-preference e2e tests passed in CI; I did not repeat them.
- Probes ran in chromium-landscape only; WebKit is covered by the author's CI runs.
- I did not compare screenshots with `docs/design/shots/D2-*.png`.
- I did not read every CSS module and every unit test line by line.

## 9. Fix order

1. Issue 1 (stabilise `onClose` in `useOverlayBehavior`) plus a re-render test.
2. Issue 2 (stable outlet structure) plus a mount-count test.
3. Issue 3 (single roving index space including the sync slot) plus a tab-stop test.
4. Issue 4 (`bottomSlot` outside `role="menu"`) plus an axe-with-More-open e2e at 375 and 820 pt.
5. Issues 5–9 as time allows.

