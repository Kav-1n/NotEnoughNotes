import { describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { bootTemplates } from './boot';
import bootSource from './boot?raw';
import { ensureThumbnailService, getActiveThumbnailService } from './runtime';
import libraryCoverSource from './ui/LibraryCoverThumbnail?raw';
import pageNavigatorSource from './ui/PageNavigator?raw';
import paperTemplateSheetSource from './ui/PaperTemplateSheet?raw';

function extractStaticImports(source: string): string[] {
  const out: string[] = [];
  const sideEffectRe = /^\s*import\s+['"]([^'"]+)['"]/gm;
  const fromRe = /^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s+['"]([^'"]+)['"]/gm;
  let m: RegExpExecArray | null;
  while ((m = sideEffectRe.exec(source)) !== null) {
    if (m[1]) out.push(m[1]);
  }
  while ((m = fromRe.exec(source)) !== null) {
    if (m[1]) out.push(m[1]);
  }
  return out;
}

describe('Ruling 7: boot.ts stays free of editor-side templates modules', () => {
  it('boot.ts has no static runtime imports of editor-side templates modules', () => {
    expect(extractStaticImports("import './thumbnails';\nexport { foo } from './index';")).toEqual([
      './thumbnails',
      './index',
    ]);
    const imports = extractStaticImports(bootSource);
    const forbidden = [
      './index',
      './thumbnails',
      './procedural',
      './custom',
      './background',
      './extension',
      './actions',
      './state',
      './operations',
      './sizes',
      './paper',
      './ui',
    ];
    for (const spec of imports) {
      expect(forbidden).not.toContain(spec);
    }
  });

  it('templates UI components do not import ../index (no UI -> index cycle, nit 31)', () => {
    for (const src of [pageNavigatorSource, paperTemplateSheetSource, libraryCoverSource]) {
      const imports = extractStaticImports(src);
      expect(imports).not.toContain('../index');
    }
  });

  it('bootTemplates defers ThumbnailService creation until first request', async () => {
    const { services } = await createTestServices();
    const createWorker = vi.fn(() => ({}) as Worker);
    const registeredTemplates = vi.fn(() => () => undefined);
    const registeredThumbProvider = vi.fn(() => () => undefined);

    const dispose = bootTemplates({
      backgrounds: services.backgrounds,
      blobPins: services.blobPins,
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      device: services.device,
      scheduler: services.scheduler,
      clock: services.clock,
      ids: services.ids,
      bridge: services.bridge,
      createWorker,
      registerLibraryTemplates: registeredTemplates,
      registerThumbnailProvider: registeredThumbProvider,
    });

    try {
      expect(registeredTemplates).toHaveBeenCalledTimes(1);
      expect(registeredThumbProvider).toHaveBeenCalledTimes(1);
      // ThumbnailService is not created eagerly during boot
      expect(getActiveThumbnailService()).toBeNull();
      expect(createWorker).not.toHaveBeenCalled();

      // Created lazily on first request
      const svc = await ensureThumbnailService();
      expect(svc).not.toBeNull();
      expect(getActiveThumbnailService()).toBe(svc);
    } finally {
      dispose();
      await services.dispose();
    }
  });
});
