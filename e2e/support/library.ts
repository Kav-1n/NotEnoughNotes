import type { Page } from './test.ts';

/** Minimal structural view of `window.__nen.services.services` used to seed the Library (B2 accessors). */
interface LibraryHooks {
  readonly services: {
    readonly store: {
      tx(
        stores: readonly string[],
        mode: 'readonly',
        fn: (tx: {
          objectStore(name: string): {
            getAllKeys(): Promise<readonly unknown[]>;
            getAll(): Promise<readonly { docId: string }[]>;
          };
        }) => Promise<number>,
      ): Promise<number>;
    };
    readonly clock: { now(): number };
    readonly docStore: { flush(): Promise<void> };
    readonly library: {
      readonly doc: { transact(fn: () => void, origin: string): void };
      readonly accessor: {
        readonly notebooks: {
          create(input: object, origin: string): { readonly id: string };
          update(id: string, patch: object, origin: string): unknown;
        };
        readonly folders: {
          create(input: object, origin: string): { readonly id: string };
        };
        readonly tags: { create(input: object): { readonly id: string } };
        trash(target: string | { kind: string; id: string }, origin: string): void;
      };
    };
  };
  seedNotebook(input: { pages: number; strokesPerPage: number; title: string }): Promise<{
    readonly notebookId: string;
  }>;
}

interface BrowserWithHooks {
  readonly __nen: { readonly services: LibraryHooks };
}

export interface SeedNotebookSpec {
  readonly title: string;
  readonly folder?: string | null;
  readonly starred?: boolean;
  readonly createdAt?: number;
  readonly pageCount?: number;
  readonly recoveredFrom?: string;
}

/** Creates lib-only notebook entries (no `nb:` doc) for list/sort/search tests; returns their ids in order. */
export async function seedLibraryEntries(
  page: Page,
  specs: readonly SeedNotebookSpec[],
): Promise<readonly string[]> {
  return page.evaluate(async (list) => {
    const { services } = (globalThis as unknown as BrowserWithHooks).__nen.services;
    const ids: string[] = [];
    services.library.doc.transact(() => {
      for (const spec of list) {
        const entry = services.library.accessor.notebooks.create(
          {
            title: spec.title,
            folder: spec.folder ?? null,
            starred: spec.starred ?? false,
            pageCount: spec.pageCount ?? 1,
            ...(spec.recoveredFrom === undefined ? {} : { recoveredFrom: spec.recoveredFrom }),
          },
          'local',
        );
        ids.push(entry.id);
      }
    }, 'local');
    await services.docStore.flush();
    return ids;
  }, specs);
}

/** Creates a real notebook (lib entry + `nb:` doc + page doc) through B2w's seeding hook. */
export async function seedRealNotebook(page: Page, title: string): Promise<string> {
  return page.evaluate(async (name) => {
    const hooks = (globalThis as unknown as BrowserWithHooks).__nen.services;
    const seeded = await hooks.seedNotebook({ pages: 1, strokesPerPage: 0, title: name });
    return seeded.notebookId;
  }, title);
}

export async function createFolder(
  page: Page,
  name: string,
  parent: string | null = null,
): Promise<string> {
  return page.evaluate(
    async ({ folderName, parentId }) => {
      const { services } = (globalThis as unknown as BrowserWithHooks).__nen.services;
      let id = '';
      services.library.doc.transact(() => {
        id = services.library.accessor.folders.create(
          { name: folderName, parent: parentId },
          'local',
        ).id;
      }, 'local');
      await services.docStore.flush();
      return id;
    },
    { folderName: name, parentId: parent },
  );
}

export async function trashEntry(
  page: Page,
  target: { kind: 'notebook' | 'folder'; id: string },
): Promise<void> {
  await page.evaluate(async (item) => {
    const { services } = (globalThis as unknown as BrowserWithHooks).__nen.services;
    services.library.doc.transact(() => {
      services.library.accessor.trash(item, 'local');
    }, 'local');
    await services.docStore.flush();
  }, target);
}

/** Counts `docs` and `ops` records that belong to a notebook (ids appear in `nb:<id>` / `pg:<id>` doc ids). */
export async function countNotebookRecords(page: Page, notebookId: string): Promise<number> {
  return page.evaluate(async (id) => {
    const { services } = (globalThis as unknown as BrowserWithHooks).__nen.services;
    return services.store.tx(['docs', 'ops'], 'readonly', async (tx) => {
      const docKeys = await tx.objectStore('docs').getAllKeys();
      const ops = await tx.objectStore('ops').getAll();
      return (
        docKeys.filter((key) => String(key).includes(id)).length +
        ops.filter((op) => op.docId.includes(id)).length
      );
    });
  }, notebookId);
}

interface NavLogWindow {
  readonly history: { pushState: (...args: unknown[]) => void };
  readonly location: { readonly hash: string };
  __navLog?: { hash: string; at: number }[];
}

/**
 * Records every `history.pushState` hash with a timestamp. Until B1b registers the editor screen the App
 * redirects `#/n/<id>` back to `#/`, so tests assert the navigation itself rather than the final URL.
 */
export async function installNavLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = globalThis as unknown as NavLogWindow;
    w.__navLog = [];
    const original = w.history.pushState.bind(w.history);
    w.history.pushState = (...args: unknown[]) => {
      original(...args);
      w.__navLog?.push({ hash: w.location.hash, at: performance.now() });
    };
  });
}

export async function readNavLog(page: Page): Promise<readonly { hash: string; at: number }[]> {
  return page.evaluate(() => (globalThis as unknown as NavLogWindow).__navLog ?? []);
}

export async function pageNow(page: Page): Promise<number> {
  return page.evaluate(() => performance.now());
}

/** Waits for theme CSS transitions to finish so axe samples final colours (mirrors `b2w-boot.spec.ts`). */
export async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      document: { getAnimations?: () => readonly { readonly finished: Promise<unknown> }[] };
      requestAnimationFrame: (cb: () => void) => void;
    };
    const frame = (): Promise<void> =>
      new Promise((resolve) => {
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      });
    await frame();
    const running = g.document.getAnimations?.() ?? [];
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
    await frame();
  });
}
