import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageHold, SelectionInput, SelectionSnapshot } from '@/engine/types';
import type * as TextModule from '@/features/text';
import { encodeStroke, SHAPE_KIND, TOOL, type Rect, type StrokeData, type ToolCode } from '@/ink';
import type { CreateItemInput, ItemRecord, PageAccessor } from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { makeStroke } from '@/test/ink/fixtures';
import { t } from '@/ui/strings';
import { CONVERT_LINE_HEIGHT, CONVERT_MIN_WIDTH_PT } from './constants';
import {
  bindConvert,
  convertControllerOf,
  createConvertController,
  subscribeConvertBinding,
  writingStrokeIds,
  type ConvertController,
  type ConvertDeps,
  type ConvertHost,
} from './convert';
import { writePageLines } from './store';
import type { HwrLine, RecognitionState, SegmentedLine, StrokeBytes } from './types';

/** What Convert passed to B5's `buildTextContent`, and the fragment it got back. */
const built = vi.hoisted(() => [] as { text: string; fragment: unknown }[]);

vi.mock('@/features/text', async (importOriginal) => {
  const actual = await importOriginal<typeof TextModule>();
  return {
    ...actual,
    buildTextContent: (input: string) => {
      const fragment = actual.buildTextContent(input);
      built.push({ text: input, fragment });
      return fragment;
    },
  };
});

const MODEL = {
  id: 'trocr-small-handwritten',
  revision: 'rev1',
  bytes: 10,
  installedAt: 1,
};
const READY: RecognitionState = { kind: 'ready', model: MODEL };
const OFF: RecognitionState = { kind: 'off', missing: false };
const PAGE = 'p1';

const BASE_SNAPSHOT: SelectionSnapshot = {
  empty: true,
  pageId: null,
  strokeIds: [],
  itemIds: [],
  bounds: null,
  kinds: [],
  hasInk: false,
  hasPen: false,
  highlighterOnly: false,
  penWidth: null,
  inkColor: null,
  shape: null,
  phase: 'idle',
  preview: null,
  shapeDraft: null,
  filtersActive: false,
};

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** Resolves when `check` holds, polling the microtask and timer queues (a fake IndexedDB answers on timers). */
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1) await flush();
  expect(check()).toBe(true);
}

interface Line {
  readonly ids: readonly string[];
  readonly bounds: Rect;
  readonly hash: string;
}

function lineOf(l: Line): SegmentedLine {
  return { strokeIds: l.ids, bounds: l.bounds, hash: l.hash };
}

const LINE_1: Line = { ids: ['a', 'b'], bounds: { x: 10, y: 20, w: 100, h: 30 }, hash: 'h1' };
const LINE_2: Line = { ids: ['c'], bounds: { x: 12, y: 60, w: 60, h: 28 }, hash: 'h2' };

interface Harness {
  readonly controller: ConvertController;
  readonly host: ConvertHost;
  readonly client: ConvertDeps['client'] & {
    setState(next: RecognitionState): void;
    held(): number;
  };
  readonly announced: string[];
  readonly edits: { pageId: string; label: string }[];
  readonly created: CreateItemInput[];
  readonly deleted: string[];
  readonly selectionSets: SelectionInput[];
  readonly releases: () => number;
  readonly holds: () => number;
  readonly enabledChanges: () => number;
  select(patch: Partial<SelectionSnapshot>): void;
  setReadOnly(value: boolean): void;
  setOnline(value: boolean): void;
  setEditFails(value: boolean): void;
  setPageOpen(value: boolean): void;
  readonly segment: ReturnType<
    typeof vi.fn<(strokes: readonly StrokeBytes[]) => Promise<readonly SegmentedLine[] | null>>
  >;
  readonly recognizeLine: ReturnType<
    typeof vi.fn<
      (line: { strokes: readonly Uint8Array[] }, priority?: string) => Promise<string | null>
    >
  >;
}

let handle: TestServicesHandle;

beforeEach(async () => {
  built.length = 0;
  handle = await createTestServices();
});

afterEach(async () => {
  await handle.dispose();
});

function stroke(tool: ToolCode, x: number, shape = false): StrokeData {
  const data = makeStroke({ tool, x: [x, x + 6, x + 10], y: [0, 12, 4] });
  return shape ? { ...data, shape: { kind: SHAPE_KIND.line, params: [x, 0, x + 10, 4] } } : data;
}

function setup(
  options: {
    state?: RecognitionState;
    strokes?: Record<string, StrokeData>;
    lines?: readonly Line[] | null;
    texts?: readonly (string | null)[];
  } = {},
): Harness {
  const data = new Map<string, StrokeData>(
    Object.entries(
      options.strokes ?? {
        a: stroke(TOOL.ballpoint, 0),
        b: stroke(TOOL.fountain, 20),
        c: stroke(TOOL.pencil, 40),
      },
    ),
  );
  const bytes = new Map<string, Uint8Array>(
    [...data].map(([id, s]) => [id, encodeStroke(s)] as const),
  );
  let state = options.state ?? READY;
  const clientListeners = new Set<() => void>();
  let held = 0;
  const texts = [...(options.texts ?? ['hello world', 'second line'])];
  const lines = options.lines === undefined ? [LINE_1, LINE_2] : options.lines;
  const segment = vi.fn<
    (strokes: readonly StrokeBytes[]) => Promise<readonly SegmentedLine[] | null>
  >(() => Promise.resolve(lines === null ? null : lines.map(lineOf)));
  const recognizeLine = vi.fn<
    (line: { strokes: readonly Uint8Array[] }, priority?: string) => Promise<string | null>
  >(() => Promise.resolve(texts.length > 0 ? (texts.shift() ?? null) : 'more'));
  const client: Harness['client'] = {
    state: () => state,
    subscribe(listener) {
      clientListeners.add(listener);
      return () => {
        clientListeners.delete(listener);
      };
    },
    downloadBytes: 83_000_000,
    download: vi.fn(() => Promise.resolve()),
    cancel: vi.fn(),
    segment,
    recognizeLine,
    trackConvert<T>(work: Promise<T>): Promise<T> {
      held += 1;
      void work.then(() => {
        held -= 1;
      });
      return work;
    },
    setState(next) {
      state = next;
      for (const listener of [...clientListeners]) listener();
    },
    held: () => held,
  };

  let selection: SelectionSnapshot = {
    ...BASE_SNAPSHOT,
    empty: false,
    pageId: PAGE,
    strokeIds: [...data.keys()],
    hasInk: true,
    hasPen: true,
    bounds: { x: 10, y: 20, w: 100, h: 70 },
  };
  const selectionListeners = new Set<() => void>();
  const statusListeners = new Set<() => void>();
  const emit = (set: Set<() => void>): void => {
    for (const listener of [...set]) listener();
  };
  let readOnly = false;
  let online = true;
  let editFails = false;
  let pageOpen = true;
  let releases = 0;
  let holds = 0;
  let enabledChanges = 0;
  const announced: string[] = [];
  const edits: { pageId: string; label: string }[] = [];
  const created: CreateItemInput[] = [];
  const deleted: string[] = [];
  const selectionSets: SelectionInput[] = [];

  const accessor = {
    stroke: (id: string) => bytes.get(id) ?? null,
    deleteStroke: (id: string) => {
      bytes.delete(id);
      deleted.push(id);
      // B3s prunes deleted strokes from the selection as the edit runs.
      selection = { ...selection, strokeIds: selection.strokeIds.filter((s) => s !== id) };
      emit(selectionListeners);
    },
    createItem: (input: CreateItemInput) => {
      created.push(input);
      return { id: `item-${String(created.length)}`, kind: input.kind } as unknown as ItemRecord;
    },
  } as unknown as PageAccessor;

  const host: ConvertHost = {
    selection: {
      get: () => selection,
      set(input) {
        selectionSets.push(input);
        selection = { ...selection, ...input };
        emit(selectionListeners);
      },
      subscribe(listener) {
        selectionListeners.add(listener);
        return () => {
          selectionListeners.delete(listener);
        };
      },
    },
    hit: { stroke: (_pageId, id) => data.get(id) ?? null },
    pages: {
      page: (pageId) => (pageOpen && pageId === PAGE ? accessor : null),
      edit<T>(pageId: string, label: string, fn: (page: PageAccessor) => T) {
        edits.push({ pageId, label });
        if (editFails || !pageOpen) return null;
        return { value: fn(accessor) };
      },
      hold(): PageHold {
        holds += 1;
        return {
          ready: Promise.resolve(pageOpen ? accessor : null),
          release: () => {
            releases += 1;
          },
        };
      },
    },
    camera: { toClient: (_pageId, pt) => ({ x: pt.x * 2 + 5, y: pt.y * 2 + 7 }) },
    prefs: {
      get: (() => ({
        v: 1,
        face: 'newsreader',
        size: 20,
        color: '#123456',
      })) as ConvertHost['prefs']['get'],
    },
    readOnly: () => readOnly,
    subscribeStatus(listener) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
    announce: (message) => {
      announced.push(message);
    },
  };

  const controller = createConvertController(
    host,
    { client, store: handle.services.store, online: () => online },
    () => {
      enabledChanges += 1;
    },
  );

  return {
    controller,
    host,
    client,
    announced,
    edits,
    created,
    deleted,
    selectionSets,
    releases: () => releases,
    holds: () => holds,
    enabledChanges: () => enabledChanges,
    select(patch) {
      selection = { ...selection, ...patch };
      emit(selectionListeners);
    },
    setReadOnly(value) {
      readOnly = value;
      emit(statusListeners);
    },
    setOnline(value) {
      online = value;
    },
    setEditFails(value) {
      editFails = value;
    },
    setPageOpen(value) {
      pageOpen = value;
    },
    segment,
    recognizeLine,
  };
}

/** The text Convert built the box from, after checking the box holds that fragment. */
function textOf(input: CreateItemInput | undefined): string | null {
  if (input === undefined || !('content' in input)) return null;
  const entry = built.find((b) => b.fragment === input.content);
  return entry?.text ?? null;
}

function line(model: string, text: string, ids: readonly string[]): HwrLine {
  return { v: 1, model, text, bounds: { x: 0, y: 0, w: 1, h: 1 }, strokeIds: ids };
}

async function toPreview(h: Harness): Promise<void> {
  h.controller.start();
  await until(() => h.controller.getSnapshot().phase === 'preview');
}

describe('writingStrokeIds', () => {
  it('keeps pens and pencil without a shape fit', () => {
    const h = setup({
      strokes: {
        pen: stroke(TOOL.ballpoint, 0),
        hl: stroke(TOOL.highlighter, 10),
        tape: stroke(TOOL.tape, 20),
        shape: stroke(TOOL.fineliner, 30, true),
        pencil: stroke(TOOL.pencil, 40),
      },
    });
    expect(writingStrokeIds(h.host.selection.get(), h.host.hit)).toEqual(['pen', 'pencil']);
  });

  it('is empty without a pen stroke or a page', () => {
    const h = setup();
    h.select({ hasPen: false });
    expect(writingStrokeIds(h.host.selection.get(), h.host.hit)).toEqual([]);
    h.select({ hasPen: true, pageId: null });
    expect(writingStrokeIds(h.host.selection.get(), h.host.hit)).toEqual([]);
  });
});

describe('Convert enabled', () => {
  it('needs writing strokes, an idle selection, a writable notebook and no running convert', async () => {
    const h = setup();
    expect(h.controller.canStart()).toBe(true);
    h.select({ phase: 'transform' });
    expect(h.controller.canStart()).toBe(false);
    h.select({ phase: 'idle' });
    h.setReadOnly(true);
    expect(h.controller.canStart()).toBe(false);
    h.setReadOnly(false);
    h.select({ strokeIds: ['missing'] });
    expect(h.controller.canStart()).toBe(false);
    h.select({ strokeIds: ['a'] });
    expect(h.controller.canStart()).toBe(true);
    h.controller.start();
    expect(h.controller.canStart()).toBe(false);
    await until(() => h.controller.getSnapshot().phase === 'preview');
    h.controller.dismiss();
    expect(h.controller.canStart()).toBe(true);
  });

  it('is off for a highlighter-only or empty selection', () => {
    const h = setup({ strokes: { hl: stroke(TOOL.highlighter, 0) } });
    expect(h.controller.canStart()).toBe(false);
    h.select({ ...BASE_SNAPSHOT });
    expect(h.controller.canStart()).toBe(false);
  });

  it('reports each flip once, not every selection change', () => {
    const h = setup();
    const before = h.enabledChanges();
    h.select({ bounds: { x: 11, y: 20, w: 100, h: 70 } });
    h.select({ bounds: { x: 12, y: 20, w: 100, h: 70 } });
    expect(h.enabledChanges()).toBe(before);
    h.setReadOnly(true);
    expect(h.enabledChanges()).toBe(before + 1);
    h.setReadOnly(true);
    expect(h.enabledChanges()).toBe(before + 1);
    h.setReadOnly(false);
    expect(h.enabledChanges()).toBe(before + 2);
  });

  it('start does nothing when disabled', () => {
    const h = setup();
    h.setReadOnly(true);
    h.controller.start();
    expect(h.controller.getSnapshot().phase).toBe('closed');
    expect(h.holds()).toBe(0);
    expect(h.client.held()).toBe(0);
  });
});

describe('Convert with a ready model', () => {
  it('recognises the selected lines at foreground priority and previews the text', async () => {
    const h = setup();
    await toPreview(h);
    const snap = h.controller.getSnapshot();
    expect(snap.text).toBe('hello world\nsecond line');
    expect(snap.box).toEqual({ x: 25, y: 47, w: 200, h: 140 });
    expect(h.segment).toHaveBeenCalledTimes(1);
    expect(h.segment.mock.calls[0]?.[0].map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(h.recognizeLine).toHaveBeenCalledTimes(2);
    expect(h.recognizeLine.mock.calls[0]?.[0].strokes).toHaveLength(2);
    expect(h.recognizeLine.mock.calls.map((call) => call[1])).toEqual(['foreground', 'foreground']);
  });

  it('sends only writing strokes to segmentation', async () => {
    const h = setup({
      strokes: { a: stroke(TOOL.ballpoint, 0), hl: stroke(TOOL.highlighter, 10) },
      lines: [{ ids: ['a'], bounds: LINE_1.bounds, hash: 'x' }],
      texts: ['word'],
    });
    await toPreview(h);
    expect(h.segment.mock.calls[0]?.[0].map((s) => s.id)).toEqual(['a']);
  });

  it('reuses lines the background pass recognised with the same model', async () => {
    const h = setup({ texts: ['fresh'] });
    await writePageLines(
      handle.services.store,
      PAGE,
      { hash: 'h1', line: line(`${MODEL.id}@${MODEL.revision}`, 'cached', LINE_1.ids) },
      [],
    );
    await writePageLines(
      handle.services.store,
      PAGE,
      { hash: 'h2', line: line(`${MODEL.id}@older`, 'stale model', LINE_2.ids) },
      [],
    );
    await toPreview(h);
    expect(h.controller.getSnapshot().text).toBe('cached\nfresh');
    expect(h.recognizeLine).toHaveBeenCalledTimes(1);
  });

  it('recognises every line when stored lines cannot be read (D7)', async () => {
    const h = setup();
    await writePageLines(
      handle.services.store,
      PAGE,
      { hash: 'h1', line: line(`${MODEL.id}@${MODEL.revision}`, 'cached', LINE_1.ids) },
      [],
    );
    // A non-transient error: LocalStore does not retry it, so the read fails.
    handle.faultyIdb.failNextTx('DataError');
    await toPreview(h);
    expect(h.controller.getSnapshot().text).toBe('hello world\nsecond line');
    expect(h.recognizeLine).toHaveBeenCalledTimes(2);
  });

  it('shows nothing to convert when no line has text', async () => {
    const h = setup({ texts: ['  ', ''] });
    h.controller.start();
    await until(() => h.controller.getSnapshot().phase === 'empty');
    const none = setup({ lines: [] });
    none.controller.start();
    await until(() => none.controller.getSnapshot().phase === 'empty');
    expect(none.recognizeLine).not.toHaveBeenCalled();
  });

  it('fails visibly when segmentation or a line fails, and keeps the ink', async () => {
    const h = setup({ lines: null });
    h.controller.start();
    await until(() => h.controller.getSnapshot().phase === 'failed');
    expect(h.announced).toEqual([t('recognition.convertFailed')]);
    expect(h.edits).toEqual([]);

    const line = setup({ texts: [null] });
    line.controller.start();
    await until(() => line.controller.getSnapshot().phase === 'failed');
    expect(line.deleted).toEqual([]);
  });

  it('goes back to the offer when the model is gone mid-convert', async () => {
    const h = setup({ texts: [] });
    h.recognizeLine.mockImplementation(() => {
      h.client.setState({ kind: 'off', missing: true });
      return Promise.resolve(null);
    });
    h.controller.start();
    await until(() => h.controller.getSnapshot().phase === 'offer');
    expect(h.announced).toEqual([]);
  });

  it('holds the page and the idle blocker until the session closes', async () => {
    const h = setup();
    h.controller.start();
    expect(h.holds()).toBe(1);
    expect(h.client.held()).toBe(1);
    await until(() => h.controller.getSnapshot().phase === 'preview');
    h.controller.cancel();
    await flush();
    expect(h.releases()).toBe(1);
    expect(h.client.held()).toBe(0);
    expect(h.controller.getSnapshot().phase).toBe('closed');
  });

  it('drops the result when dismissed while recognising', async () => {
    const h = setup();
    let answer: (text: string) => void = () => undefined;
    h.recognizeLine.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        }),
    );
    h.controller.start();
    await until(() => h.recognizeLine.mock.calls.length === 1);
    h.controller.dismiss();
    answer('late');
    await flush();
    expect(h.controller.getSnapshot().phase).toBe('closed');
    expect(h.recognizeLine).toHaveBeenCalledTimes(1);
    expect(h.client.cancel).not.toHaveBeenCalled();
  });

  it('closes when the selection loses its strokes or moves to another page', async () => {
    const h = setup();
    await toPreview(h);
    h.select({ bounds: { x: 0, y: 0, w: 5, h: 5 } });
    expect(h.controller.getSnapshot().phase).toBe('preview');
    h.select({ strokeIds: ['a'] });
    expect(h.controller.getSnapshot().phase).toBe('closed');
    expect(h.releases()).toBe(1);
  });
});

describe('Convert apply', () => {
  it('is one page edit: deletes the recognised strokes and creates the text box at their bounds', async () => {
    const h = setup();
    await toPreview(h);
    h.controller.apply('hello world\nsecond line');
    expect(h.edits).toEqual([{ pageId: PAGE, label: 'selection.convertToText' }]);
    expect(h.deleted).toEqual(['a', 'b', 'c']);
    expect(h.created).toHaveLength(1);
    const input = h.created[0];
    expect(input?.kind).toBe('text');
    expect(input?.frame).toEqual({ x: 10, y: 20, w: 100, h: 68, rot: 0 });
    expect(input && 'autoWidth' in input ? input.autoWidth : null).toBe(false);
    expect(input && 'style' in input ? input.style : null).toEqual({
      v: 1,
      face: 'newsreader',
      size: 20,
      color: '#123456',
    });
    expect(textOf(input)).toBe('hello world\nsecond line');
    expect(h.selectionSets.at(-1)).toEqual({
      empty: false,
      pageId: PAGE,
      strokeIds: [],
      itemIds: ['item-1'],
    });
    expect(h.announced).toEqual([t('recognition.convertDone')]);
    expect(h.controller.getSnapshot().phase).toBe('closed');
    expect(h.releases()).toBe(1);
  });

  it('applies the edited text, trimmed, and ignores blank text', async () => {
    const h = setup();
    await toPreview(h);
    h.controller.apply('   \n ');
    expect(h.edits).toEqual([]);
    expect(h.controller.getSnapshot().phase).toBe('preview');
    h.controller.apply('  edited  ');
    expect(textOf(h.created[0])).toBe('edited');
  });

  it('keeps strokes of empty lines and strokes segmentation skipped as ink', async () => {
    const h = setup({
      strokes: {
        a: stroke(TOOL.ballpoint, 0),
        b: stroke(TOOL.ballpoint, 20),
        c: stroke(TOOL.ballpoint, 40),
        tall: stroke(TOOL.ballpoint, 60),
      },
      texts: ['words', ''],
    });
    await toPreview(h);
    h.controller.apply('words');
    expect(h.deleted).toEqual(['a', 'b']);
    expect(h.created[0]?.frame).toEqual({ ...LINE_1.bounds, rot: 0 });
  });

  it('never makes a box narrower than B5 allows or shorter than one line', async () => {
    const h = setup({
      lines: [{ ids: ['a'], bounds: { x: 5, y: 6, w: 3, h: 2 }, hash: 'i' }],
      texts: ['i'],
    });
    await toPreview(h);
    h.controller.apply('i');
    expect(h.created[0]?.frame).toEqual({
      x: 5,
      y: 6,
      w: CONVERT_MIN_WIDTH_PT,
      h: 20 * CONVERT_LINE_HEIGHT,
      rot: 0,
    });
  });

  it('keeps the ink and announces when the edit is refused', async () => {
    const h = setup();
    await toPreview(h);
    h.setEditFails(true);
    h.controller.apply('hello');
    expect(h.deleted).toEqual([]);
    expect(h.created).toEqual([]);
    expect(h.announced).toEqual([t('recognition.convertFailed')]);
    expect(h.controller.getSnapshot().phase).toBe('failed');
    h.controller.dismiss();
    expect(h.releases()).toBe(1);
  });

  it('fails without editing when the strokes are gone or the notebook turned read-only', async () => {
    const h = setup();
    await toPreview(h);
    h.setReadOnly(true);
    h.controller.apply('hello');
    expect(h.edits).toEqual([]);
    expect(h.controller.getSnapshot().phase).toBe('failed');

    const closed = setup();
    await toPreview(closed);
    closed.setPageOpen(false);
    closed.controller.apply('hello');
    expect(closed.edits).toEqual([]);
    expect(closed.announced).toEqual([t('recognition.convertFailed')]);
  });

  it('does nothing outside the preview', () => {
    const h = setup();
    h.controller.apply('text');
    expect(h.edits).toEqual([]);
  });
});

describe('Convert without a model', () => {
  it('offers the download and requests nothing until asked', async () => {
    const h = setup({ state: OFF });
    h.controller.start();
    await flush();
    expect(h.controller.getSnapshot()).toMatchObject({ phase: 'offer', offline: false });
    expect(h.segment).not.toHaveBeenCalled();
    expect(h.client.download).not.toHaveBeenCalled();
    h.controller.download();
    expect(h.client.download).toHaveBeenCalledTimes(1);
  });

  it('continues on its own once the model is ready', async () => {
    const h = setup({ state: OFF });
    h.controller.start();
    h.controller.download();
    h.client.setState({ kind: 'downloading', done: 5, total: 10 });
    expect(h.controller.getSnapshot().phase).toBe('offer');
    h.client.setState(READY);
    await until(() => h.controller.getSnapshot().phase === 'preview');
    expect(h.segment).toHaveBeenCalledTimes(1);
  });

  it('marks the offer offline and leaves the request to a retry', async () => {
    const h = setup({ state: OFF });
    h.setOnline(false);
    h.controller.start();
    expect(h.controller.getSnapshot().offline).toBe(true);
    await flush();
    expect(h.client.download).not.toHaveBeenCalled();
    h.controller.download();
    expect(h.controller.getSnapshot().offline).toBe(false);
    expect(h.client.download).toHaveBeenCalledTimes(1);
  });

  it('Cancel stops a download in progress; dismissing lets it continue', () => {
    const h = setup({ state: { kind: 'downloading', done: 1, total: 10 } });
    h.controller.start();
    h.controller.dismiss();
    expect(h.client.cancel).not.toHaveBeenCalled();
    h.controller.start();
    h.controller.cancel();
    expect(h.client.cancel).toHaveBeenCalledTimes(1);
    expect(h.controller.getSnapshot().phase).toBe('closed');
  });

  it('download is ignored outside the offer', async () => {
    const h = setup();
    await toPreview(h);
    h.controller.download();
    expect(h.client.download).not.toHaveBeenCalled();
  });
});

describe('Convert lifecycle', () => {
  it('destroy closes the session and stops listening', async () => {
    const h = setup();
    await toPreview(h);
    h.controller.destroy();
    expect(h.releases()).toBe(1);
    expect(h.controller.canStart()).toBe(false);
    const changes = h.enabledChanges();
    h.setReadOnly(true);
    expect(h.enabledChanges()).toBe(changes);
    h.controller.destroy();
  });

  it('notifies subscribers and starts a new session count each time', async () => {
    const h = setup();
    const seen: string[] = [];
    const off = h.controller.subscribe(() => {
      seen.push(h.controller.getSnapshot().phase);
    });
    await toPreview(h);
    h.controller.dismiss();
    off();
    h.controller.start();
    expect(seen).toEqual(['converting', 'preview', 'closed']);
    expect(h.controller.getSnapshot().session).toBe(2);
  });

  it('binds one controller per engine', () => {
    const h = setup();
    const engine = {} as Parameters<typeof bindConvert>[0];
    const listener = vi.fn();
    const off = subscribeConvertBinding(listener);
    const unbind = bindConvert(engine, h.controller);
    expect(convertControllerOf(engine)).toBe(h.controller);
    unbind();
    expect(convertControllerOf(engine)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    off();
  });
});
