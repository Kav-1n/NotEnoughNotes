import {
  isPurgeValid,
  libraryOf,
  notebookDocId,
  notebookOf,
  orderBetween,
  pageDocId,
  pageOf,
  type LibraryAccessor,
} from '@/model';
import { purgeLocal } from '@/storage/purge';
import { createCanCollect } from '@/sync';
import { createSeededIds } from '@/sync/testing/prng';
import {
  createSimulator,
  type SimDevice,
  type SimDeviceFactory,
  type SimDeviceFactoryInput,
  type SimServices,
  type Simulator,
  type SimulatorOptions,
} from '@/sync/testing/simulator';
import {
  createFakeClock,
  createIsolatedIdb,
  createManualFrames,
  type FakeClock,
  type FaultyIdbController,
  type IsolatedIdb,
} from '../data';
import { createTestServices } from '../services';

/**
 * Device factory and model helpers for the B11 simulator tests (`src/sync/testing/simulator.ts`).
 * Each device runs B2w's `createTestServices` over its own `fake-indexeddb` factory; a restart
 * reopens the same factory, so everything a device committed survives and nothing else does.
 */

type ImmediateFn = (callback: () => void) => unknown;

const nodeSetImmediate = (globalThis as { setImmediate?: ImmediateFn }).setImmediate;

/** One macrotask turn: IndexedDB (`fake-indexeddb`) and WebCrypto callbacks run in between. */
export function yieldTurn(): Promise<void> {
  return new Promise((resolve) => {
    if (nodeSetImmediate !== undefined) {
      nodeSetImmediate(resolve);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export interface SimDeviceFactoryOptions {
  readonly prefix?: string;
  readonly appVersion?: string;
  /**
   * Replaces parts of a device's services before its engine is built (B11-fix ruling 16 tests swap
   * `docStore.recovered()`), for the boot of device `index` with the given `generation`.
   */
  readonly wrapServices?: (services: SimServices, input: SimDeviceFactoryInput) => SimServices;
  /**
   * Called on every boot of device `index` with the fault-injecting IndexedDB wrapper its services run on (a new
   * controller per boot), so a test can fail chosen transactions of that device (Q3 S4, S10).
   */
  readonly onFaultyIdb?: (index: number, controller: FaultyIdbController) => void;
}

/** A `SimDeviceFactory` over `createTestServices`; one IndexedDB per device index. */
export function createSimDeviceFactory(
  clock: FakeClock,
  options: SimDeviceFactoryOptions = {},
): SimDeviceFactory {
  const idbs = new Map<number, IsolatedIdb>();
  return async (input) => {
    const { index, seed, generation } = input;
    let idb = idbs.get(index);
    if (idb === undefined) {
      idb = createIsolatedIdb(`${options.prefix ?? 'nen-sim'}-${String(index)}`);
      idbs.set(index, idb);
    }
    const frames = createManualFrames();
    const handle = await createTestServices({
      indexedDB: idb.indexedDB,
      dbName: idb.name,
      clock,
      frames,
      ids: createSeededIds(seed * 1_000_003 + index * 1_009 + generation * 17 + 1),
      ...(options.appVersion !== undefined ? { appVersion: options.appVersion } : {}),
    });
    const { services } = handle;
    options.onFaultyIdb?.(index, handle.faultyIdb);
    const sim: SimServices = {
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      library: () => services.library.accessor,
      model: services.model,
      hlc: services.hlc,
      ids: services.ids,
      deviceId: services.deviceId,
      scheduler: services.scheduler,
      pumpFrames: () => {
        frames.step();
      },
      dispose: () => handle.dispose(),
    };
    return options.wrapServices?.(sim, input) ?? sim;
  };
}

export interface SimHarnessOptions extends Partial<Omit<SimulatorOptions, 'factory' | 'clock'>> {
  readonly devices: number;
  readonly seed: number;
  readonly clock?: FakeClock;
  readonly prefix?: string;
  readonly wrapServices?: SimDeviceFactoryOptions['wrapServices'];
}

export interface SimHarness {
  readonly sim: Simulator;
  readonly clock: FakeClock;
  readonly factory: SimDeviceFactory;
  /** The fault-injecting IndexedDB wrapper of device `index`'s current boot. */
  readonly faultyIdb: (index: number) => FaultyIdbController;
}

/** Builds a simulator with `devices` fresh devices on a shared fake clock and FakeDrive. */
export async function createSimHarness(options: SimHarnessOptions): Promise<SimHarness> {
  const clock = options.clock ?? createFakeClock();
  const controllers = new Map<number, FaultyIdbController>();
  const factory = createSimDeviceFactory(clock, {
    ...(options.prefix !== undefined ? { prefix: options.prefix } : {}),
    ...(options.wrapServices !== undefined ? { wrapServices: options.wrapServices } : {}),
    onFaultyIdb: (index, controller) => {
      controllers.set(index, controller);
    },
  });
  const {
    clock: _ignoredClock,
    prefix: _ignoredPrefix,
    wrapServices: _ignoredWrap,
    ...rest
  } = options;
  const sim = await createSimulator({ yieldTurn, ...rest, factory, clock });
  const faultyIdb = (index: number): FaultyIdbController => {
    const controller = controllers.get(index);
    if (controller === undefined) {
      throw new Error(`Device ${String(index)} has not booted.`);
    }
    return controller;
  };
  return { sim, clock, factory, faultyIdb };
}

// --- Model helpers (each one flushes to IndexedDB before it resolves) ---

export interface CreatedNotebook {
  readonly notebookId: string;
  readonly pageId: string;
}

/** Opens `lib` on the device, runs `fn` on the library accessor, then flushes. */
export function editLibrary<T>(device: SimDevice, fn: (library: LibraryAccessor) => T): Promise<T> {
  return device.edit('lib', (doc, services) => fn(libraryOf(doc, services.model)));
}

/** A notebook with one page, as B5's "new notebook" creates it. */
export async function createNotebook(
  device: SimDevice,
  title = 'Notebook',
): Promise<CreatedNotebook> {
  const entry = await editLibrary(device, (library) => library.notebooks.create({ title }));
  const notebookId = entry.id;
  const pageId = await device.edit(notebookDocId(notebookId), (doc, services) => {
    const notebook = notebookOf(doc, services.model);
    notebook.ensureMeta({ notebookId });
    return notebook.pages.create().id;
  });
  await device.edit(pageDocId(pageId), (doc, services) => {
    pageOf(doc, services.model).ensureMeta({ notebookId, pageId });
  });
  return { notebookId, pageId };
}

export async function addPage(device: SimDevice, notebookId: string): Promise<string> {
  const pageId = await device.edit(notebookDocId(notebookId), (doc, services) => {
    return notebookOf(doc, services.model).pages.create().id;
  });
  await device.edit(pageDocId(pageId), (doc, services) => {
    pageOf(doc, services.model).ensureMeta({ notebookId, pageId });
  });
  return pageId;
}

/** Deterministic stroke bytes for `strokeId` (B1a never validates them; the oracle compares them). */
export function strokeBytes(strokeId: string, length = 24): Uint8Array {
  const bytes = new Uint8Array(length);
  let hash = 2_166_136_261;
  for (let i = 0; i < strokeId.length; i++) {
    hash = Math.imul(hash ^ strokeId.charCodeAt(i), 16_777_619) >>> 0;
  }
  for (let i = 0; i < length; i++) {
    hash = Math.imul(hash ^ i, 16_777_619) >>> 0;
    bytes[i] = hash & 0xff;
  }
  return bytes;
}

export async function addStroke(
  device: SimDevice,
  pageId: string,
  strokeId: string,
  bytes: Uint8Array = strokeBytes(strokeId),
): Promise<void> {
  await device.edit(pageDocId(pageId), (doc, services) => {
    pageOf(doc, services.model).setStroke(strokeId, bytes);
  });
}

export async function eraseStroke(
  device: SimDevice,
  pageId: string,
  strokeId: string,
): Promise<void> {
  await device.edit(pageDocId(pageId), (doc, services) => {
    pageOf(doc, services.model).deleteStroke(strokeId);
  });
}

/** Moves `pageId` to the front (`toFront`) or the end of the notebook's live pages. */
export async function movePage(
  device: SimDevice,
  notebookId: string,
  pageId: string,
  toFront: boolean,
): Promise<void> {
  await device.edit(notebookDocId(notebookId), (doc, services) => {
    const pages = notebookOf(doc, services.model).pages;
    const live = pages.list().filter((page) => page.id !== pageId);
    const order = toFront
      ? orderBetween(null, live[0]?.order ?? null)
      : orderBetween(live.at(-1)?.order ?? null, null);
    pages.move(pageId, order);
  });
}

export async function trashPage(
  device: SimDevice,
  notebookId: string,
  pageId: string,
): Promise<void> {
  await device.edit(notebookDocId(notebookId), (doc, services) => {
    notebookOf(doc, services.model).pages.trash(pageId);
  });
}

export async function restorePage(
  device: SimDevice,
  notebookId: string,
  pageId: string,
): Promise<void> {
  await device.edit(notebookDocId(notebookId), (doc, services) => {
    notebookOf(doc, services.model).pages.restore(pageId);
  });
}

export async function trashNotebook(device: SimDevice, notebookId: string): Promise<void> {
  await editLibrary(device, (library) => {
    library.trash({ kind: 'notebook', id: notebookId });
  });
}

export async function restoreNotebook(device: SimDevice, notebookId: string): Promise<void> {
  await editLibrary(device, (library) => {
    library.restore({ kind: 'notebook', id: notebookId });
  });
}

export async function addText(device: SimDevice, pageId: string, x = 10): Promise<string> {
  return device.edit(pageDocId(pageId), (doc, services) => {
    return pageOf(doc, services.model).createItem({
      kind: 'text',
      frame: { x, y: 20, w: 200, h: 40, rot: 0 },
    }).id;
  });
}

export const IMAGE_MIME = 'image/png';

/** Stores `bytes` as a blob, registers the asset on the notebook and places it on the page. */
export async function addImage(
  sim: Simulator,
  device: SimDevice,
  notebookId: string,
  pageId: string,
  bytes: Uint8Array,
): Promise<string> {
  const services = device.services();
  const blob = new Blob([bytes.slice().buffer], { type: IMAGE_MIME });
  const sha = await sim.drain(services.blobStore.put(blob, IMAGE_MIME), 'blob put');
  await device.edit(notebookDocId(notebookId), (doc, current) => {
    notebookOf(doc, current.model).registerAsset({
      sha256: sha,
      kind: 'image',
      mime: IMAGE_MIME,
      bytes: bytes.byteLength,
    });
  });
  await device.edit(pageDocId(pageId), (doc, current) => {
    pageOf(doc, current.model).createItem({
      kind: 'image',
      frame: { x: 40, y: 40, w: 120, h: 80, rot: 0 },
      blob: sha,
      px: { w: 120, h: 80 },
      mime: IMAGE_MIME,
    });
  });
  return sha;
}

/** B9's "Delete forever": mark purged, flush, then purge locally (§10). */
export async function purgeNotebook(
  sim: Simulator,
  device: SimDevice,
  notebookId: string,
): Promise<void> {
  await editLibrary(device, (library) => {
    library.markPurged({ kind: 'notebook', id: notebookId });
  });
  const services = device.services();
  await sim.drain(
    purgeLocal(
      {
        store: services.store,
        docStore: services.docStore,
        model: services.model,
        scheduler: services.scheduler,
        canCollect: createCanCollect(services.store),
      },
      { kind: 'notebook', notebookId },
    ),
    'purgeLocal',
  );
}

/** B9's "Delete page forever". */
export async function purgePage(
  sim: Simulator,
  device: SimDevice,
  notebookId: string,
  pageId: string,
): Promise<void> {
  await device.edit(notebookDocId(notebookId), (doc, services) => {
    notebookOf(doc, services.model).pages.markPurged(pageId);
  });
  const services = device.services();
  await sim.drain(
    purgeLocal(
      {
        store: services.store,
        docStore: services.docStore,
        model: services.model,
        scheduler: services.scheduler,
        canCollect: createCanCollect(services.store),
      },
      { kind: 'page', notebookId, pageId },
    ),
    'purgeLocal',
  );
}

/** Stroke ids and bytes on a page as `device` sees it. */
export async function readStrokes(
  device: SimDevice,
  pageId: string,
): Promise<Map<string, Uint8Array>> {
  return device.edit(pageDocId(pageId), (doc, services) => {
    const page = pageOf(doc, services.model);
    const out = new Map<string, Uint8Array>();
    for (const id of page.strokeIds()) {
      const bytes = page.stroke(id);
      if (bytes !== null) {
        out.set(id, bytes);
      }
    }
    return out;
  });
}

/** Live (untrashed) page ids of a notebook, in order, as `device` sees it. */
export async function readPages(device: SimDevice, notebookId: string): Promise<string[]> {
  return device.edit(notebookDocId(notebookId), (doc, services) => {
    return notebookOf(doc, services.model)
      .pages.list()
      .map((page) => page.id);
  });
}

/**
 * Every stroke on every page of every notebook the device holds, trashed included and validly
 * purged excluded, by stroke id (a recovered copy keeps stroke ids under new page ids).
 */
export async function allStrokes(device: SimDevice): Promise<Map<string, Uint8Array[]>> {
  const out = new Map<string, Uint8Array[]>();
  const notebookIds = await editLibrary(device, (library) =>
    library.notebooks
      .list({ includeTrashed: true, includePurged: true })
      .filter((entry) => !isPurgeValid(entry))
      .map((entry) => entry.id),
  );
  for (const notebookId of notebookIds) {
    const pageIds = await device.edit(notebookDocId(notebookId), (doc, services) =>
      notebookOf(doc, services.model)
        .pages.list({ includeTrashed: true, includePurged: true })
        .filter((page) => !isPurgeValid(page))
        .map((page) => page.id),
    );
    for (const pageId of pageIds) {
      for (const [id, bytes] of await readStrokes(device, pageId)) {
        const list = out.get(id) ?? [];
        list.push(bytes);
        out.set(id, list);
      }
    }
  }
  return out;
}
