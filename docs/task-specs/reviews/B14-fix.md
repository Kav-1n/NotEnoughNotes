# B14-fix — coordinator rulings on the B14 review (2026-12-07)

Review: `docs/notes/B14-review.md` on `Kav-1n/b14-pwa` (`8085508`), by gemini-4-neon. Verdict FIX NEEDED: 0 blocker,
1 major, 3 minor, 5 nits. The coordinator accepts every finding. The fixer is claude-sonnet-5-5 (the builder's
family); the re-check is by a Gemini model. Stay inside B14's allowed paths (`docs/task-specs/B14.md`).

## Rulings

1. **Major 1, the WebKit dark-mode axe flake.** Fix it at the root, not with retries. Add an add-only helper in
   `e2e/support/media.ts` (for example `settleTransitions(page)`) that waits, with a bounded timeout, until no
   `CSSTransition` is running in the document. It must ignore CSS animations (infinite spinners and pulses never
   finish). Call it after every `setColorScheme` in `e2e/pwa-*.spec.ts` before axe, geometry or `shot()`. Do not
   change existing helpers' behaviour. Prove it: run the affected test with `--project=webkit-portrait
   --repeat-each=10` and record 10 of 10 in the note.
2. **Minor 2, `idleGate.ts` `clearQuiet()`.** Clear with the same timer host that set the timer
   (`(win ?? globalThis)`), including in `dispose()`. Add a Node-environment unit test with two contacts inside
   `IDLE_QUIET_MS` that fails on the old code.
3. **Minor 3, single-flight `applyUpdate()`.** Two taps while a flush is pending must flush once, send
   `SKIP_WAITING` once and keep one fallback timer: share the in-flight promise (or an `applying` guard set before
   `await this.preflight()`), clear the guard on abort or error so a later tap can retry, and call `clearFallback()`
   before setting a new timer. Add a unit test that fails on the old code.
4. **Minor 4, E2E gaps.**
   1. The `@layout` test also renders the `Another tab` banner (`siblingControllerChange()`) at every width.
   2. `InstallCoachMark` passes the R10 geometry gate and `expectNoAxeViolations` in light and dark across the layout
      matrix, with `shot()` to `.shots/B14/`. Mount it through B14's e2e-only hook in `src/app/pwa/e2e.ts`
      (`MODE === 'e2e'` only; nothing in `dist/`). Do not edit U1's gallery.
   3. Add `accounts.google.com` and `lh3.googleusercontent.com` to the Cache Storage bypass test.
5. **Nit 5, coach-mark anchor.** Follow `10-onboarding.md` §4: top-right below Safari's Share button on regular and
   expanded widths (with the top safe-area inset), a bottom card on compact.
6. **Nit 6, `whenIdle()` on a disposed gate.** Match `isIdle()`: after `dispose()`, `whenIdle()` never resolves, and
   waiters pending at dispose stay pending. Document it in the JSDoc and test it.
7. **Nit 7, failed boot.** Dispose `idle` in `finishStep7()`'s catch path in `createAppServices.ts` (B14's owner lines
   only), with a test.
8. **Nit 8, sibling tabs that never saw `waiting`.** Add a direct `navigator.serviceWorker` `controllerchange`
   listener in B14's `// B14` lines of `src/main.tsx`, guarded by "had a controller at boot". Make
   `notifyControllerChange()` idempotent so it and `onNeedReload` notify once per page life. Unit-test the
   idempotence. `unbindUpdateController` also clears `status.handlers.onReload` if it set it.
9. **Nit 9, note.** In `docs/notes/B14.md`: the reviewer is gemini-4-neon; record the measured Chromium
   `offline-cold-start-ms`; list `src/app/pwa/` in `src/app/README.md` (allowed path).

## The builder's four decisions (confirmed)

1. `Update ready` stays visible once shown; only its appearance is idle-gated.
2. The U1 wordmark font-swap CLS of 0.0002 is accepted for B14 (assert `< 0.001`); U1/Q1 track a strict 0.
3. The two added `en.ts` strings stay in B14's block; fold them into `ia.md` §8 in V1.
4. The `10-onboarding.md` §4 and `ia.md` §8 title mismatch: the catalog wins (ruling 9); V1 aligns the screen spec.

## Done means

- Each ruling is met, with a test that fails on the old code where the ruling says so.
- Typecheck, ESLint, the touched unit tests and `e2e/pwa-shell.spec.ts` on all projects are green.
- The full CI passes 9/9 once at the end, through the queue only:
  `NEN_CI_SLOTS=2 scripts/ci-slot.sh -p 5875 -c 'timeout 2700 npm run ci'`.
- A section "Review fixes (2026-12-07)" in `docs/notes/B14.md` maps each ruling to commits and tests.
