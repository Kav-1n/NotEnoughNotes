# R3 — iPad UX conventions, gestures and Apple Pencil interaction design

Read `docs/task-specs/_research-common.md` first; it applies in full. UI/UX is the user's highest priority: this
document feeds the design system, the gesture system and the onboarding tutorial.

**Deliverable:** `docs/research/ipad-ux-gestures.md` · **Note:** `docs/notes/R3.md`

The user's required gestures: two-finger tap = undo, three-finger tap = redo, pinch = zoom, two-finger drag = pan,
plus quick gestures for switching tools, erasing, selecting and page navigation, Apple Pencil gestures on compatible
hardware, external keyboard shortcuts, a gesture customization menu and a first-time tutorial. They must not
interfere with handwriting or with iPadOS system gestures.

## Sections
1. **iPadOS 26/27 design language** (Liquid Glass): materials, toolbars, sidebars, menus, sheets, popovers, tab bars;
   what to borrow so the app feels at home on iPad while staying visually original.
2. **iPad HIG essentials:** size classes and Split View / Slide Over / Stage Manager widths, safe areas, 44 pt
   targets, pointer (trackpad) support, keyboard shortcut discoverability (hold ⌘), context menus, drag and drop.
3. **Apple Pencil interaction guidelines:** double-tap (respect the user's system preference: switch to eraser /
   last tool / show palette / off), squeeze (Pencil Pro), barrel roll, hover previews (M2+ iPads), Pencil Pro haptics,
   Scribble, palm rejection expectations; which Pencil models and iPads support what (table).
4. **Gesture inventory across top note apps** (table: gesture → action → apps) and **conflict analysis with iPadOS
   system gestures**: 3-finger swipe undo/redo, 3-finger pinch copy/paste, 3-finger tap shortcut bar (when exactly do
   these fire? only in text contexts?), 4/5-finger multitasking, edge swipes (Home, Control Center, notifications,
   Stage Manager), Pencil corner swipes (screenshot / Quick Note). Recommend a safe default gesture set and timing
   thresholds (max tap duration, movement slop, finger-count debounce) that avoid misfires while writing, with sources.
5. **Toolbar patterns that maximize writing space:** floating/dockable toolbars, collapsible and minimal modes, radial
   menus, tool presets/favorites, colour strips — examples from Procreate, Concepts, Goodnotes, Notability, Apple Notes
   (PKToolPicker incl. iOS 18 custom items), Freeform. What works one-handed and with the Pencil hand.
6. **Onboarding for gesture-heavy apps:** interactive tutorials, practice canvases, progressive disclosure,
   re-discoverability (gesture cheat sheet), measured best practices.
7. **Accessibility for pen apps:** VoiceOver on canvases, reduced motion, Dynamic Type, left-handed layouts,
   colour-blind-safe pen palettes, contrast. Compute WCAG contrast for `#9373D1` and `#BCA5F2` against `#F8F7FC`,
   `#FFFFFF`, `#222129` and `#191820` and say which pairings pass AA for text/UI.
8. **Motion and microinteractions:** spring curves, durations, iPad conventions, haptics availability (iPad has no
   Taptic Engine; Pencil Pro does), reduced-motion fallbacks.
