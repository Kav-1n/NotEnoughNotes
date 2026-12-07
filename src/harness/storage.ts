import * as Y from 'yjs';
import { systemClock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import { createFrameSource, createScheduler, type Scheduler } from '@/lib/scheduler';
import {
  createNotebookHistory,
  createOriginRegistry,
  type DocId,
  type ModelContext,
  type NotebookHistory,
  pageDocId,
  pageOf,
} from '@/model';
import {
  type BlobStore,
  createBlobStore,
  createDocBroadcast,
  createDocStore,
  DB_NAME,
  type DocBroadcast,
  type DocStore,
  loadDevice,
  type LocalStore,
  openLocalStore,
  type SaveStatus,
} from '@/storage';

export interface NenStorageOpenOptions {
  readonly dbName?: string;
}

export interface NenStorageHooks {
  reset(dbName?: string): Promise<void>;
  open(pageId?: string, options?: NenStorageOpenOptions): Promise<void>;
  addStroke(strokeId: string, bytes?: Uint8Array | readonly number[]): Promise<void>;
  strokeIds(): Promise<string[]>;
  flush(): Promise<void>;
  status(): SaveStatus;
  opCount(pageId?: string): Promise<number>;
  putBlob(data: Uint8Array | readonly number[] | Blob, mime?: string): Promise<string>;
  getBlob(sha256: string): Promise<number[] | null>;
  undo(): boolean;
  redo(): boolean;
  failNextTx(errorName: string | null, count?: number): void;
  simulateRemote(strokeId: string, bytes?: Uint8Array | readonly number[]): Promise<void>;
}

declare global {
  interface NenTestHooks {
    storage?: NenStorageHooks;
  }
}

interface FaultState {
  errorName: string | null;
  remaining: number;
}

/**
 * Browser-safe `IDBFactory` fault wrapper for E2E resilience tests (ADR-0007 §5, B2 §8).
 * Wraps the native `window.indexedDB` via `Proxy` while binding methods to underlying WebIDL
 * targets so `idb` `instanceof` and WebKit/Chromium brand checks succeed.
 */
function createBrowserFaultyIdb(baseFactory: IDBFactory, fault: FaultState): IDBFactory {
  function wrapDatabase(rawDb: IDBDatabase): IDBDatabase {
    return new Proxy(rawDb, {
      get(target, prop) {
        if (prop === 'transaction') {
          return (
            storeNames: string | Iterable<string>,
            mode?: IDBTransactionMode,
            options?: IDBTransactionOptions,
          ): IDBTransaction => {
            if (mode === 'readwrite' && fault.errorName !== null && fault.remaining > 0) {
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
    let cachedWrappedDb: IDBDatabase | null = null;
    const proxyReq = new Proxy(rawReq, {
      get(target, prop) {
        if (prop === 'result') {
          cachedWrappedDb ??= wrapDatabase(target.result);
          return cachedWrappedDb;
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

function deleteDatabaseByName(factory: IDBFactory, name: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const req = factory.deleteDatabase(name);
    req.addEventListener('success', () => {
      resolve();
    });
    req.addEventListener('blocked', () => {
      resolve();
    });
    req.addEventListener('error', () => {
      reject(req.error ?? new Error(`Failed to delete IndexedDB "${name}".`));
    });
  });
}

function toBytes(
  raw: Uint8Array | readonly number[] | undefined,
  fallbackByte = 1,
): Uint8Array<ArrayBuffer> {
  if (raw === undefined) {
    return new Uint8Array([fallbackByte]);
  }
  if (raw instanceof Uint8Array) {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    return copy;
  }
  return new Uint8Array(raw);
}

interface ActiveSession {
  readonly dbName: string;
  readonly store: LocalStore;
  readonly broadcast: DocBroadcast;
  readonly scheduler: Scheduler;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly history: NotebookHistory<string>;
  readonly model: ModelContext;
  activePageDocId: `pg:${string}` | null;
  activePageDoc: Y.Doc | null;
  detachHistory: (() => void) | null;
}

export function installStorageHooks(target: NenTestHooks): void {
  const fault: FaultState = { errorName: null, remaining: 0 };
  let session: ActiveSession | null = null;
  let remoteClientCounter = 500_000;

  function teardownSession(): void {
    if (session === null) {
      return;
    }
    const prev = session;
    session = null;
    prev.detachHistory?.();
    if (prev.activePageDocId !== null) {
      prev.docStore.release(prev.activePageDocId);
    }
    prev.history.destroy();
    prev.docStore.destroy();
    prev.broadcast.close();
    prev.store.close();
  }

  async function ensureSession(dbName: string): Promise<ActiveSession> {
    if (session?.dbName === dbName && !session.store.closed) {
      return session;
    }
    teardownSession();

    const nativeIdb = globalThis.indexedDB;
    const wrappedIdb = createBrowserFaultyIdb(nativeIdb, fault);
    const frames = createFrameSource();
    const scheduler = createScheduler({ clock: systemClock, frames });
    const origins = createOriginRegistry();
    const ids = createIdFactory();

    const store = await openLocalStore({
      name: dbName,
      indexedDB: wrappedIdb,
      clock: systemClock,
    });
    const device = await loadDevice(store, {
      clock: systemClock,
      ids,
    });
    const broadcastName = dbName === DB_NAME ? 'nen-docs' : `nen-docs-${dbName}`;
    const broadcast = createDocBroadcast(broadcastName);
    const docStore = createDocStore({
      store,
      scheduler,
      hlc: device.hlc,
      clock: systemClock,
      frames,
      broadcast,
      origins,
    });
    const blobStore = createBlobStore({ store, clock: systemClock });
    const history = createNotebookHistory<string>({
      docs: docStore,
      origins,
    });
    const model: ModelContext = {
      origins,
      hlc: device.hlc,
      clock: systemClock,
      ids,
      deviceId: device.deviceId,
      isReadOnly: (id: DocId) => docStore.isReadOnly(id),
    };

    const created: ActiveSession = {
      dbName,
      store,
      broadcast,
      scheduler,
      docStore,
      blobStore,
      history,
      model,
      activePageDocId: null,
      activePageDoc: null,
      detachHistory: null,
    };
    session = created;
    return created;
  }

  async function ensureOpenPage(
    pageId = 'e2e-page-1',
    dbName?: string,
  ): Promise<{
    sess: ActiveSession;
    docId: `pg:${string}`;
    doc: Y.Doc;
  }> {
    const targetDb = dbName ?? session?.dbName ?? DB_NAME;
    const sess = await ensureSession(targetDb);
    const desiredDocId = pageDocId(pageId);

    if (sess.activePageDocId === desiredDocId && sess.activePageDoc !== null) {
      return { sess, docId: desiredDocId, doc: sess.activePageDoc };
    }

    if (sess.detachHistory !== null) {
      sess.detachHistory();
      sess.detachHistory = null;
    }
    if (sess.activePageDocId !== null) {
      sess.docStore.release(sess.activePageDocId);
      sess.activePageDocId = null;
      sess.activePageDoc = null;
    }

    const doc = await sess.docStore.open(desiredDocId);
    const detach = sess.history.attach(desiredDocId, doc);
    sess.activePageDocId = desiredDocId;
    sess.activePageDoc = doc;
    sess.detachHistory = detach;
    return { sess, docId: desiredDocId, doc };
  }

  target.storage = {
    async reset(dbName = DB_NAME): Promise<void> {
      fault.errorName = null;
      fault.remaining = 0;
      teardownSession();
      await deleteDatabaseByName(globalThis.indexedDB, dbName);
      await ensureSession(dbName);
    },

    async open(pageId = 'e2e-page-1', options?: NenStorageOpenOptions): Promise<void> {
      await ensureOpenPage(pageId, options?.dbName);
    },

    async addStroke(strokeId: string, bytes?: Uint8Array | readonly number[]): Promise<void> {
      const { sess, doc } = await ensureOpenPage(
        session?.activePageDocId !== null && session?.activePageDocId !== undefined
          ? session.activePageDocId.slice(3)
          : 'e2e-page-1',
      );
      const page = pageOf(doc, sess.model);
      const payload = toBytes(bytes);
      sess.history.run(`stroke:${strokeId}`, strokeId, () => {
        page.setStroke(strokeId, payload);
      });
    },

    strokeIds(): Promise<string[]> {
      if (session?.activePageDoc === null || session?.activePageDoc === undefined) {
        return Promise.resolve([]);
      }
      return Promise.resolve(pageOf(session.activePageDoc, session.model).strokeIds().sort());
    },

    async flush(): Promise<void> {
      if (session === null) {
        return;
      }
      await session.docStore.flush();
    },

    status(): SaveStatus {
      return session !== null ? session.docStore.status() : 'saved';
    },

    async opCount(pageId?: string): Promise<number> {
      if (session === null) {
        return 0;
      }
      const targetDocId = pageId !== undefined ? pageDocId(pageId) : session.activePageDocId;
      return session.store.tx(['ops'], 'readonly', async (tx) => {
        if (targetDocId === null) {
          return tx.objectStore('ops').count();
        }
        const range = IDBKeyRange.bound([targetDocId, 0], [targetDocId, Number.MAX_SAFE_INTEGER]);
        return tx.objectStore('ops').index('byDoc').count(range);
      });
    },

    async putBlob(
      data: Uint8Array | readonly number[] | Blob,
      mime = 'application/octet-stream',
    ): Promise<string> {
      const sess = await ensureSession(session?.dbName ?? DB_NAME);
      const blob = data instanceof Blob ? data : new Blob([toBytes(data)], { type: mime });
      return sess.blobStore.put(blob, mime);
    },

    async getBlob(sha256: string): Promise<number[] | null> {
      const sess = await ensureSession(session?.dbName ?? DB_NAME);
      const blob = await sess.blobStore.get(sha256);
      if (blob === null) {
        return null;
      }
      const buf = await blob.arrayBuffer();
      return Array.from(new Uint8Array(buf));
    },

    undo(): boolean {
      if (session === null) {
        return false;
      }
      return session.history.undo() !== null;
    },

    redo(): boolean {
      if (session === null) {
        return false;
      }
      return session.history.redo() !== null;
    },

    failNextTx(errorName: string | null, count = 1): void {
      if (errorName === null || count <= 0) {
        fault.errorName = null;
        fault.remaining = 0;
        return;
      }
      fault.errorName = errorName;
      fault.remaining = count;
    },

    async simulateRemote(strokeId: string, bytes?: Uint8Array | readonly number[]): Promise<void> {
      const { sess, docId } = await ensureOpenPage(
        session?.activePageDocId !== null && session?.activePageDocId !== undefined
          ? session.activePageDocId.slice(3)
          : 'e2e-page-1',
      );
      const remoteDoc = new Y.Doc({ guid: docId, gc: true });
      remoteDoc.clientID = ++remoteClientCounter;
      const payload = toBytes(bytes, 99);
      remoteDoc.transact(() => {
        remoteDoc.getMap('strokes').set(strokeId, payload);
      });
      const updateV2 = Y.encodeStateAsUpdateV2(remoteDoc);
      remoteDoc.destroy();

      await sess.docStore.applyRemote(docId, updateV2, (rec) => rec);
    },
  };
}
