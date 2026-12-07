# U1 follow-up P5: SafetyBanner `notice` variant and three icons (2026-12-07)

You are the U1 author. Work in your own worktree `C:\Users\kav1n\orca\workspaces\NotEnoughNotes\u1-ui-shell`
(branch `Kav1n/u1-ui-shell`): commit there, never push. Today is 2026-12-07. Dev/test port 5880, `E2E_WORKERS=2`.
Run `. .\scripts\env.ps1` first in every PowerShell session.

## 0. Sync first

`git merge --no-ff Kav1n/feat-notenoughnotes-ipad-app` (at `cff9d4b` or later) before you edit anything.

## 1. Why

Wave 3 needs one generic banner that the closed `SafetyBannerVariant` union cannot express, and feature tasks may not
edit U1 files, so the variant lands now, before they start:
- B8's Resume Recording banner. components.md D2.4 already lists it: `mic-off`, warning tone, title "Recording paused
  when you left the app", body "Everything up to that point is saved.", **Resume recording** + **Dismiss**.
- B11w's `SyncBannerFill`: `quarantined` (title, body, **Retry now**) and `notebookUpdateRequired` (no action).
Both render as fills of the `editor.banner` slot; neither belongs in the global statusStore (ADR-0004 §14).

## 2. The variant (`src/ui/status/SafetyBanner.tsx`)

Add one member to `SafetyBannerVariant`:

```ts
| {
    readonly kind: 'notice';
    readonly id: string;                        // stable, e.g. 'b8.resume'; for tests and data attributes
    readonly tone: 'info' | 'warning' | 'danger';
    readonly icon: IconName;
    readonly title: string;                     // already translated by the caller
    readonly body?: string;                     // already translated by the caller
    readonly actions?: readonly [SafetyBannerNoticeAction] | readonly [SafetyBannerNoticeAction, SafetyBannerNoticeAction];
    readonly role?: 'status' | 'alert';         // default 'status'
  }
```

`export interface SafetyBannerNoticeAction { readonly label: string; readonly onPress: () => void;
readonly variant?: ButtonVariant }`. Export both new types from `src/ui/status/index.ts`.

Rules:
- The component never calls `t()` for notice content; callers pass translated strings.
- Tone reuses the existing classes and D2.4 tokens: info → `bannerInfo`, warning → `bannerWarning`, danger →
  `bannerDanger`. No new colours.
- Default action variants: the first action is `primary` (`dangerSolid` when the tone is danger), the second `ghost`.
  An explicit `variant` wins.
- `role: 'status'` (the default) behaves exactly like the existing polite variants: container `role="region"` with
  `aria-label` = title, and one polite `announce(title)` through the single live region on mount and whenever the
  title changes; a re-render with the same title does not announce again. `role: 'alert'` renders `role="alert"` and
  does not call `announce()` (as `cantSave` does). Document in the JSDoc that `'alert'` is reserved for data-loss risk.
- Attributes: `data-safety-banner="notice"` and `data-notice-id={id}`.
- Same anatomy as the other variants (D2.4): `md` icon, strong title, optional body, every action ≥ 44×44 pt,
  stacks to two rows at compact (320–506 pt) without clipping. No built-in dismiss `×`: a dismiss is just an action.
- With no actions, no empty actions container adds a gap or height (verify).
- Keep `resolveMeta`'s switch exhaustive; add a `never` check if there is none.

## 3. Icons (`src/ui/icons/Icon.tsx`)

Add three lucide-react 1.88.0 (ISC, installed; all three exports checked) icons, each as one import plus one
`ICON_MAP` entry under the matching iconography section comment:
- `crop`: `Crop` (B6 "Crop image");
- `square`: `Square` (B8 Stop recording, 06-audio);
- `pencil-line`: `PencilLine` (B3x Pencil tool; the ballpoint keeps `pencil`).

Extend `Icon.test.tsx`'s sample list and `isIconName` checks with the three names.

## 4. Tests

Unit (in `src/app/status/status.test.tsx` or a new `src/ui/status/SafetyBanner.test.tsx`, whichever matches your
conventions):
- each tone renders its class; `data-notice-id` is set;
- 0, 1 and 2 actions; default variants per tone; an explicit variant wins; `onPress` fires once per click and on
  keyboard activation;
- `role` status → region + `aria-label` + exactly one announce; same-title re-render → no new announce; title change
  → one more; `role` alert → `role="alert"` and no announce;
- axe: no violations for a notice in light and dark, with your existing axe helper.

E2E/visual: add a case to the Playwright spec you already use for banners or the gallery (no new project): a
two-action notice at 320 pt wide does not clip, and both targets are ≥ 44 pt.

## 5. Gallery and docs

- `src/app/gallery/GalleryScreen.tsx`: notice examples for info, warning (the D2.4 Resume Recording example with two
  actions) and danger, following the gallery's existing string conventions.
- `src/ui/README.md`: document the variant and when to use it instead of the fixed kinds.
- `docs/notes/U1.md`: append "Follow-up P5 (2026-12-07)": outcome, files, commands with results, decisions.

## 6. Allowed paths

`src/ui/status/**`, `src/ui/icons/Icon.tsx`, `src/ui/icons/Icon.test.tsx`, `src/app/status/status.test.tsx`,
`src/app/gallery/**`, the e2e spec you already own for banners or the gallery, `src/ui/README.md`,
`docs/notes/U1.md`. Nothing else.

## 7. Done

Full `npm run ci` green (`$env:E2E_WORKERS=2; $env:E2E_PORT=5880`). Commit on your branch, e.g.
`feat(ui): SafetyBanner notice variant; crop, square and pencil-line icons`. Report with worker_done: commit hash,
CI result and duration, test counts, and any decision you made.
