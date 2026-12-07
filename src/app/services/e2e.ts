import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { getPersistence, type PersistenceRecord } from '@/storage';
import type { AppServices, AppStorageProblem } from './types';

export interface SeedNotebookInput {
  readonly pages: number;
  readonly strokesPerPage: number;
  readonly title?: string;
  readonly retain?: boolean;
  readonly notebookId?: string;
  readonly pageId?: string;
}

export interface SeedNotebookResult {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
  readonly strokeIdsByPage: Readonly<Record<string, readonly string[]>>;
}

export interface ServicesSnapshotPage {
  readonly pageId: string;
  readonly strokeIds: readonly string[];
}

export interface ServicesSnapshotNotebook {
  readonly notebookId: string;
  readonly title: string;
  readonly pages: readonly ServicesSnapshotPage[];
}

export interface ServicesSnapshot {
  readonly notebooks: readonly ServicesSnapshotNotebook[];
}

export interface FailNextTxOptions {
  readonly includeReads?: boolean;
}

export interface NenServicesTestHooks {
  readonly services: AppServices;
  seedNotebook(input: SeedNotebookInput): Promise<SeedNotebookResult>;
  snapshot(): Promise<ServicesSnapshot>;
  failNextTx(name: string, count?: number, options?: FailNextTxOptions): void;
  clearFaults(): void;
  persistence(): Promise<PersistenceRecord | null>;
  readonly problems: readonly AppStorageProblem[];
}

declare global {
  interface NenTestHooks {
    services?: NenServicesTestHooks;
  }
}

interface FaultState {
  errorName: string | null;
  remaining: number;
  includeReads: boolean;
}

/**
 * Wraps the browser's `IDBFactory` so E2E tests can inject transaction failures (`UnknownError`,
 * `QuotaExceededError`, etc.) through `openLocalStore({ indexedDB })` (ADR-0007 §5, B2w §7).
 */
function wrapBrowserIdbFactory(
  baseFactory: IDBFactory | undefined,
  fault: FaultState,
): IDBFactory | undefined {
  if (baseFactory === undefined) {
    return undefined;
  }

  function wrapDatabase(rawDb: IDBDatabase): IDBDatabase {
    return new Proxy(rawDb, {
      get(target, prop) {
        if (prop === 'transaction') {
          return (
            storeNames: string | Iterable<string>,
            mode?: IDBTransactionMode,
            options?: IDBTransactionOptions,
          ): IDBTransaction => {
            const shouldFail =
              fault.errorName !== null &&
              fault.remaining > 0 &&
              (fault.includeReads || mode === 'readwrite');
            if (shouldFail && fault.errorName !== null) {
              fault.remaining -= 1;
              const name = fault.errorName;
              if (fault.remaining <= 0) {
                fault.errorName = null;
              }
              throw new DOMException(`Injected ${name}`, name);
            }
            return target.transaction(storeNames, mode, options);
          };
        }
        const val: unknown = Reflect.get(target, prop, target);
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });
  }

  function wrapOpenRequest(rawReq: IDBOpenDBRequest): IDBOpenDBRequest {
    let cachedDb: IDBDatabase | null = null;
    const proxyReq = new Proxy(rawReq, {
      get(target, prop) {
        if (prop === 'result') {
          cachedDb ??= wrapDatabase(target.result);
          return cachedDb;
        }
        if (prop === 'addEventListener') {
          return (
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | AddEventListenerOptions,
          ): void => {
            if (listener === null) return;
            const wrappedListener: EventListener = (ev: Event) => {
              if (typeof listener === 'function') {
                listener.call(proxyReq, ev);
              } else {
                listener.handleEvent(ev);
              }
            };
            target.addEventListener(type, wrappedListener, options);
          };
        }
        const val: unknown = Reflect.get(target, prop, target);
        return typeof val === 'function'
          ? (val as (...args: unknown[]) => unknown).bind(target)
          : val;
      },
    });
    return proxyReq;
  }

  return new Proxy(baseFactory, {
    get(target, prop) {
      if (prop === 'open') {
        return (name: string, version?: number): IDBOpenDBRequest => {
          const req = version !== undefined ? target.open(name, version) : target.open(name);
          return wrapOpenRequest(req);
        };
      }
      const val: unknown = Reflect.get(target, prop, target);
      return typeof val === 'function'
        ? (val as (...args: unknown[]) => unknown).bind(target)
        : val;
    },
  });
}

export interface ServicesE2eInstaller {
  readonly indexedDB: IDBFactory | undefined;
  recordProblem(problem: AppStorageProblem): void;
  attachServices(services: AppServices): void;
}

/**
 * E2E-only `window.__nen.services` hook installer (`src/app/services/e2e.ts`; B2w §7).
 * Dynamically imported by `src/main.tsx` only when `import.meta.env.MODE === 'e2e'` so zero
 * `__nen.services` or `failNextTx` symbols reach production `dist/`.
 */
export function prepareServicesE2e(): ServicesE2eInstaller {
  const fault: FaultState = {
    errorName: null,
    remaining: 0,
    includeReads: false,
  };
  const problems: AppStorageProblem[] = [];
  const rawFactory: IDBFactory | undefined = (globalThis as { readonly indexedDB?: IDBFactory })
    .indexedDB;
  const wrappedIdb = wrapBrowserIdbFactory(rawFactory, fault);

  return {
    indexedDB: wrappedIdb,

    recordProblem(problem: AppStorageProblem): void {
      problems.push(problem);
    },

    attachServices(services: AppServices): void {
      if (!window.__nen) {
        return;
      }

      const hooks: NenServicesTestHooks = {
        services,
        problems,

        async seedNotebook(input: SeedNotebookInput): Promise<SeedNotebookResult> {
          const pageTotal = Math.max(0, Math.floor(input.pages));
          const strokesTotal = Math.max(0, Math.floor(input.strokesPerPage));

          // Append strokes onto an existing notebook/page through model accessors (used by 2-tab E2E)
          if (input.notebookId !== undefined && input.pageId !== undefined) {
            const pgId = pageDocId(input.pageId);
            const pgDoc = await services.docStore.open(pgId);
            const strokeIds: string[] = [];
            try {
              const pgAcc = pageOf(pgDoc, services.model);
              pgAcc.ensureMeta({ pageId: input.pageId, notebookId: input.notebookId }, 'local');
              for (let s = 0; s < strokesTotal; s++) {
                const strokeId = services.ids.newId();
                pgAcc.setStroke(strokeId, new Uint8Array([2, s & 0xff, 77]), 'local');
                strokeIds.push(strokeId);
              }
            } finally {
              if (input.retain !== true) {
                services.docStore.release(pgId);
              }
            }
            if (fault.errorName === null || fault.remaining <= 0) {
              await services.docStore.flush();
            }
            return {
              notebookId: input.notebookId,
              pageIds: [input.pageId],
              strokeIdsByPage: { [input.pageId]: strokeIds },
            };
          }

          const created = services.library.accessor.notebooks.create(
            {
              title: input.title ?? 'Seeded Notebook',
              pageCount: pageTotal,
            },
            'local',
          );

          const nbId = notebookDocId(created.id);
          const nbDoc = await services.docStore.open(nbId);
          const pageIds: string[] = [];
          const strokeIdsByPage: Record<string, string[]> = {};

          try {
            const nbAcc = notebookOf(nbDoc, services.model);
            nbAcc.ensureMeta({ notebookId: created.id }, 'local');

            for (let p = 0; p < pageTotal; p++) {
              const pageEntry = nbAcc.pages.create(undefined, 'local');
              pageIds.push(pageEntry.id);

              const pgId = pageDocId(pageEntry.id);
              const pgDoc = await services.docStore.open(pgId);
              try {
                const pgAcc = pageOf(pgDoc, services.model);
                pgAcc.ensureMeta({ pageId: pageEntry.id, notebookId: created.id }, 'local');
                const strokeIds: string[] = [];

                for (let s = 0; s < strokesTotal; s++) {
                  const strokeId = services.ids.newId();
                  const payload = new Uint8Array([1, p & 0xff, s & 0xff, 42]);
                  pgAcc.setStroke(strokeId, payload, 'local');
                  strokeIds.push(strokeId);
                }
                strokeIdsByPage[pageEntry.id] = strokeIds;
              } finally {
                if (input.retain !== true) {
                  services.docStore.release(pgId);
                }
              }
            }
          } finally {
            if (input.retain !== true) {
              services.docStore.release(nbId);
            }
          }

          if (fault.errorName === null || fault.remaining <= 0) {
            await services.docStore.flush();
          }

          return {
            notebookId: created.id,
            pageIds,
            strokeIdsByPage,
          };
        },

        async snapshot(): Promise<ServicesSnapshot> {
          const entries = services.library.accessor.notebooks.list();
          const notebooks: ServicesSnapshotNotebook[] = [];

          for (const entry of entries) {
            const nbId = notebookDocId(entry.id);
            const nbDoc = await services.docStore.open(nbId);
            try {
              const nbAcc = notebookOf(nbDoc, services.model);
              const pageEntries = nbAcc.pages.list();
              const pages: ServicesSnapshotPage[] = [];

              for (const pageEntry of pageEntries) {
                const pgId = pageDocId(pageEntry.id);
                const pgDoc = await services.docStore.open(pgId);
                try {
                  const pgAcc = pageOf(pgDoc, services.model);
                  pages.push({
                    pageId: pageEntry.id,
                    strokeIds: pgAcc.strokeIds(),
                  });
                } finally {
                  services.docStore.release(pgId);
                }
              }

              notebooks.push({
                notebookId: entry.id,
                title: entry.title,
                pages,
              });
            } finally {
              services.docStore.release(nbId);
            }
          }

          return { notebooks };
        },

        failNextTx(name: string, count = 1, options?: FailNextTxOptions): void {
          fault.errorName = name;
          fault.remaining = Math.max(0, Math.floor(count));
          fault.includeReads = options?.includeReads === true;
        },

        clearFaults(): void {
          fault.errorName = null;
          fault.remaining = 0;
          fault.includeReads = false;
        },

        persistence(): Promise<PersistenceRecord | null> {
          return getPersistence(services.store);
        },
      };

      window.__nen.services = hooks;
    },
  };
}
