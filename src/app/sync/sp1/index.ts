// The page shows editor-catalogue icons (`copy`, `rotate-ccw`, `skip-forward`), and `main.tsx` opens it before any
// editor install, so it registers that catalogue itself (scripts/catalogue-guards.test.ts, guard 5).
import '@/ui/strings/registerEditor';
import { readGoogleClientId, readRedirectUri } from '../env';
import { hostOf } from './http';
import { createSp1Runner, type Sp1Runner } from './runner';
import { mountSp1Page } from './Sp1Page';
import type { Sp1Evidence } from './report';
import { SP1_ACTIVE_KEY } from './state';

/**
 * The SP1a check page entry (B11w Deliverable 9, SP1a amendment 2026-12-08). Development only: `src/main.tsx`
 * imports this module behind `import.meta.env.VITE_NEN_SP1 === '1'`, so normal builds never contain it
 * (`scripts/check-dist.ts` fails a `dist/` that does). Reached at `http://localhost:5878/?sp1=1`.
 */

declare const __NEN_APP_VERSION__: string;

const CSP_EVENT_LIMIT = 50;

interface UaBrand {
  readonly brand: string;
  readonly version: string;
}

interface UaData {
  readonly brands?: readonly UaBrand[];
  readonly platform?: string;
  readonly mobile?: boolean;
  getHighEntropyValues?(hints: readonly string[]): Promise<{
    readonly fullVersionList?: readonly UaBrand[];
    readonly platformVersion?: string;
  }>;
}

/** True when this page load belongs to the check page (`?sp1=1`, or a run already under way in this tab). */
export function shouldRunSp1(win: Window): boolean {
  try {
    if (new URLSearchParams(win.location.search).get('sp1') === '1') {
      win.sessionStorage.setItem(SP1_ACTIVE_KEY, '1');
      return true;
    }
    return win.sessionStorage.getItem(SP1_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

/** A short commit id from `VITE_NEN_SP1_COMMIT` (hex only), else `unknown`. */
export function readCommit(raw: unknown): string {
  return typeof raw === 'string' && /^[0-9a-f]{7,40}$/.test(raw) ? raw.slice(0, 12) : 'unknown';
}

function brandList(brands: readonly UaBrand[] | undefined): string[] | null {
  return brands === undefined ? null : brands.map((item) => `${item.brand} ${item.version}`);
}

async function browserInfo(nav: Navigator): Promise<Record<string, unknown>> {
  const data = (nav as Navigator & { readonly userAgentData?: UaData }).userAgentData;
  const info: Record<string, unknown> = { userAgent: nav.userAgent, language: nav.language };
  if (data === undefined) {
    return info;
  }
  info.brands = brandList(data.brands);
  info.platform = data.platform ?? null;
  info.mobile = data.mobile ?? null;
  try {
    const high = await data.getHighEntropyValues?.(['fullVersionList', 'platformVersion']);
    info.fullVersionList = brandList(high?.fullVersionList);
    info.platformVersion = high?.platformVersion ?? null;
  } catch {
    info.highEntropy = 'unavailable';
  }
  return info;
}

function serviceWorkers(win: Window): ServiceWorkerContainer | null {
  return (
    (win.navigator as { readonly serviceWorker?: ServiceWorkerContainer }).serviceWorker ?? null
  );
}

function environmentInfo(win: Window): Record<string, unknown> {
  const meta = win.document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  const csp = meta?.getAttribute('content') ?? null;
  const connectSrc =
    csp
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('connect-src')) ?? null;
  return {
    serviceWorkerControlled: (serviceWorkers(win)?.controller ?? null) !== null,
    displayMode: win.matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser',
    cookieEnabled: win.navigator.cookieEnabled,
    online: win.navigator.onLine,
    secureContext: win.isSecureContext,
    cspMetaPresent: csp !== null,
    connectSrc,
  };
}

async function unregisterServiceWorkers(win: Window): Promise<number> {
  const container = serviceWorkers(win);
  if (container === null) {
    return 0;
  }
  const registrations = await container.getRegistrations();
  const removed = await Promise.all(registrations.map((registration) => registration.unregister()));
  return removed.filter(Boolean).length;
}

/** The blocked host (or a CSP keyword such as `inline`), never a path or a query. */
export function blockedOf(uri: string): string {
  const host = hostOf(uri);
  if (host !== null && host.length > 0) {
    return host;
  }
  return (uri.split(':')[0] ?? '').replace(/[^\w.-]/g, '').slice(0, 40);
}

function watchCsp(win: Window): { all(): readonly Sp1Evidence[] } {
  const seen: Sp1Evidence[] = [];
  win.addEventListener('securitypolicyviolation', (event) => {
    if (seen.length < CSP_EVENT_LIMIT) {
      seen.push({
        directive: event.effectiveDirective,
        blocked: blockedOf(event.blockedURI),
        disposition: event.disposition,
      });
    }
  });
  return { all: () => seen };
}

function download(win: Window, name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = win.document.createElement('a');
  link.href = url;
  link.download = name;
  win.document.body.append(link);
  link.click();
  link.remove();
  win.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

interface WindowEventSource {
  readonly read: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
}

function eventSource(
  win: Window,
  events: readonly string[],
  read: () => boolean,
): WindowEventSource {
  return {
    read,
    subscribe: (listener) => {
      for (const type of events) {
        win.addEventListener(type, listener);
      }
      return () => {
        for (const type of events) {
          win.removeEventListener(type, listener);
        }
      };
    },
  };
}

function createRunner(win: Window): Sp1Runner {
  // The Google answer (token, code, `state`) leaves the address bar before anything else runs.
  const captured = { search: win.location.search, hash: win.location.hash };
  try {
    win.history.replaceState(null, '', win.location.pathname);
  } catch {
    // The checks report `urlScrubbed: false`.
  }
  const online = eventSource(win, ['online', 'offline'], () => win.navigator.onLine);
  const visibility = eventSource(win, ['visibilitychange'], () => !win.document.hidden);
  const clipboard = (win.navigator as { readonly clipboard?: Clipboard }).clipboard ?? null;
  return createSp1Runner({
    env: {
      fetch: (request) => win.fetch(request),
      monotonic: () => win.performance.now(),
      now: () => Date.now(),
      setTimeout: (callback, ms) => win.setTimeout(callback, ms),
      clearTimeout: (handle) => {
        win.clearTimeout(handle as number);
      },
      sleep: (ms) =>
        new Promise((resolve) => {
          win.setTimeout(resolve, ms);
        }),
      randomBytes: (length) => win.crypto.getRandomValues(new Uint8Array(length)),
      subtle: win.crypto.subtle,
    },
    storage: win.sessionStorage,
    indexedDB: win.indexedDB,
    clientId: readGoogleClientId(),
    redirectUri: readRedirectUri(),
    captured,
    commit: readCommit(import.meta.env.VITE_NEN_SP1_COMMIT),
    appVersion: typeof __NEN_APP_VERSION__ === 'string' ? __NEN_APP_VERSION__ : 'unknown',
    origin: win.location.origin,
    location: {
      href: () => win.location.href,
      pathname: () => win.location.pathname,
      assign: (url) => {
        win.location.assign(url);
      },
      reload: () => {
        win.location.reload();
      },
    },
    browserInfo: () => browserInfo(win.navigator),
    environmentInfo: () => environmentInfo(win),
    unregisterServiceWorkers: () => unregisterServiceWorkers(win),
    csp: watchCsp(win),
    clipboard,
    download: (name, text) => {
      download(win, name, text);
    },
    online: { online: online.read, subscribe: online.subscribe },
    visibility: { visible: visibility.read, subscribe: visibility.subscribe },
  });
}

/** Mounts the check page into `root` and resumes the run. */
export async function runSp1(root: HTMLElement): Promise<void> {
  const runner = createRunner(window);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      // A page restored from the back-forward cache would show a stale run.
      window.location.reload();
    }
  });
  mountSp1Page(root, runner);
  await runner.start();
}
