# LX1 — Linux WebKit toolbar focus

## Outcome

F3 sets the viewport before opening a fresh toolbar fixture for each case, then waits for app
readiness and the writing toolbar before inspecting tab stops or sending keys. A unique document
query per case forces a full navigation even when successive cases share a gallery hash. The
existing focus and tab-stop assertions run as before, including traversal through the sync button
and the left dock.

## Root cause

The original F3 resized a live page and changed the gallery hash immediately afterward. Its 40 ms
delay could expire before Linux WebKit delivered the resize. Temporary event logging showed
ArrowRight successfully focusing a button with `tabindex="-1"` in the old toolbar row. The
subsequent resize changed the row and its item order, so the assertion resolved against a different
button. Booting the fixture at the target viewport lets the app initialize its layout from that
viewport before traversal begins.

## Files

- `e2e/u1-a11y-and-shell.spec.ts` loads F3 cases at their target viewport and waits for each fixture.
- `docs/notes/LX1.md` records the diagnosis and verification.

## Verification

All commands ran on Linux after sourcing `scripts/env.sh`.

- `npm ci` and `npm run build:e2e` passed.
- Baseline F3 reproduced in both WebKit projects with
  `scripts/ci-slot.sh -p 5871 -c 'timeout 1200 npx playwright test e2e/u1-a11y-and-shell.spec.ts -g F3 --project=webkit-landscape --project=webkit-portrait --workers=2'`.
- `npm run lint` passed. `npm run typecheck` passed all four TypeScript projects.
- `scripts/ci-slot.sh -p 5871 -c 'timeout 1200 npx playwright test e2e/u1-a11y-and-shell.spec.ts e2e/u1-geometry.spec.ts --workers=2'`
  passed all 59 tests across the eight configured projects in 3.3 minutes.
- `npx prettier --check e2e/u1-a11y-and-shell.spec.ts docs/notes/LX1.md` and `git diff --check` passed.

No open LX1 issues or follow-ups.
