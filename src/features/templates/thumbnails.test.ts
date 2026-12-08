import { describe, expect, it, vi } from 'vitest';
import { TOOL, encodeStroke } from '@/ink';
import { DEFAULT_PAGE_SIZE, pageDocId, pageOf, type PageEntry } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices } from '@/test/services';
import {
  THUMBNAIL_DEBOUNCE_MS,
  computeThumbContentKey,
  createThumbnailService,
} from './thumbnails';
import { drawSchematicDomItem, extractDomItemColor, handleThumbWorkerRequest } from './worker';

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
    const { services } = await createTestServices();
    const revoked: string[] = [];
    let urlSeq = 0;
    const createSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => `blob:test-${String(++urlSeq)}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
      revoked.push(url);
    });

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
      // Wait microtasks for stale-while-revalidate IDB reads
      await new Promise((r) => setTimeout(r, 30));
      expect(service.get('p-lru-1')?.stale).toBe(true);
      expect(service.get('p-lru-2')?.stale).toBe(true);
      expect(service.stats().entries).toBe(2);

      // Requesting a 3rd entry evicts the LRU entry and revokes its object URL
      service.requestPage(makePageEntry('p-lru-3'));
      await new Promise((r) => setTimeout(r, 30));
      expect(service.stats().entries).toBeLessThanOrEqual(2);
      expect(revoked.length).toBeGreaterThanOrEqual(1);

      service.destroy();
      expect(service.stats().entries).toBe(0);
    } finally {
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

      const endContact = services.scheduler.beginContact();
      expect(services.scheduler.inContact).toBe(true);
      service.requestPage(makePageEntry('p-e4'), { immediate: true });
      expect(lanes).toEqual(['thumbnails']);
      endContact();
      service.destroy();
    } finally {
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
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 60));
        expect(coverEvents).toBeGreaterThanOrEqual(1);
        expect(service.getNotebookCover(nbId)?.url).toBe('blob:worker-thumb');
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
});
