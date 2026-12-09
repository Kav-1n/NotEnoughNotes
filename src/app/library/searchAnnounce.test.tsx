import 'fake-indexeddb/auto';
import { useSyncExternalStore, type JSX } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { bindSearchResults, type SearchClient, type SearchResultsDeps } from '@/features/search';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { getLiveRegionSnapshot, LiveRegion, resetLiveRegion, subscribeLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { createRouter, type Router } from '../router';
import { ServicesProvider, type AppServices } from '../services';
import { resetSlots } from '../slots';
import { resetToasts } from '../status/toasts';
import Library from './index';
import { createNotebook } from './operations';
import { registerLibrarySearchProvider } from './search';

/**
 * B10 R13 (named exception): with a search provider registered, the Library skips B9's own announcement, so one
 * settled result change makes exactly one polite announcement (the provider's).
 */

const handles: TestServicesHandle[] = [];
const routers: Router[] = [];
const cleanups: (() => void)[] = [];

type QueryResultOf = Awaited<ReturnType<SearchClient['query']>>;

const IDLE_STATUS = { indexing: false, pendingPages: 0 };

function fakeSearch(results: (text: string) => QueryResultOf): SearchClient {
  return {
    status: () => IDLE_STATUS,
    subscribe: () => () => undefined,
    subscribeIndex: () => () => undefined,
    isHolder: () => true,
    subscribeHolder: () => () => undefined,
    query: (text) => Promise.resolve(results(text)),
    find: () => Promise.resolve(null),
    clearHandwriting: () => Promise.resolve(),
    dispose: () => undefined,
  };
}

function Harness({ services, router }: { services: AppServices; router: Router }): JSX.Element {
  const route = useSyncExternalStore(
    (listener) => router.subscribe(listener),
    () => router.current(),
  );
  return (
    <ServicesProvider services={services}>
      <Library route={route} router={router} />
      <OverlayHost />
      <LiveRegion />
    </ServicesProvider>
  );
}

async function mount() {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB });
  handles.push(handle);
  const services = handle.services;
  window.history.replaceState(null, '', '/#/');
  const router = createRouter(window);
  router.start();
  routers.push(router);
  return { services, router };
}

async function addNotebook(services: AppServices, title: string): Promise<string> {
  const entry = await createNotebook(
    services,
    {
      title,
      folder: null,
      cover: { kind: 'page1' },
      defaults: { size: { w: 595, h: 842 }, template: { kind: 'lined' }, paper: 'white' },
    },
    (write) => services.library.doc.transact(write, 'local'),
  );
  return entry.id;
}

function recordAnnouncements(): string[] {
  const messages: string[] = [];
  cleanups.push(
    subscribeLiveRegion(() => {
      const { message } = getLiveRegionSnapshot();
      if (message !== '') messages.push(message);
    }),
  );
  return messages;
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Waits for exactly `expected`, then waits again and re-checks, so a late duplicate still fails. Polling (not a fixed
 * sleep) keeps the first check honest under CPU load.
 */
async function expectSettledAnnouncements(messages: string[], expected: string[]): Promise<void> {
  await waitFor(
    () => {
      expect(messages).toEqual(expected);
    },
    { timeout: 5_000 },
  );
  await wait(600);
  expect(messages).toEqual(expected);
}

afterEach(async () => {
  cleanup();
  resetSlots();
  resetToasts();
  resetOverlayStack();
  resetLiveRegion();
  while (cleanups.length > 0) cleanups.pop()?.();
  for (const router of routers.splice(0)) router.dispose();
  while (handles.length > 0) await handles.pop()?.dispose();
});

describe('[SRCH-1] Library announce with a search provider (B10 R13)', () => {
  it('makes exactly one announcement per settled result change, the provider’s', async () => {
    const { services, router } = await mount();
    const notebookId = await addNotebook(services, 'Algebra');
    const search = fakeSearch((text) => {
      const hits = text.startsWith('alg')
        ? [
            {
              id: `n:${notebookId}:title`,
              kind: 'notebook' as const,
              notebookId,
              source: 'title' as const,
              score: 3,
              snippet: 'Algebra',
              ranges: [{ start: 0, end: Math.min(text.length, 7) }],
              partial: false,
            },
          ]
        : [];
      return {
        hits,
        counts: { all: hits.length, notebooks: hits.length, textPdf: 0, handwriting: 0 },
        partial: false,
      };
    });
    const deps: SearchResultsDeps = { search, library: services.library };
    cleanups.push(registerLibrarySearchProvider(bindSearchResults(deps)));
    render(<Harness services={services} router={router} />);
    await screen.findByRole('link', { name: /^Algebra/ });

    const messages = recordAnnouncements();
    const field = screen.getAllByRole('searchbox')[0];
    if (field === undefined) throw new Error('no search field');
    fireEvent.change(field, { target: { value: 'alg' } });
    // The provider's results load through their own lazy import(); under CPU load that first module transform can
    // outlast Testing Library's 1 s default.
    await screen.findByRole('heading', { name: /Notebooks/ }, { timeout: 8_000 });
    await expectSettledAnnouncements(messages, ['1 match found in 1 notebook']);

    fireEvent.change(field, { target: { value: 'zzz' } });
    await screen.findByText('No matches for "zzz"');
    await expectSettledAnnouncements(messages, [
      '1 match found in 1 notebook',
      'No matches for "zzz"',
    ]);
  });

  it('keeps B9’s own announcement when no provider is registered', async () => {
    const { services, router } = await mount();
    await addNotebook(services, 'Algebra');
    render(<Harness services={services} router={router} />);
    await screen.findByRole('link', { name: /^Algebra/ });
    const messages = recordAnnouncements();
    const field = screen.getAllByRole('searchbox')[0];
    if (field === undefined) throw new Error('no search field');
    fireEvent.change(field, { target: { value: 'alg' } });
    await expectSettledAnnouncements(messages, ['1 result']);
  });
});
