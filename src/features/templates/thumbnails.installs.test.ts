/**
 * B7 (R5b): B4's PDF page thumbnails and covers hold the editor installs (where the `'pdf'` background registers)
 * for each render, release them after it, and a `'pending'` render re-runs on `invalidate` under a new hold.
 */
import { describe, expect, it } from 'vitest';
import type { BackgroundEnv } from '@/engine';
import { DEFAULT_PAGE_SIZE, type PageEntry } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices } from '@/test/services';
import { createThumbnailService } from './thumbnails';

function pageEntry(id: string, pdf?: PageEntry['pdf']): PageEntry {
  return {
    id,
    order: 'a0',
    size: DEFAULT_PAGE_SIZE,
    template: { kind: 'lined', spacing: 'college', showMargin: true },
    paper: 'white',
    bookmarked: false,
    createdAt: { ms: 0, counter: 0 },
    ...(pdf !== undefined ? { pdf } : {}),
  };
}

class FakeOffscreenCanvas {
  width: number;
  height: number;
  private readonly rec = createRecordingContext();
  constructor(w: number, h: number) {
    this.width = w;
    this.height = h;
  }
  getContext(): unknown {
    return this.rec;
  }
  convertToBlob(): Promise<Blob> {
    return Promise.resolve(new Blob([new Uint8Array([1, 2])], { type: 'image/png' }));
  }
}

describe('[PAGE-2] PDF page thumbnails hold the editor installs (B7 R5b)', () => {
  it('holds the installs around each PDF render, re-runs a pending render on invalidate and skips plain pages', async () => {
    const { services, frames } = await createTestServices();
    const g = globalThis as unknown as { OffscreenCanvas: unknown };
    const original = g.OffscreenCanvas;
    g.OffscreenCanvas = FakeOffscreenCanvas;
    const log: string[] = [];
    let pending = true;
    let env: BackgroundEnv | null = null;
    let holds = 0;
    // The lease stand-in: the `'pdf'` background exists only while a hold is open, like `installEditor`.
    const holdEditorInstalls = (): Promise<() => void> => {
      holds += 1;
      log.push('hold');
      const off = services.backgrounds.register('pdf', {
        create: (created) => {
          env = created;
          return {
            tone: () => 'light',
            render: () => {
              log.push(pending ? 'render:pending' : 'render:done');
              return pending ? 'pending' : 'done';
            },
            release: () => undefined,
            destroy: () => {
              log.push('destroy');
            },
          };
        },
      });
      let released = false;
      return Promise.resolve(() => {
        if (released) return;
        released = true;
        holds -= 1;
        log.push('release');
        off();
      });
    };
    const flush = async (rounds: number): Promise<void> => {
      for (let i = 0; i < rounds; i += 1) {
        frames.flushAll();
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    };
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
        holdEditorInstalls,
      });
      const pdfPage = pageEntry('p-pdf', { blob: 'b'.repeat(64), pageIndex: 0, rotation: 0 });

      service.requestPage(pdfPage);
      await flush(8);
      expect(service.get('p-pdf')).toBeNull();
      expect(log).toEqual(['hold', 'render:pending', 'destroy', 'release']);
      expect(holds).toBe(0);

      // The raster finishes after the release (the lease keeps it alive) and invalidates: a new hold, a cached render.
      pending = false;
      (env as BackgroundEnv | null)?.invalidate('p-pdf');
      await flush(10);
      expect(service.get('p-pdf')).not.toBeNull();
      expect(log.slice(4)).toEqual(['hold', 'render:done', 'destroy', 'release']);
      expect(holds).toBe(0);

      // A page without `pdf` never holds the installs.
      log.length = 0;
      service.requestPage(pageEntry('p-plain'));
      await flush(8);
      expect(service.get('p-plain')).not.toBeNull();
      expect(log).toEqual([]);
      service.destroy();
    } finally {
      g.OffscreenCanvas = original;
      await services.dispose();
    }
  });

  it('renders without the background when holding the installs fails', async () => {
    const { services, frames } = await createTestServices();
    const g = globalThis as unknown as { OffscreenCanvas: unknown };
    const original = g.OffscreenCanvas;
    g.OffscreenCanvas = FakeOffscreenCanvas;
    try {
      let attempts = 0;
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
        holdEditorInstalls: () => {
          attempts += 1;
          return Promise.reject(new Error('chunk failed'));
        },
      });
      service.requestPage(pageEntry('p-pdf', { blob: 'c'.repeat(64), pageIndex: 1, rotation: 90 }));
      for (let i = 0; i < 8; i += 1) {
        frames.flushAll();
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
      expect(attempts).toBe(1);
      expect(service.get('p-pdf')).not.toBeNull();
      service.destroy();
    } finally {
      g.OffscreenCanvas = original;
      await services.dispose();
    }
  });
});
