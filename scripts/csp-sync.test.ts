import { describe, expect, it } from 'vitest';
import { AUTH_FETCH_ORIGINS } from '../src/sync/auth/origins.ts';
import { CSP_DIRECTIVES, GOOGLE_CONNECT_ORIGINS } from './csp.ts';

/**
 * B11w Deliverable 8: every origin the sync and sign-in code fetches from is allowed by ADR-0002 §10. A needed origin
 * outside the list is an ADR-0002 §10 amendment, never a silent `csp.ts` edit.
 *
 * DOM-free imports only: the Drive client's type graph reaches IndexedDB and DOM types that `tsconfig.node.json`
 * does not load, so `DRIVE_ORIGINS` is read through a runtime-only import (its module runs no DOM code on import).
 */
const DRIVE_CLIENT_MODULE = '../src/sync/drive/client.ts';

async function driveOrigins(): Promise<readonly string[]> {
  const mod = (await import(/* @vite-ignore */ DRIVE_CLIENT_MODULE)) as {
    readonly DRIVE_ORIGINS?: unknown;
  };
  expect(Array.isArray(mod.DRIVE_ORIGINS)).toBe(true);
  return (mod.DRIVE_ORIGINS as unknown[]).filter((o): o is string => typeof o === 'string');
}

function connectSources(): string[] {
  const directive = CSP_DIRECTIVES.find((entry) => entry.startsWith('connect-src '));
  expect(directive).toBeDefined();
  return (directive ?? '').split(' ').slice(1);
}

describe('sync origins and the CSP (B11w)', () => {
  it('lists every Drive and auth fetch origin in GOOGLE_CONNECT_ORIGINS and connect-src', async () => {
    const origins = [...(await driveOrigins()), ...AUTH_FETCH_ORIGINS];
    expect(origins).toContain('https://www.googleapis.com');
    expect(origins).toContain('https://oauth2.googleapis.com');
    const allowed: readonly string[] = GOOGLE_CONNECT_ORIGINS;
    for (const origin of origins) {
      expect(allowed).toContain(origin);
      expect(connectSources()).toContain(origin);
    }
  });

  it('never lists the authorize host as a fetch origin', async () => {
    const origins = [...(await driveOrigins()), ...AUTH_FETCH_ORIGINS];
    expect(origins).not.toContain('https://accounts.google.com');
    expect(connectSources()).not.toContain('https://accounts.google.com');
  });
});
