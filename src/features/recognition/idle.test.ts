import { afterEach, describe, expect, it } from 'vitest';
import { decodeStroke, encodeStroke } from '@/ink';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import type { LocalStore } from '@/storage';
import { makeStroke } from '@/test/ink/fixtures';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createIdleRecognizer, type HwrMessage, type IdleRecognizer } from './idle';
import { hwrKey, readMarker, readPageLines } from './store';
import type { RecognitionProgress } from './types';
import type { SegmentedLine, StrokeBytes } from './protocol';

const MODEL = 'trocr@2';

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const handles: TestServicesHandle[] = [];
const recognizers: IdleRecognizer[] = [];

afterEach(async () => {
  for (const recognizer of recognizers.splice(0)) recognizer.dispose();
  for (const handle of handles.splice(0)) await handle.dispose();
});

async function services(): Promise<TestServicesHandle> {
  const handle = await createTestServices();
  handles.push(handle);
  return handle;
}

async function drive(handle: TestServicesHandle, promise: Promise<unknown>): Promise<void> {
  const state: { done: boolean; error?: unknown } = { done: false };
  promise.then(
    () => {
      state.done = true;
    },
    (error: unknown) => {
      state.done = true;
      state.error = error;
    },
  );
  for (let i = 0; i < 400 && !state.done; i++) {
    await tick();
    handle.frames.step();
  }
  if (!state.done) throw new Error('drive: still pending');
  if ('error' in state)
    throw state.error instanceof Error ? state.error : new Error('drive failed');
}

/** A three-sample stroke whose first x names it in the fake recogniser's text. */
function strokeAt(x: number): Uint8Array {
  return encodeStroke(makeStroke({ x: [x, x + 6, x + 10], y: [0, 12, 4] }));
}

async function editPage(
  handle: TestServicesHandle,
  pageId: string,
  edit: { readonly add?: Readonly<Record<string, number>>; readonly remove?: readonly string[] },
): Promise<void> {
  const { docStore, model } = handle.services;
  const doc = await docStore.open(pageDocId(pageId));
  const page = pageOf(doc, model);
  for (const [id, x] of Object.entries(edit.add ?? {})) page.setStroke(id, strokeAt(x));
  for (const id of edit.remove ?? []) page.deleteStroke(id);
  docStore.release(pageDocId(pageId));
}

interface PageSeed {
  readonly id: string;
  /** Stroke id → first x. The fake segmenter puts strokes `<line>-<n>` on line `<line>`. */
  readonly strokes?: Readonly<Record<string, number>>;
}

async function addNotebook(
  handle: TestServicesHandle,
  title: string,
  pages: readonly PageSeed[],
): Promise<string> {
  const { docStore, model, library } = handle.services;
  const entry = library.accessor.notebooks.create({ title });
  const doc = await docStore.open(notebookDocId(entry.id));
  const notebook = notebookOf(doc, model);
  notebook.ensureMeta({ notebookId: entry.id });
  for (const page of pages) notebook.pages.create({ id: page.id });
  docStore.release(notebookDocId(entry.id));
  for (const page of pages) {
    if (page.strokes !== undefined) await editPage(handle, page.id, { add: page.strokes });
  }
  await drive(handle, docStore.flush());
  return entry.id;
}

async function writeLine(
  handle: TestServicesHandle,
  pageId: string,
  hash: string,
  line: { readonly model: string; readonly text: string },
): Promise<void> {
  await handle.services.store.tx(['derived'], 'readwrite', (t) =>
    t
      .objectStore('derived')
      .put(
        { v: 1, ...line, bounds: { x: 0, y: 0, w: 10, h: 10 }, strokeIds: [] },
        hwrKey(pageId, hash),
      ),
  );
}

async function texts(handle: TestServicesHandle, pageId: string): Promise<Map<string, string>> {
  const lines = await readPageLines(handle.services.store, pageId);
  return new Map([...lines].map(([hash, line]) => [hash, line.text]));
}

/** Lines by id prefix (`a-1`, `a-2` → line `a`); the hash names the line and its strokes. */
function segmentByPrefix(strokes: readonly StrokeBytes[]): SegmentedLine[] {
  const groups = new Map<string, string[]>();
  for (const { id } of strokes) {
    const key = id.split('-')[0] ?? id;
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, ids]) => {
      const strokeIds = [...ids].sort();
      return {
        strokeIds,
        bounds: { x: 0, y: 0, w: 10, h: 10 },
        hash: `${key}:${strokeIds.join(',')}`,
      };
    });
}

/** The fake recogniser's text: the first x of every stroke. */
function textOf(records: readonly Uint8Array[]): string {
  return records
    .map((bytes) => {
      const decoded = decodeStroke(bytes);
      return decoded.ok ? String(decoded.stroke.samples.x[0]) : '?';
    })
    .join(' ');
}

/** A store whose read-write transactions a test counts or fails. */
function wrapStore(store: LocalStore, options: { failWrite?: (n: number) => boolean } = {}) {
  let writes = 0;
  const tx: LocalStore['tx'] = (stores, mode, fn, opts) => {
    if (mode === 'readwrite') {
      writes += 1;
      if (options.failWrite?.(writes) === true) {
        return Promise.reject(new DOMException('disk full', 'QuotaExceededError'));
      }
    }
    return store.tx(stores, mode, fn, opts);
  };
  return {
    store: Object.assign(Object.create(store) as LocalStore, { tx }),
    writes: (): number => writes,
  };
}

interface RigOptions {
  readonly modelId?: string;
  readonly store?: LocalStore;
  readonly recovered?: Promise<boolean>;
  /** Replaces the fake recogniser's reply (gets the text it would return). */
  readonly recognize?: (text: string) => Promise<string | null>;
}

function createRig(handle: TestServicesHandle, options: RigOptions = {}) {
  const s = handle.services;
  const opened: string[] = [];
  const segmented: string[][] = [];
  const recognized: string[] = [];
  const posted: HwrMessage[] = [];
  const progress: (RecognitionProgress | null)[] = [];
  const stopped: unknown[] = [];
  const recognizer = createIdleRecognizer({
    docStore: {
      open: (docId) => {
        opened.push(docId);
        return s.docStore.open(docId);
      },
      release: (docId) => {
        s.docStore.release(docId);
      },
      subscribeCommitted: (cb) => s.docStore.subscribeCommitted(cb),
      recovered: () => options.recovered ?? s.docStore.recovered(),
    },
    store: options.store ?? s.store,
    model: s.model,
    library: s.library,
    session: s.session,
    scheduler: s.scheduler,
    modelId: options.modelId ?? MODEL,
    segment: (strokes) => {
      segmented.push(strokes.map((stroke) => stroke.id).sort());
      return Promise.resolve(segmentByPrefix(strokes));
    },
    recognize: (records) => {
      const text = textOf(records);
      recognized.push(text);
      return options.recognize?.(text) ?? Promise.resolve(text);
    },
    post: (message) => {
      posted.push(message);
    },
    onProgress: (next) => {
      progress.push(next);
    },
    onStopped: (error) => {
      stopped.push(error);
    },
  });
  recognizers.push(recognizer);
  const settle = async (rounds = 60): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
      await tick();
      handle.frames.step();
    }
  };
  const until = async (condition: () => boolean, rounds = 600): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
      if (condition()) return;
      await tick();
      handle.frames.step();
    }
    throw new Error('until: condition not met');
  };
  /** Passes that ended (the queue emptied after work). */
  const passes = (): number => progress.filter((entry) => entry === null).length;
  return {
    recognizer,
    opened,
    segmented,
    recognized,
    posted,
    progress,
    stopped,
    settle,
    until,
    passes,
    /** Waits until one more pass has ended than `after` (default: none yet). */
    idle: async (after = 0): Promise<void> => {
      await until(() => passes() > after);
      await settle(5);
    },
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('idle recognition', () => {
  it('waits for recovery, then recognises each missing line once, writes it and posts its page', async () => {
    const handle = await services();
    const notebookId = await addNotebook(handle, 'Biology', [
      { id: 'p1', strokes: { 'a-1': 100, 'a-2': 110, 'b-1': 200 } },
      { id: 'p2' },
    ]);
    const recovery = deferred<boolean>();
    const rig = createRig(handle, { recovered: recovery.promise });
    await rig.settle(20);
    expect(rig.opened).toEqual([]);

    recovery.resolve(true);
    await rig.idle();
    expect(rig.recognized).toEqual(['100 110', '200']);
    // A page without ink never reaches the worker.
    expect(rig.segmented).toEqual([['a-1', 'a-2', 'b-1']]);
    const lines = await readPageLines(handle.services.store, 'p1');
    expect([...lines.values()]).toEqual([
      {
        v: 1,
        model: MODEL,
        text: '100 110',
        bounds: { x: 0, y: 0, w: 10, h: 10 },
        strokeIds: ['a-1', 'a-2'],
      },
      { v: 1, model: MODEL, text: '200', bounds: { x: 0, y: 0, w: 10, h: 10 }, strokeIds: ['b-1'] },
    ]);
    expect(rig.posted).toEqual([
      { type: 'hwr', pageId: 'p1' },
      { type: 'hwr', pageId: 'p1' },
    ]);
    expect(rig.progress).toEqual([{ done: 0, total: 2 }, { done: 1, total: 2 }, null]);
    const marker = await readMarker(handle.services.store, notebookId);
    expect(marker).toEqual({
      v: 1,
      model: MODEL,
      modified: handle.services.library.accessor.notebooks.get(notebookId)?.modified,
    });
  });

  it('reuses lines of the current model, re-recognises other models and drops stale lines with the first write', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', strokes: { 'a-1': 100, 'b-1': 200 } }]);
    await writeLine(handle, 'p1', 'a:a-1', { model: MODEL, text: 'cached' });
    await writeLine(handle, 'p1', 'b:b-1', { model: 'trocr@1', text: 'older model' });
    await writeLine(handle, 'p1', 'c:c-1', { model: MODEL, text: 'erased' });
    const wrapped = wrapStore(handle.services.store);
    const rig = createRig(handle, { store: wrapped.store });
    await rig.idle();

    expect(rig.recognized).toEqual(['200']);
    expect(await texts(handle, 'p1')).toEqual(
      new Map([
        ['a:a-1', 'cached'],
        ['b:b-1', '200'],
      ]),
    );
    // One transaction writes the line and deletes the stale one; the second is the notebook marker.
    expect(wrapped.writes()).toBe(2);
  });

  it('drops every line of a page whose ink is gone without starting the worker', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1' }]);
    await writeLine(handle, 'p1', 'a:a-1', { model: MODEL, text: 'erased' });
    const rig = createRig(handle);
    await rig.idle();

    expect(rig.segmented).toEqual([]);
    expect(rig.recognized).toEqual([]);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(rig.posted).toEqual([{ type: 'hwr', pageId: 'p1' }]);
  });

  it('recognises the open notebook first, also when it changes during the pass', async () => {
    const handle = await services();
    const { library } = handle.services;
    const alpha = await addNotebook(handle, 'Alpha', [{ id: 'pa', strokes: { 'a-1': 100 } }]);
    const beta = await addNotebook(handle, 'Beta', [{ id: 'pb', strokes: { 'a-1': 200 } }]);
    const gamma = await addNotebook(handle, 'Gamma', [{ id: 'pc', strokes: { 'a-1': 300 } }]);
    const now = handle.clock.now();
    library.accessor.touchModified(alpha, now + 1_000);
    library.accessor.touchModified(beta, now + 3_000);
    library.accessor.touchModified(gamma, now + 2_000);
    handle.setCurrentNotebookId(alpha);
    const first = deferred<string | null>();
    let calls = 0;
    const rig = createRig(handle, {
      recognize: (text) => (++calls === 1 ? first.promise : Promise.resolve(text)),
    });
    await rig.until(() => rig.recognized.length === 1);
    // The open notebook first, before the most recently modified one.
    expect(rig.recognized).toEqual(['100']);

    handle.setCurrentNotebookId(gamma);
    first.resolve('100');
    await rig.idle();
    expect(rig.recognized).toEqual(['100', '300', '200']);
  });

  it('recognises a committed page first, only its new lines, and drops the lines whose ink is gone', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', strokes: { 'a-1': 100, 'b-1': 200 } }]);
    const wrapped = wrapStore(handle.services.store);
    const rig = createRig(handle, { store: wrapped.store });
    await rig.idle();
    expect(rig.recognized).toEqual(['100', '200']);
    const writes = wrapped.writes();

    await editPage(handle, 'p1', { add: { 'c-1': 300 }, remove: ['a-1'] });
    await drive(handle, handle.services.docStore.flush());
    await rig.idle(1);
    expect(rig.recognized).toEqual(['100', '200', '300']);
    expect(await texts(handle, 'p1')).toEqual(
      new Map([
        ['b:b-1', '200'],
        ['c:c-1', '300'],
      ]),
    );
    // The new line and the stale delete share one transaction; a committed page writes no marker.
    expect(wrapped.writes() - writes).toBe(1);
  });

  it('skips a notebook whose pass marker matches, and rescans it after a change or with another model', async () => {
    const handle = await services();
    const { library } = handle.services;
    const notebookId = await addNotebook(handle, 'Biology', [
      { id: 'p1', strokes: { 'a-1': 100 } },
    ]);
    const first = createRig(handle);
    await first.idle();
    first.recognizer.dispose();

    const second = createRig(handle);
    await second.settle(100);
    expect(second.opened).toEqual([]);
    expect(second.progress).toEqual([]);
    second.recognizer.dispose();

    library.accessor.touchModified(notebookId, handle.clock.now() + 60_000);
    const third = createRig(handle);
    await third.idle();
    expect(third.segmented).toEqual([['a-1']]);
    expect(third.recognized).toEqual([]);
    third.recognizer.dispose();

    const fourth = createRig(handle, { modelId: 'trocr@3' });
    await fourth.idle();
    expect(fourth.recognized).toEqual(['100']);
    expect((await readMarker(handle.services.store, notebookId))?.model).toBe('trocr@3');
  });

  it('skips trashed notebooks', async () => {
    const handle = await services();
    const notebookId = await addNotebook(handle, 'Old', [{ id: 'p1', strokes: { 'a-1': 100 } }]);
    handle.services.library.accessor.notebooks.trash(notebookId);
    const rig = createRig(handle);
    await rig.settle(100);
    expect(rig.opened).toEqual([]);
  });

  it('skips a page whose line failed until the page changes, and leaves the notebook unmarked', async () => {
    const handle = await services();
    const notebookId = await addNotebook(handle, 'Biology', [
      { id: 'p1', strokes: { 'a-1': 100 } },
      { id: 'p2', strokes: { 'a-1': 200 } },
    ]);
    let failures = 1;
    const rig = createRig(handle, {
      recognize: (text) => Promise.resolve(text === '100' && failures-- > 0 ? null : text),
    });
    await rig.idle();
    expect(rig.recognized).toEqual(['100', '200']);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(await texts(handle, 'p2')).toEqual(new Map([['a:a-1', '200']]));
    expect(await readMarker(handle.services.store, notebookId)).toBeNull();
    expect(rig.stopped).toEqual([]);

    await editPage(handle, 'p1', { add: { 'b-1': 300 } });
    await drive(handle, handle.services.docStore.flush());
    await rig.idle(1);
    expect(rig.recognized).toEqual(['100', '200', '100', '300']);
    expect(await texts(handle, 'p1')).toEqual(
      new Map([
        ['a:a-1', '100'],
        ['b:b-1', '300'],
      ]),
    );
  });

  it('skips a page whose write fails and carries on with the next one', async () => {
    const handle = await services();
    const notebookId = await addNotebook(handle, 'Biology', [
      { id: 'p1', strokes: { 'a-1': 100 } },
      { id: 'p2', strokes: { 'a-1': 200 } },
    ]);
    const wrapped = wrapStore(handle.services.store, { failWrite: (n) => n === 1 });
    const rig = createRig(handle, { store: wrapped.store });
    await rig.idle();
    expect(rig.recognized).toEqual(['100', '200']);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(await texts(handle, 'p2')).toEqual(new Map([['a:a-1', '200']]));
    expect(await readMarker(handle.services.store, notebookId)).toBeNull();
    expect(rig.stopped).toEqual([]);
  });

  it('reads, recognises and writes nothing while a stroke is in contact (E4)', async () => {
    const handle = await services();
    const { scheduler, store } = handle.services;
    await addNotebook(handle, 'Biology', [{ id: 'p1', strokes: { 'a-1': 100, 'b-1': 200 } }]);
    let endContact = scheduler.beginContact();
    const first = deferred<string | null>();
    let calls = 0;
    const rig = createRig(handle, {
      recognize: (text) => (++calls === 1 ? first.promise : Promise.resolve(text)),
    });
    await rig.settle(40);
    expect(rig.opened).toEqual([]);

    endContact();
    handle.clock.advance(1_999);
    await rig.settle(40);
    expect(rig.opened).toEqual([]);

    handle.clock.advance(1);
    await rig.until(() => rig.recognized.length === 1);
    // A stroke starts while the first line is in the worker: its result waits for the quiet period.
    endContact = scheduler.beginContact();
    first.resolve('100');
    await rig.settle(40);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(rig.recognized).toEqual(['100']);

    endContact();
    handle.clock.advance(2_000);
    await rig.idle();
    expect(rig.recognized).toEqual(['100', '200']);
    expect((await readPageLines(store, 'p1')).size).toBe(2);
  });

  it('stops when recognition cannot go on and reports why', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [
      { id: 'p1', strokes: { 'a-1': 100 } },
      { id: 'p2', strokes: { 'a-1': 200 } },
    ]);
    const reason = new Error('recognition: worker unavailable');
    const rig = createRig(handle, { recognize: () => Promise.reject(reason) });
    await rig.until(() => rig.stopped.length === 1);
    await rig.settle(20);
    expect(rig.stopped).toEqual([reason]);
    expect(rig.recognized).toEqual(['100']);
    expect(rig.posted).toEqual([]);
    expect(rig.progress.at(-1)).toBeNull();

    // A stopped pump no longer follows commits.
    await editPage(handle, 'p1', { add: { 'b-1': 300 } });
    await drive(handle, handle.services.docStore.flush());
    await rig.settle(40);
    expect(rig.recognized).toEqual(['100']);
  });

  it('writes and posts nothing once disposed, even when a line finishes later', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', strokes: { 'a-1': 100 } }]);
    const pending = deferred<string | null>();
    const rig = createRig(handle, { recognize: () => pending.promise });
    await rig.until(() => rig.recognized.length === 1);
    rig.recognizer.dispose();
    pending.resolve('100');
    await rig.settle(40);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(rig.posted).toEqual([]);
    expect(rig.stopped).toEqual([]);
    expect(rig.progress.at(-1)).toBeNull();
  });
});
