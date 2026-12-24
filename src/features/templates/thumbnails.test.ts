import { describe, expect, it, vi } from 'vitest';
import { TOOL, encodeStroke } from '@/ink';
import { systemClock } from '@/lib/clock';
import { createScheduler } from '@/lib/scheduler';
import { DEFAULT_PAGE_SIZE, pageDocId, pageOf, type PageEntry } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices } from '@/test/services';
import {
  MAX_THUMB_PENDING_REVOKES,
  THUMBNAIL_DEBOUNCE_MS,
  THUMB_REVOKE_GRACE_MS,
  buildThumbContentBuffer,
  computeThumbContentKey,
  createThumbnailService,
} from './thumbnails';
import { drawSchematicDomItem, extractDomItemColor, handleThumbWorkerRequest } from './worker';
// region C6
import {
  SHAPE_FILL_ALPHA,
  SHAPE_KIND,
  dashKit,
  decodeStroke,
  fillComposite,
  fillPolygon,
  highlighterComposite,
  loadDashKit,
  outlineStroke,
  resolveInkColor,
  shapeSamples,
  splitInkHex,
  traceOutline,
  withFill,
  withLineStyle,
  type LineStyle,
  type Outline,
  type ShapeFit,
  type StrokeData,
} from '@/ink';
import { paperTokensFor } from './paper';
// endregion C6
// region C6b
// Test data only: the arrow fits come from the real arrow module; the renderers read the kit through `arrowKit()`.
import { withArrowheads } from '@/ink/shapes/arrow';
// endregion C6b

function makeStrokeBytes(x1: number): Uint8Array {
  return encodeStroke({
    algorithmVersion: 1,
    tool: TOOL.ballpoint,
    style: { color: '#191820ff', width: 2, stabiliser: 20, dashed: false, nibAngle: 'auto' },
    samples: {
      x: new Float64Array([10, x1]),
      y: new Float64Array([10, 50]),
      t: new Float64Array([0, 16]),
    },
    createdAt: { ms: 1000, counter: 0 },
    pressureMode: 'none',
  });
}

function makePageEntry(id: string): PageEntry {
  return {
    id,
    order: 'a0',
    size: DEFAULT_PAGE_SIZE,
    template: { kind: 'lined', spacing: 'college', showMargin: true },
    paper: 'white',
    bookmarked: false,
    createdAt: { ms: 0, counter: 0 },
  };
}

describe('[PAGE-2] Thumbnail contentKey, debounce, stale-while-revalidate, LRU & worker schematic rendering', () => {
  it('changes contentKey on same-id setStroke and frame-only updateItem (N9)', async () => {
    const { services } = await createTestServices();
    try {
      const page = makePageEntry('p-key-1');
      const docId = pageDocId(page.id);
      const doc = await services.docStore.open(docId);
      const acc = pageOf(doc, services.model);
      acc.ensureMeta({ pageId: page.id, notebookId: 'nb1' }, 'local');

      const k0 = await computeThumbContentKey(page, acc);

      acc.setStroke('s1', makeStrokeBytes(40), 'local');
      const k1 = await computeThumbContentKey(page, acc);
      expect(k1).not.toBe(k0);

      // Rewriting bytes under the SAME stroke id changes contentKey
      acc.setStroke('s1', makeStrokeBytes(90), 'local');
      const k2 = await computeThumbContentKey(page, acc);
      expect(k2).not.toBe(k1);

      // Adding an item and doing a frame-only updateItem changes contentKey
      const item = acc.createItem(
        {
          id: 't1',
          kind: 'text',
          frame: { x: 10, y: 10, w: 100, h: 40, rot: 0 },
          style: { color: '#7151B8' },
          autoWidth: false,
        },
        'local',
      );
      const k3 = await computeThumbContentKey(page, acc);
      expect(k3).not.toBe(k2);

      acc.updateItem(item.id, { frame: { x: 40, y: 20, w: 100, h: 40, rot: 0 } }, 'local');
      const k4 = await computeThumbContentKey(page, acc);
      expect(k4).not.toBe(k3);

      services.docStore.release(docId);
    } finally {
      await services.dispose();
    }
  });

  it('extracts #rrggbb DOM item colors safely and renders schematic lines without importing B5 (N9)', () => {
    expect(extractDomItemColor({ color: '#7151B8' })).toBe('#7151B8');
    expect(extractDomItemColor({ color: 'rgb(1,2,3)' })).toBe('#191820');
    expect(extractDomItemColor(null)).toBe('#191820');

    const rec = createRecordingContext();
    drawSchematicDomItem(
      rec,
      { frame: { x: 20, y: 30, w: 120, h: 60, rot: 0 }, color: '#7151B8' },
      'light',
      '#FFFFFF',
    );
    expect(rec.calls().filter((c) => c.method === 'fillRect').length).toBeGreaterThanOrEqual(2);
  });

  it('surfaces cached IDB derived entries immediately (stale-while-revalidate) and enforces LRU + URL revocation', async () => {
    const { services, frames } = await createTestServices();
    const revoked: string[] = [];
    let urlSeq = 0;
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:test-${String(++urlSeq)}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoked.push(url);
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });

    try {
      // Seed 3 derived entries with maxEntries = 2 to verify LRU eviction & revokeObjectURL
      for (let i = 1; i <= 3; i++) {
        const pid = `p-lru-${String(i)}`;
        await services.store.tx(
          ['derived'],
          'readwrite',
          async (tx) => {
            await tx.objectStore('derived').put(
              {
                blob: new Blob([new Uint8Array(100)], { type: 'image/png' }),
                widthPx: 280,
                heightPx: 396,
                updatedAt: i * 100,
              },
              ['thumb', pid, `stale-key-${String(i)}`],
            );
          },
          { durability: 'relaxed' },
        );
      }

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: services.bridge,
        maxEntries: 2,
      });

      service.requestPage(makePageEntry('p-lru-1'));
      service.requestPage(makePageEntry('p-lru-2'));
      // Flush scheduler frames so lane-scheduled cache reads run
      frames.flushAll();
      await new Promise((r) => setTimeout(r, 40));
      frames.flushAll();
      await new Promise((r) => setTimeout(r, 40));
      expect(service.get('p-lru-1')?.stale).toBe(true);
      expect(service.get('p-lru-2')?.stale).toBe(true);
      expect(service.stats().entries).toBe(2);

      // Eviction notifies subscriber for evicted page
      const evictedNotified = vi.fn();
      service.subscribe('p-lru-1', evictedNotified);

      // Requesting a 3rd entry evicts the LRU entry (p-lru-1), notifies, and revokes its URL after the grace time
      const evictedUrl = service.get('p-lru-1')?.url;
      expect(evictedUrl).toBeDefined();
      service.requestPage(makePageEntry('p-lru-3'));
      frames.flushAll();
      await new Promise((r) => setTimeout(r, 40));
      frames.flushAll();
      expect(service.stats().entries).toBeLessThanOrEqual(2);
      expect(evictedNotified).toHaveBeenCalled();
      expect(service.get('p-lru-1')).toBeNull();
      expect(revoked).toEqual([]);
      await vi.advanceTimersByTimeAsync(THUMB_REVOKE_GRACE_MS);
      expect(revoked).toEqual([evictedUrl]);

      service.destroy();
      expect(service.stats().entries).toBe(0);
      expect([...revoked].sort()).toEqual(['blob:test-1', 'blob:test-2', 'blob:test-3']);
    } finally {
      vi.useRealTimers();
      createSpy.mockRestore();
      revokeSpy.mockRestore();
      await services.dispose();
    }
  });

  it('caps the URLs waiting to be revoked and revokes each exactly once (COVER-BLOB)', async () => {
    const { services, frames } = await createTestServices();
    const created: string[] = [];
    const revoked: string[] = [];
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      created.push(`blob:cap-${String(created.length + 1)}`);
      return created.at(-1) ?? '';
    });
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoked.push(url);
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });

    try {
      // One entry in the cache, so every further page pushes one URL into the waiting list.
      const over = 3;
      const pageCount = 1 + MAX_THUMB_PENDING_REVOKES + over;
      await services.store.tx(['derived'], 'readwrite', async (tx) => {
        for (let i = 0; i < pageCount; i++) {
          await tx.objectStore('derived').put(
            {
              blob: new Blob([new Uint8Array(10)], { type: 'image/png' }),
              widthPx: 280,
              heightPx: 396,
              updatedAt: i,
            },
            ['thumb', `p-cap-${String(i)}`, 'stale-key'],
          );
        }
      });
      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: services.bridge,
        maxEntries: 1,
      });
      for (let i = 0; i < pageCount; i++) service.requestPage(makePageEntry(`p-cap-${String(i)}`));
      for (let i = 0; i < 100 && created.length < pageCount; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(created).toHaveLength(pageCount);
      // Only the oldest ones above the cap were revoked at once.
      expect(revoked).toEqual(created.slice(0, over));

      service.destroy();
      expect([...revoked].sort()).toEqual([...created].sort());
      await vi.advanceTimersByTimeAsync(THUMB_REVOKE_GRACE_MS);
      expect(revoked).toHaveLength(pageCount);
    } finally {
      vi.useRealTimers();
      createSpy.mockRestore();
      revokeSpy.mockRestore();
      await services.dispose();
    }
  });

  it('debounces invalidatePage by >= 1,000 ms', async () => {
    const { services } = await createTestServices();
    vi.useFakeTimers();
    try {
      const enqueueSpy = vi.spyOn(services.scheduler, 'enqueue');
      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: services.bridge,
      });

      const page = makePageEntry('p-debounce');
      service.invalidatePage(page);
      vi.advanceTimersByTime(THUMBNAIL_DEBOUNCE_MS - 100);
      expect(enqueueSpy).not.toHaveBeenCalled();

      // Re-invalidate resets the 1,000 ms window
      service.invalidatePage(page);
      vi.advanceTimersByTime(500);
      expect(enqueueSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(600);
      expect(enqueueSpy).toHaveBeenCalledTimes(1);
      expect(enqueueSpy.mock.calls[0]?.[0]?.lane).toBe('thumbnails');

      service.destroy();
    } finally {
      vi.useRealTimers();
      await services.dispose();
    }
  });
});

describe('E4: thumbnail rendering pauses during active contact and resumes after quiet window', () => {
  it('enqueues thumbnail work strictly on the thumbnails lane which yields while inContact()', async () => {
    const { services } = await createTestServices();
    try {
      const lanes: string[] = [];
      const origEnqueue = services.scheduler.enqueue.bind(services.scheduler);
      vi.spyOn(services.scheduler, 'enqueue').mockImplementation((task) => {
        lanes.push(task.lane);
        return origEnqueue(task);
      });

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: services.bridge,
      });

      const txSpy = vi.spyOn(services.store, 'tx');
      const openSpy = vi.spyOn(services.docStore, 'open');

      const endContact = services.scheduler.beginContact();
      expect(services.scheduler.inContact).toBe(true);
      service.requestPage(makePageEntry('p-e4'));
      expect(lanes).toEqual(['thumbnails']);
      // P19: 0 IDB reads and 0 doc opens while contact is held
      await new Promise((r) => setTimeout(r, 20));
      expect(txSpy).not.toHaveBeenCalled();
      expect(openSpy).not.toHaveBeenCalled();
      endContact();
      service.destroy();
    } finally {
      await services.dispose();
    }
  });

  it('restarts worker on timeout, frees inFlightPages, and retries with backoff (Ruling 2)', async () => {
    const { services, frames } = await createTestServices();
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:retry-ok');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      let workerCount = 0;
      const terminated: number[] = [];
      const createWorker = () => {
        const idx = ++workerCount;
        const w = {
          onmessage: null as ((ev: MessageEvent<unknown>) => void) | null,
          onerror: null as (() => void) | null,
          postMessage(msg: { id: string }) {
            if (idx === 1) {
              // First worker hangs forever to trigger timeout
              return;
            }
            queueMicrotask(() => {
              w.onmessage?.({
                data: {
                  id: msg.id,
                  ok: true,
                  result: {
                    blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
                    widthPx: 280,
                    heightPx: 396,
                  },
                },
              } as MessageEvent<unknown>);
            });
          },
          terminate: () => {
            terminated.push(idx);
          },
        };
        return w as unknown as Worker;
      };

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: true } },
        createWorker,
        workerTimeoutMs: 40,
      });

      const page = makePageEntry('p-timeout');
      service.requestPage(page);
      for (let i = 0; i < 6; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      // Wait past timeout (40ms) + first retry backoff (500ms)
      await new Promise((r) => setTimeout(r, 600));
      for (let i = 0; i < 6; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }

      expect(terminated).toContain(1);
      expect(workerCount).toBeGreaterThanOrEqual(2);
      expect(service.get('p-timeout')?.url).toBe('blob:retry-ok');
      service.destroy();
    } finally {
      createSpy.mockRestore();
      revokeSpy.mockRestore();
      await services.dispose();
    }
  });

  it('queues a request arriving while in flight and re-runs once with newest entry (Ruling 2)', async () => {
    const { services, frames } = await createTestServices();
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:flight-${String(Math.random())}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      const seenPapers: string[] = [];
      const flightState: { release: (() => void) | null } = { release: null };
      const w = {
        onmessage: null as ((ev: MessageEvent<unknown>) => void) | null,
        onerror: null as (() => void) | null,
        postMessage(msg: { id: string; payload: { page: { paper: string } } }) {
          seenPapers.push(msg.payload.page.paper);
          const reply = () => {
            w.onmessage?.({
              data: {
                id: msg.id,
                ok: true,
                result: {
                  blob: new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' }),
                  widthPx: 280,
                  heightPx: 396,
                },
              },
            } as MessageEvent<unknown>);
          };
          if (seenPapers.length === 1) {
            flightState.release = reply;
          } else {
            queueMicrotask(reply);
          }
        },
        terminate: vi.fn(),
      };

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: true } },
        createWorker: () => w as unknown as Worker,
      });

      const pWhite = makePageEntry('p-flight');
      const pIvory: PageEntry = { ...pWhite, paper: 'ivory' };
      service.requestPage(pWhite);
      for (let i = 0; i < 6; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(seenPapers).toEqual(['white']);

      // Request arrives while first render is in flight
      service.requestPage(pIvory);
      flightState.release?.();
      for (let i = 0; i < 10; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(seenPapers).toEqual(['white', 'ivory']);
      service.destroy();
    } finally {
      createSpy.mockRestore();
      revokeSpy.mockRestore();
      await services.dispose();
    }
  });

  it('never caches a fallback render when PDF background returns pending and re-runs on invalidate (Issue 17, Nit R15)', async () => {
    const { services, frames } = await createTestServices();
    const origOffscreen = globalThis.OffscreenCanvas;
    class FakeOffscreenCanvas {
      width: number;
      height: number;
      private rec = createRecordingContext();
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return this.rec;
      }
      convertToBlob() {
        return Promise.resolve(new Blob([new Uint8Array([1, 2])], { type: 'image/png' }));
      }
    }
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeOffscreenCanvas;
    try {
      let pending = true;
      let triggerInvalidate: (() => void) | null = null;
      const unsubBg = services.backgrounds.register('pdf', {
        create: (env) => ({
          tone: () => 'light',
          render: () => {
            triggerInvalidate = () => {
              env.invalidate('p-pending');
            };
            return pending ? 'pending' : 'done';
          },
          release: () => undefined,
          destroy: () => undefined,
        }),
      });
      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });

      const pdfPage: PageEntry = {
        ...makePageEntry('p-pending'),
        pdf: { blob: 'a'.repeat(64), pageIndex: 0, rotation: 0 },
      };
      service.requestPage(pdfPage);
      for (let i = 0; i < 8; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(service.get('p-pending')).toBeNull();

      // Nit R15: when the pending background later invalidates, fallback re-runs and caches
      pending = false;
      (triggerInvalidate as (() => void) | null)?.();
      for (let i = 0; i < 10; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(service.get('p-pending')).not.toBeNull();

      service.destroy();
      unsubBg();
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await services.dispose();
    }
  });

  it('get() is read-only and does not mutate LRU order (Ruling 3)', async () => {
    const { services, frames } = await createTestServices();
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:ro-${String(Math.random())}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      for (let i = 1; i <= 3; i++) {
        await services.store.tx(
          ['derived'],
          'readwrite',
          async (tx) => {
            await tx.objectStore('derived').put(
              {
                blob: new Blob([new Uint8Array(10)], { type: 'image/png' }),
                widthPx: 280,
                heightPx: 396,
                updatedAt: i * 100,
              },
              ['thumb', `p-ro-${String(i)}`, `k-${String(i)}`],
            );
          },
          { durability: 'relaxed' },
        );
      }
      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: services.bridge,
        maxEntries: 2,
      });

      service.requestPage(makePageEntry('p-ro-1'));
      frames.flushAll();
      await new Promise((r) => setTimeout(r, 30));
      service.requestPage(makePageEntry('p-ro-2'));
      frames.flushAll();
      await new Promise((r) => setTimeout(r, 30));

      // Calling get('p-ro-1') must NOT promote p-ro-1 over p-ro-2
      expect(service.get('p-ro-1')).not.toBeNull();
      service.requestPage(makePageEntry('p-ro-3'));
      frames.flushAll();
      await new Promise((r) => setTimeout(r, 30));

      expect(service.get('p-ro-1')).toBeNull();
      expect(service.get('p-ro-2')).not.toBeNull();
      service.destroy();
    } finally {
      createSpy.mockRestore();
      revokeSpy.mockRestore();
      await services.dispose();
    }
  });

  it('renders procedural, custom, image, highlighter, pen and DOM items in worker handleThumbWorkerRequest', async () => {
    const origOffscreen = globalThis.OffscreenCanvas;
    class FakeOffscreenCanvas {
      width: number;
      height: number;
      private rec = createRecordingContext();
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return this.rec;
      }
      convertToBlob(opts?: { type?: string }) {
        return Promise.resolve(
          new Blob([new Uint8Array([1, 2, 3])], { type: opts?.type ?? 'image/png' }),
        );
      }
    }
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeOffscreenCanvas;
    try {
      const closed: number[] = [];
      const fakeBitmap = {
        width: 100,
        height: 100,
        close: () => {
          closed.push(1);
        },
      } as unknown as ImageBitmap;

      const hlStroke = encodeStroke({
        algorithmVersion: 1,
        tool: TOOL.highlighter,
        style: { color: '#fce87aff', width: 12, stabiliser: 0, dashed: false, nibAngle: 'auto' },
        samples: {
          x: new Float64Array([20, 120]),
          y: new Float64Array([30, 30]),
          t: new Float64Array([0, 16]),
        },
        createdAt: { ms: 1000, counter: 0 },
        pressureMode: 'none',
      });

      const res = await handleThumbWorkerRequest({
        page: { size: DEFAULT_PAGE_SIZE, paper: 'white', template: { kind: 'lined' } },
        thumbWidthPx: 280,
        strokes: [makeStrokeBytes(80), hlStroke],
        imageItems: [
          {
            frame: { x: 10, y: 10, w: 80, h: 60, rot: 0.2 },
            crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
            bitmap: fakeBitmap,
          },
        ],
        domItems: [{ frame: { x: 20, y: 100, w: 120, h: 40, rot: 0.1 }, color: '#7151B8' }],
      });
      expect(res.widthPx).toBe(280);
      expect(res.heightPx).toBeGreaterThan(280);
      expect(res.blob.size).toBe(3);
      expect(closed).toHaveLength(1);

      const customBitmap = {
        width: 200,
        height: 300,
        close: () => {
          closed.push(2);
        },
      } as unknown as ImageBitmap;
      const customRes = await handleThumbWorkerRequest({
        page: {
          size: DEFAULT_PAGE_SIZE,
          paper: 'dark',
          template: {
            kind: 'custom',
            customId: 'c1',
            name: 'C',
            blob: 'a'.repeat(64),
            mime: 'image/png',
            bytes: 10,
            sourceKind: 'image',
            naturalSize: { w: 200, h: 300 },
          },
        },
        customTemplateBitmap: customBitmap,
        strokes: [],
        imageItems: [],
        domItems: [],
      });
      expect(customRes.widthPx).toBe(280);
      expect(closed).toHaveLength(2);
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
    }
  });

  it('revalidates via fake worker and covers requestNotebookCover + subscribeNotebookCover', async () => {
    const { services, frames } = await createTestServices();
    try {
      const nbId = services.ids.newId();
      const nbDocId = `nb:${nbId}` as const;
      const nbDoc = await services.docStore.open(nbDocId);
      const { notebookOf } = await import('@/model');
      const nb = notebookOf(nbDoc, services.model);
      nb.ensureMeta({ notebookId: nbId }, 'local');
      nb.pages.create({ order: 'a0' }, 'local');

      const fakeWorker = {
        onmessage: null as ((ev: MessageEvent<unknown>) => void) | null,
        onerror: null as (() => void) | null,
        postMessage(msg: { id: string }) {
          queueMicrotask(() => {
            fakeWorker.onmessage?.({
              data: {
                id: msg.id,
                ok: true,
                result: {
                  blob: new Blob([new Uint8Array([7, 8, 9])], { type: 'image/png' }),
                  widthPx: 280,
                  heightPx: 396,
                },
              },
            } as MessageEvent<unknown>);
          });
        },
        terminate: vi.fn(),
      } as unknown as Worker;

      const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:worker-thumb');
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

      try {
        const service = createThumbnailService({
          store: services.store,
          docStore: services.docStore,
          blobStore: services.blobStore,
          model: services.model,
          backgrounds: services.backgrounds,
          scheduler: services.scheduler,
          clock: services.clock,
          ids: services.ids,
          bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: true } },
          createWorker: () => fakeWorker,
        });

        let coverEvents = 0;
        const unsubCover = service.subscribeNotebookCover(nbId, () => {
          coverEvents++;
        });
        service.requestNotebookCover(nbId);
        for (let i = 0; i < 8; i++) {
          frames.flushAll();
          await new Promise((r) => setTimeout(r, 15));
        }
        expect(coverEvents).toBeGreaterThanOrEqual(1);
        expect(service.getNotebookCover(nbId)?.url).toBe('blob:worker-thumb');
        expect(service.getNotebookCoverMeta(nbId)).toEqual({ paper: 'white', template: 'lined' });
        unsubCover();
        service.destroy();
      } finally {
        createSpy.mockRestore();
        revokeSpy.mockRestore();
      }
      services.docStore.release(nbDocId);
    } finally {
      await services.dispose();
    }
  });

  it('P20: measures docStore.open, 200-stroke binary contentKey hash, and fallback render cost', async () => {
    const { services } = await createTestServices();
    try {
      const page = makePageEntry('p-p20');
      const docId = pageDocId(page.id);
      const doc = await services.docStore.open(docId);
      const acc = pageOf(doc, services.model);
      acc.ensureMeta({ pageId: page.id, notebookId: 'nb-p20' }, 'local');
      for (let i = 0; i < 200; i++) {
        acc.setStroke(`s-${String(i).padStart(3, '0')}`, makeStrokeBytes(20 + (i % 100)), 'local');
      }
      await services.docStore.flush();
      services.docStore.release(docId);

      // Measure docStore.open on cold page doc
      const tOpen0 = performance.now();
      const reopened = await services.docStore.open(docId);
      const openMs = performance.now() - tOpen0;

      // Measure buildThumbContentBuffer synchronous slice (200 strokes) and full hash
      const acc2 = pageOf(reopened, services.model);
      const tSlice0 = performance.now();
      const buf = buildThumbContentBuffer(page, acc2);
      const sliceMs = performance.now() - tSlice0;
      const key = await computeThumbContentKey(page, acc2);

      expect(buf.byteLength).toBeGreaterThan(0);
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(openMs).toBeGreaterThanOrEqual(0);
      // Synchronous main-thread slice stays well under 8 ms (generous CI headroom: 25 ms under server load)
      expect(sliceMs).toBeLessThan(25);
      services.docStore.release(docId);
    } finally {
      await services.dispose();
    }
  });

  it('Ruling 3 (real systemClock): enqueues all 5 steps in thumbnails lane, yields to 8 ms budget, and draws 0 calls during contact started mid-decode', async () => {
    const { services, frames } = await createTestServices();
    const realScheduler = createScheduler({ clock: systemClock, frames });
    const origOffscreen = globalThis.OffscreenCanvas;
    let drawCallsDuringContact = 0;
    let totalDrawCalls = 0;
    class TrackedOffscreenCanvas {
      width: number;
      height: number;
      private rec = createRecordingContext();
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        const base = this.rec;
        return new Proxy(base, {
          get(target, prop, receiver) {
            const val = Reflect.get(target, prop, receiver) as unknown;
            if (
              typeof val === 'function' &&
              (prop === 'stroke' || prop === 'fill' || prop === 'drawImage')
            ) {
              return (...args: unknown[]) => {
                totalDrawCalls += 1;
                if (realScheduler.inContact) {
                  drawCallsDuringContact += 1;
                }
                return (val as (...a: unknown[]) => unknown).apply(target, args);
              };
            }
            return val;
          },
        });
      }
      convertToBlob() {
        return Promise.resolve(new Blob([new Uint8Array([9, 8, 7])], { type: 'image/png' }));
      }
    }
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas =
      TrackedOffscreenCanvas;
    const origCreateBitmap = globalThis.createImageBitmap;
    let releaseDecode: (() => void) | null = null;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = () =>
      new Promise((resolve) => {
        releaseDecode = () => {
          resolve({ width: 100, height: 100, close: () => undefined });
        };
      });

    try {
      const labels: string[] = [];
      const origEnqueue = realScheduler.enqueue.bind(realScheduler);
      vi.spyOn(realScheduler, 'enqueue').mockImplementation((task) => {
        labels.push(`${task.lane}:${task.label}`);
        return origEnqueue(task);
      });

      const sha = await services.blobStore.put(
        new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
        'image/png',
      );
      const customPage: PageEntry = {
        ...makePageEntry('p-real-clock'),
        template: {
          kind: 'custom',
          customId: 'c-rc',
          name: 'RC',
          blob: sha,
          mime: 'image/png',
          bytes: 3,
          sourceKind: 'image',
          naturalSize: { w: 100, h: 100 },
        },
      };

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: realScheduler,
        clock: systemClock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });

      service.requestPage(customPage);
      // Pump until decode is in flight
      for (let i = 0; i < 6; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 10));
      }

      // Start contact WHILE decode is awaiting, then resolve decode
      const endContact = realScheduler.beginContact();
      (releaseDecode as (() => void) | null)?.();
      for (let i = 0; i < 4; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(drawCallsDuringContact).toBe(0);

      // Release contact and flush past 150 ms cooldown -> draw completes
      endContact();
      await new Promise((r) => setTimeout(r, 170));
      for (let i = 0; i < 8; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(totalDrawCalls).toBeGreaterThan(0);
      expect(drawCallsDuringContact).toBe(0);

      // M2b guard: all 5 steps ran on the thumbnails lane
      expect(labels.some((l) => l.startsWith('thumbnails:thumbs.cache:'))).toBe(true);
      expect(labels.some((l) => l.startsWith('thumbnails:thumbs.open:'))).toBe(true);
      expect(labels.some((l) => l.startsWith('thumbnails:thumbs.hash:'))).toBe(true);
      expect(labels.some((l) => l.startsWith('thumbnails:thumbs.render:'))).toBe(true);
      expect(labels.some((l) => l.startsWith('thumbnails:thumbs.store:'))).toBe(true);

      service.destroy();
    } finally {
      (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap =
        origCreateBitmap;
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await services.dispose();
    }
  });

  it('Ruling 9: fallback cover draws procedural template directly on library side with no editor background registered', async () => {
    const { services, frames } = await createTestServices();
    const origOffscreen = globalThis.OffscreenCanvas;
    let strokeCalls = 0;
    class SpyOffscreenCanvas {
      width: number;
      height: number;
      private rec = createRecordingContext();
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        const base = this.rec;
        return new Proxy(base, {
          get(target, prop, receiver) {
            const val = Reflect.get(target, prop, receiver) as unknown;
            if (prop === 'stroke' && typeof val === 'function') {
              return (...args: unknown[]) => {
                strokeCalls += 1;
                return (val as (...a: unknown[]) => unknown).apply(target, args);
              };
            }
            return val;
          },
        });
      }
      convertToBlob() {
        return Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
      }
    }
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = SpyOffscreenCanvas;
    try {
      // Ruling 9: non-PDF fallback draws procedural template directly without consulting backgrounds registry
      const bgSpy = vi.spyOn(services.backgrounds, 'current');

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });

      service.requestPage(makePageEntry('p-lib-cover'));
      for (let i = 0; i < 10; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      // Procedural lined rules were drawn directly without touching backgrounds registry
      expect(bgSpy).not.toHaveBeenCalled();
      expect(strokeCalls).toBeGreaterThan(5);
      expect(service.get('p-lib-cover')).not.toBeNull();
      service.destroy();
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await services.dispose();
    }
  });

  it('aborts cleanly without throwing when fallback render lane task rejects', async () => {
    const { services, frames } = await createTestServices();
    const origOffscreen = (globalThis as unknown as { OffscreenCanvas?: unknown }).OffscreenCanvas;
    const origEnqueue = services.scheduler.enqueue.bind(services.scheduler);

    class MinimalOffscreenCanvas {
      width: number;
      height: number;
      constructor(w: number, h: number) {
        this.width = w;
        this.height = h;
      }
      getContext() {
        return createRecordingContext();
      }
      convertToBlob() {
        return Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
      }
    }
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas =
      MinimalOffscreenCanvas;

    let rejectedRender = false;
    vi.spyOn(services.scheduler, 'enqueue').mockImplementation((task) => {
      if (task.label.startsWith('thumbs.render:')) {
        rejectedRender = true;
        return Promise.reject(new Error('cancelled'));
      }
      return origEnqueue(task);
    });

    try {
      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });

      service.requestPage(makePageEntry('p-abort-catch'));
      for (let i = 0; i < 8; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(rejectedRender).toBe(true);
      expect(service.get('p-abort-catch')).toBeNull();
      service.destroy();
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await services.dispose();
    }
  });
});

// region C6
/** One paint on a recording context: a `fill` or a `drawImage`, with the state it ran under. */
interface C6Draw {
  readonly kind: 'fill' | 'image';
  /** `moveTo` calls since the last `beginPath`: one per contour. */
  readonly moves: number;
  readonly firstMove: readonly unknown[] | null;
  readonly fillStyle: unknown;
  readonly alpha: number;
  readonly blend: unknown;
}

type C6Context = ReturnType<typeof createRecordingContext>;

/** Replays a recording context's log with its own save/restore stack and lists every fill and drawImage in order. */
function c6Draws(ctx: C6Context): C6Draw[] {
  interface PaintState {
    readonly fillStyle: unknown;
    readonly alpha: number;
    readonly blend: unknown;
  }
  let state: PaintState = { fillStyle: '#000000', alpha: 1, blend: 'source-over' };
  const stack: PaintState[] = [];
  let moves = 0;
  let firstMove: readonly unknown[] | null = null;
  const out: C6Draw[] = [];
  for (const e of ctx.log) {
    if (e.kind === 'set') {
      if (e.prop === 'fillStyle') state = { ...state, fillStyle: e.value };
      else if (e.prop === 'globalAlpha') state = { ...state, alpha: Number(e.value) };
      else if (e.prop === 'globalCompositeOperation') state = { ...state, blend: e.value };
      continue;
    }
    if (e.method === 'save') stack.push(state);
    else if (e.method === 'restore') state = stack.pop() ?? state;
    else if (e.method === 'beginPath') {
      moves = 0;
      firstMove = null;
    } else if (e.method === 'moveTo') {
      if (moves === 0) firstMove = e.args;
      moves += 1;
    } else if (e.method === 'fill') out.push({ kind: 'fill', moves, firstMove, ...state });
    else if (e.method === 'drawImage')
      out.push({ kind: 'image', moves: 0, firstMove: null, ...state });
  }
  return out;
}

/** The contours an outline traces: one `moveTo` each. */
function c6Moves(outline: Outline): number {
  let n = 0;
  traceOutline(outline, {
    moveTo: () => {
      n += 1;
    },
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
  });
  return n;
}

/** A wavy left-to-right line of 25 samples from x 60 to 300 around `y`. */
function c6Line(
  tool: StrokeData['tool'],
  color: string,
  y: number,
  ms: number,
  width = 2,
): StrokeData {
  const n = 25;
  return {
    algorithmVersion: 1,
    tool,
    style: { color, width, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    samples: {
      x: Float64Array.from({ length: n }, (_, i) => 60 + i * 10),
      y: Float64Array.from({ length: n }, (_, i) => y + 4 * Math.sin(i / 3)),
      t: Float64Array.from({ length: n }, (_, i) => i * 8),
    },
    createdAt: { ms, counter: 0 },
    pressureMode: 'none',
  };
}

/** `c6Line` drawn dashed or dotted. */
function c6Styled(
  look: LineStyle,
  tool: StrokeData['tool'],
  color: string,
  y: number,
  ms: number,
): StrokeData {
  const s = c6Line(tool, color, y, ms);
  return { ...s, style: withLineStyle(s.style, look) };
}

/** A filled ballpoint rectangle, sampled as the shape tools write it. */
function c6FilledRect(): StrokeData {
  const fit: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [200, 300, 120, 60, 0] };
  const s = shapeSamples(fit, c6Line(TOOL.ballpoint, '#2E86C1FF', 300, 30));
  if (s === null) throw new Error('no rectangle samples');
  return { ...s, style: withFill(s.style, true) };
}

/** The stroke as a thumbnail renderer reads it back from its stored bytes. */
function c6Stored(s: StrokeData): StrokeData {
  const decoded = decodeStroke(encodeStroke(s));
  if (!decoded.ok) throw new Error('stroke did not round-trip');
  return decoded.stroke;
}

/** An OffscreenCanvas stand-in whose 2D contexts record into `contexts`, in creation order. */
function c6FakeOffscreen(contexts: C6Context[]) {
  return class {
    width: number;
    height: number;
    private rec = createRecordingContext();
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      contexts.push(this.rec);
    }
    getContext() {
      return this.rec;
    }
    convertToBlob() {
      return Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
    }
  };
}

describe('[C6 items 3 and 6, B4] thumbnails draw shape fills and dashed or dotted strokes', () => {
  /** Ink as a light white page resolves it. */
  const ink = (hex: string, role: 'pen' | 'highlighter' = 'pen'): string =>
    resolveInkColor(hex, 'light', role, paperTokensFor('white').surface);
  /** A highlighter, a filled rectangle, a dashed fineliner and a dotted ballpoint, in stroke order. */
  const strokes = (): StrokeData[] => [
    c6Line(TOOL.highlighter, '#FCE87AFF', 200, 10, 12),
    c6FilledRect(),
    c6Styled('dashed', TOOL.fineliner, '#191820FF', 420, 40),
    c6Styled('dotted', TOOL.ballpoint, '#E5484DFF', 480, 50),
  ];

  it('worker: one fill wash after the template and before the highlighter, then the pens with dash kit outlines', async () => {
    const origOffscreen = globalThis.OffscreenCanvas;
    const contexts: C6Context[] = [];
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas =
      c6FakeOffscreen(contexts);
    try {
      const input = strokes();
      await handleThumbWorkerRequest({
        page: { size: DEFAULT_PAGE_SIZE, paper: 'white', template: { kind: 'lined' } },
        thumbWidthPx: 280,
        strokes: input.map((s) => encodeStroke(s)),
        imageItems: [],
        domItems: [],
      });
      // The worker loaded the kit itself because the page has dashed and dotted strokes.
      const kit = dashKit();
      expect(kit).not.toBeNull();
      if (kit === null) return;
      const [, rect, dashed, dotted] = input.map(c6Stored);
      if (rect === undefined || dashed === undefined || dotted === undefined) return;

      // contexts[0] is the page; contexts[1] is the highlighter's scratch canvas.
      expect(contexts).toHaveLength(2);
      const page = contexts[0];
      if (page === undefined) return;
      const draws = c6Draws(page);
      const washes = draws.filter((d) => d.kind === 'fill' && d.alpha < 1);
      expect(washes).toHaveLength(1);
      const wash = washes[0];
      if (wash === undefined) return;
      const rectInk = ink(rect.style.color);
      expect(wash.blend).toBe(fillComposite('light', rectInk).blend);
      expect(wash.blend).toBe('multiply');
      expect(wash.alpha).toBeCloseTo(SHAPE_FILL_ALPHA, 9);
      expect(wash.fillStyle).toBe(splitInkHex(rectInk).rgb);
      // The fill is the rectangle's polygon: one contour from its first vertex.
      const poly = fillPolygon(rect);
      expect(wash.moves).toBe(1);
      expect(wash.firstMove).toEqual([poly?.[0]?.x, poly?.[0]?.y]);

      const washAt = draws.indexOf(wash);
      const imageAt = draws.findIndex((d) => d.kind === 'image');
      expect(imageAt).toBeGreaterThan(washAt);
      expect(draws[imageAt]).toMatchObject(highlighterComposite('light'));
      // After the highlighter: the three pens in stroke order, the rectangle solid and the others as dashes or dots.
      const pens = draws.slice(imageAt + 1);
      expect(pens.map((d) => d.kind)).toEqual(['fill', 'fill', 'fill']);
      expect(pens.map((d) => d.moves)).toEqual([
        c6Moves(outlineStroke(rect)),
        c6Moves(kit.dashOutline(dashed)),
        c6Moves(kit.dashOutline(dotted)),
      ]);
      expect(pens[1]?.moves).toBeGreaterThan(c6Moves(outlineStroke(dashed)) + 1);
      expect(pens[2]?.moves).toBeGreaterThan(c6Moves(outlineStroke(dotted)) + 1);
      expect(pens.map((d) => d.fillStyle)).toEqual(
        [rect, dashed, dotted].map((s) => ink(s.style.color)),
      );
      expect(pens.every((d) => d.alpha === 1 && d.blend === 'source-over')).toBe(true);
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
    }
  });

  it('main thread: each fill wash right under its own outline, dash kit outlines, the highlighter last, and the cover is cached', async () => {
    const { services, frames } = await createTestServices();
    const origOffscreen = globalThis.OffscreenCanvas;
    const contexts: C6Context[] = [];
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas =
      c6FakeOffscreen(contexts);
    try {
      const kit = await loadDashKit();
      expect(kit).not.toBeNull();
      if (kit === null) return;
      const input = strokes();
      const page = makePageEntry('p-c6-main');
      const docId = pageDocId(page.id);
      const doc = await services.docStore.open(docId);
      const acc = pageOf(doc, services.model);
      acc.ensureMeta({ pageId: page.id, notebookId: 'nb-c6' }, 'local');
      input.forEach((s, i) => {
        acc.setStroke(`s${String(i)}`, encodeStroke(s), 'local');
      });
      await services.docStore.flush();
      services.docStore.release(docId);

      const service = createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });
      service.requestPage(page);
      for (let i = 0; i < 40 && service.get(page.id) === null; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(service.get(page.id)).not.toBeNull();

      const [marker, rect, dashed, dotted] = input.map(c6Stored);
      if (marker === undefined || rect === undefined || dashed === undefined) return;
      if (dotted === undefined) return;
      const ctx = contexts.at(-1);
      if (ctx === undefined) throw new Error('no thumbnail canvas');
      const draws = c6Draws(ctx);
      const washAt = draws.findIndex((d) => d.kind === 'fill' && d.blend === 'multiply');
      expect(washAt).toBeGreaterThanOrEqual(0);
      const [wash, rectOut, dashOut, dotOut, hl, ...rest] = draws.slice(washAt);
      expect(rest).toEqual([]);
      const rectInk = ink(rect.style.color);
      expect(wash).toMatchObject({ kind: 'fill', moves: 1, fillStyle: splitInkHex(rectInk).rgb });
      expect(wash?.alpha).toBeCloseTo(SHAPE_FILL_ALPHA, 9);
      // The rectangle's outline straight after its wash, at full alpha.
      expect(rectOut).toEqual({
        kind: 'fill',
        moves: c6Moves(outlineStroke(rect)),
        firstMove: rectOut?.firstMove,
        fillStyle: rectInk,
        alpha: 1,
        blend: 'source-over',
      });
      expect(dashOut).toMatchObject({
        moves: c6Moves(kit.styledOutline(dashed)),
        fillStyle: ink(dashed.style.color),
        alpha: 1,
      });
      expect(dotOut).toMatchObject({
        moves: c6Moves(kit.styledOutline(dotted)),
        fillStyle: ink(dotted.style.color),
        alpha: 1,
      });
      expect(dashOut?.moves).toBeGreaterThan(c6Moves(outlineStroke(dashed)) + 1);
      expect(dotOut?.moves).toBeGreaterThan(c6Moves(outlineStroke(dotted)) + 1);
      expect(hl).toMatchObject({
        ...highlighterComposite('light'),
        moves: c6Moves(outlineStroke(marker)),
        fillStyle: ink(marker.style.color, 'highlighter'),
      });
      service.destroy();
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await services.dispose();
    }
  });

  it('when the dash kit cannot load: the worker fails a dashed page, renders a solid one, and the main thread caches no solid copy', async () => {
    vi.resetModules();
    vi.doMock('@/ink/dash', () => {
      throw new Error('offline');
    });
    const origOffscreen = globalThis.OffscreenCanvas;
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = c6FakeOffscreen([]);
    let dispose: (() => Promise<void>) | null = null;
    try {
      // A fresh module graph: no dash kit loaded, and its import fails as an offline chunk request does.
      const [workerMod, thumbsMod, inkMod, servicesMod, modelMod] = await Promise.all([
        import('./worker'),
        import('./thumbnails'),
        import('@/ink'),
        import('@/test/services'),
        import('@/model'),
      ]);
      const dashedBytes = encodeStroke(c6Styled('dashed', TOOL.fineliner, '#191820FF', 420, 40));
      const request = (bytes: Uint8Array) => ({
        page: { size: DEFAULT_PAGE_SIZE, paper: 'white', template: { kind: 'lined' } },
        thumbWidthPx: 280,
        strokes: [bytes],
        imageItems: [],
        domItems: [],
      });
      await expect(workerMod.handleThumbWorkerRequest(request(dashedBytes))).rejects.toThrow(
        'Dash kit unavailable',
      );
      await expect(
        workerMod.handleThumbWorkerRequest(request(makeStrokeBytes(80))),
      ).resolves.toMatchObject({ widthPx: 280 });
      expect(inkMod.dashKit()).toBeNull();

      const { services, frames } = await servicesMod.createTestServices();
      dispose = () => services.dispose();
      const dashedPage = makePageEntry('p-c6-offline-dashed');
      const solidPage = makePageEntry('p-c6-offline-solid');
      for (const [page, bytes] of [
        [dashedPage, dashedBytes],
        [solidPage, makeStrokeBytes(80)],
      ] as const) {
        const docId = modelMod.pageDocId(page.id);
        const doc = await services.docStore.open(docId);
        const acc = modelMod.pageOf(doc, services.model);
        acc.ensureMeta({ pageId: page.id, notebookId: 'nb-c6' }, 'local');
        acc.setStroke('s1', bytes, 'local');
        await services.docStore.flush();
        services.docStore.release(docId);
      }
      const service = thumbsMod.createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });
      service.requestPage(dashedPage);
      service.requestPage(solidPage);
      for (let i = 0; i < 40 && service.get(solidPage.id) === null; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      for (let i = 0; i < 6; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      // The solid page renders and is cached; the dashed page is not cached as a solid copy.
      expect(service.get(solidPage.id)).not.toBeNull();
      expect(service.get(dashedPage.id)).toBeNull();
      expect(inkMod.dashKit()).toBeNull();
      service.destroy();
    } finally {
      vi.doUnmock('@/ink/dash');
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await dispose?.();
    }
  });
});
// endregion C6

// region C6b
/** A dashed or dotted ballpoint arrow with both heads along y = `y`, snapped as the shape tools write it. */
function c6bArrow(look: LineStyle, y: number, ms: number): StrokeData {
  const shaft: ShapeFit = { kind: SHAPE_KIND.line, params: [80, y, 360, y] };
  const raw = c6Styled(look, TOOL.ballpoint, '#191820FF', y, ms);
  const s = shapeSamples(withArrowheads(shaft, { start: true, end: true }, raw.style.width), raw);
  if (s === null) throw new Error('no arrow samples');
  return s;
}

describe('[C6b T14m] thumbnails draw whole heads on dashed and dotted arrows', () => {
  it('worker: loads the arrow kit itself for a dashed or dotted arrow and draws each head whole', async () => {
    vi.resetModules();
    const origOffscreen = globalThis.OffscreenCanvas;
    const contexts: C6Context[] = [];
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas =
      c6FakeOffscreen(contexts);
    try {
      // A fresh module graph, so neither kit has loaded: the worker has to load both itself.
      const [workerMod, inkMod] = await Promise.all([import('./worker'), import('@/ink')]);
      expect(inkMod.arrowKit()).toBeNull();
      const input = [c6bArrow('dashed', 200, 10), c6bArrow('dotted', 400, 20)];
      await workerMod.handleThumbWorkerRequest({
        page: { size: DEFAULT_PAGE_SIZE, paper: 'white', template: null },
        thumbWidthPx: 280,
        strokes: input.map((s) => encodeStroke(s)),
        imageItems: [],
        domItems: [],
      });
      const kit = inkMod.dashKit();
      expect(kit).not.toBeNull();
      expect(inkMod.arrowKit()).not.toBeNull();
      if (kit === null) return;
      const page = contexts[0];
      if (page === undefined) throw new Error('no thumbnail canvas');
      const pens = c6Draws(page).filter((d) => d.kind === 'fill');
      const stored = input.map(c6Stored);
      expect(pens.map((d) => d.moves)).toEqual(stored.map((s) => c6Moves(kit.styledOutline(s))));
      for (const [i, s] of stored.entries()) {
        expect(pens[i]?.moves).toBeLessThan(c6Moves(kit.dashOutline(s)));
      }
    } finally {
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
    }
  });

  it('when the arrow kit cannot load: the worker fails a dashed arrow page, renders a dashed line, and the main thread caches no dashed-head copy', async () => {
    vi.resetModules();
    vi.doMock('@/ink/shapes/arrow', () => {
      throw new Error('offline');
    });
    const origOffscreen = globalThis.OffscreenCanvas;
    (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = c6FakeOffscreen([]);
    let dispose: (() => Promise<void>) | null = null;
    try {
      // A fresh module graph: the dash kit loads, the arrow kit's import fails as an offline chunk request does.
      const [workerMod, thumbsMod, inkMod, servicesMod, modelMod] = await Promise.all([
        import('./worker'),
        import('./thumbnails'),
        import('@/ink'),
        import('@/test/services'),
        import('@/model'),
      ]);
      const arrowBytes = encodeStroke(c6bArrow('dashed', 200, 10));
      const lineBytes = encodeStroke(c6Styled('dashed', TOOL.fineliner, '#191820FF', 420, 40));
      const request = (bytes: Uint8Array) => ({
        page: { size: DEFAULT_PAGE_SIZE, paper: 'white', template: { kind: 'lined' } },
        thumbWidthPx: 280,
        strokes: [bytes],
        imageItems: [],
        domItems: [],
      });
      await expect(workerMod.handleThumbWorkerRequest(request(arrowBytes))).rejects.toThrow(
        'Arrow kit unavailable',
      );
      await expect(workerMod.handleThumbWorkerRequest(request(lineBytes))).resolves.toMatchObject({
        widthPx: 280,
      });
      expect(inkMod.dashKit()).not.toBeNull();
      expect(inkMod.arrowKit()).toBeNull();

      const { services, frames } = await servicesMod.createTestServices();
      dispose = () => services.dispose();
      const arrowPage = makePageEntry('p-c6b-offline-arrow');
      const linePage = makePageEntry('p-c6b-offline-line');
      for (const [page, bytes] of [
        [arrowPage, arrowBytes],
        [linePage, lineBytes],
      ] as const) {
        const docId = modelMod.pageDocId(page.id);
        const doc = await services.docStore.open(docId);
        const acc = modelMod.pageOf(doc, services.model);
        acc.ensureMeta({ pageId: page.id, notebookId: 'nb-c6b' }, 'local');
        acc.setStroke('s1', bytes, 'local');
        await services.docStore.flush();
        services.docStore.release(docId);
      }
      const service = thumbsMod.createThumbnailService({
        store: services.store,
        docStore: services.docStore,
        blobStore: services.blobStore,
        model: services.model,
        backgrounds: services.backgrounds,
        scheduler: services.scheduler,
        clock: services.clock,
        ids: services.ids,
        bridge: { ...services.bridge, caps: { ...services.bridge.caps, offscreenCanvas: false } },
      });
      service.requestPage(arrowPage);
      service.requestPage(linePage);
      for (let i = 0; i < 40 && service.get(linePage.id) === null; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      for (let i = 0; i < 6; i++) {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      }
      // The dashed line renders and is cached; the arrow page is not cached with dashed heads.
      expect(service.get(linePage.id)).not.toBeNull();
      expect(service.get(arrowPage.id)).toBeNull();
      expect(inkMod.arrowKit()).toBeNull();
      service.destroy();
    } finally {
      vi.doUnmock('@/ink/shapes/arrow');
      (globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = origOffscreen;
      await dispose?.();
    }
  });
});
// endregion C6b
