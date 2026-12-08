import { isPurgeValid, isTrashed, type LibraryAccessor } from '@/model';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import type { Route } from '../router';
import type { DeviceSettingsStore } from '../services/device';

/**
 * Clean-first-run Welcome auto-navigation logic (B13, 10-onboarding.md §1, ONB-1).
 *
 * Production builds always seed and auto-navigate on a clean first run when:
 * 1. `firstRun` is true and the Welcome seed was applied (notebook exists and is live);
 * 2. the start URL is the Library default (`''`, `'#'`, or `'#/'`);
 * 3. `onboarding.completed` is false.
 *
 * In `e2e` mode only (`import.meta.env.MODE === 'e2e'`), `e2e/support/test.ts` sets
 * `globalThis.__nenSkipFirstRun = true` by default so non-onboarding specs start on an empty Library.
 */

export function isE2eFirstRunSkipped(): boolean {
  if (import.meta.env.MODE !== 'e2e') return false;
  return (
    (globalThis as unknown as { readonly __nenSkipFirstRun?: unknown }).__nenSkipFirstRun === true
  );
}

export function isDefaultLibraryStartHash(rawHash: string): boolean {
  const trimmed = rawHash.trim();
  return trimmed === '' || trimmed === '#' || trimmed === '#/';
}

export interface AutoOpenWelcomeInput {
  readonly firstRun: boolean;
  readonly startHash: string;
  readonly initialRoute: Route;
  readonly library: Pick<LibraryAccessor, 'notebooks'>;
  readonly device: Pick<DeviceSettingsStore, 'get'>;
  readonly skipFirstRun?: boolean;
}

export function shouldAutoOpenWelcome(input: AutoOpenWelcomeInput): boolean {
  if (input.skipFirstRun === true) return false;
  if (!input.firstRun) return false;
  if (!isDefaultLibraryStartHash(input.startHash)) return false;
  if (
    input.initialRoute.kind !== 'library' ||
    input.initialRoute.folderId !== undefined ||
    input.initialRoute.query !== undefined
  ) {
    return false;
  }
  if (input.device.get('onboarding.completed')) return false;

  const welcome = input.library.notebooks.get(WELCOME_NOTEBOOK_ID);
  return welcome !== null && !isPurgeValid(welcome) && !isTrashed(welcome);
}

export function maybeAutoOpenWelcome(
  input: AutoOpenWelcomeInput,
  navigate: (route: Route, options?: { readonly replace?: boolean }) => void,
): boolean {
  if (!shouldAutoOpenWelcome(input)) return false;
  navigate({ kind: 'editor', notebookId: WELCOME_NOTEBOOK_ID }, { replace: true });
  return true;
}
