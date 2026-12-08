import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAGE_SIZE, notebookDocId, notebookOf } from '@/model';
import { createTestServices } from '@/test/services';
import { getActiveToast, resetToasts } from '../status';
import { createNotebook } from './operations';

describe('createNotebook D5 custom template check (B4 ruling 5)', () => {
  it('registers custom template asset in nb.assets before pages.create when blob exists', async () => {
    resetToasts();
    const { services } = await createTestServices();
    try {
      const bytes = new Uint8Array([137, 80, 78, 71]);
      const sha256 = await services.blobStore.put(
        new Blob([bytes], { type: 'image/png' }),
        'image/png',
      );

      const entry = await createNotebook(
        services,
        {
          title: 'Custom Notebook',
          folder: null,
          cover: { kind: 'page1' },
          defaults: {
            size: DEFAULT_PAGE_SIZE,
            paper: 'white',
            template: {
              kind: 'custom',
              customId: 'c1',
              name: 'Grid Photo',
              blob: sha256,
              mime: 'image/png',
              bytes: bytes.byteLength,
              sourceKind: 'image',
              naturalSize: { w: 600, h: 800 },
            },
          },
        },
        (write) => write(),
      );

      const docId = notebookDocId(entry.id);
      const doc = await services.docStore.open(docId);
      try {
        const nb = notebookOf(doc, services.model);
        expect(nb.asset(sha256)).not.toBeNull();
        expect(nb.asset(sha256)?.kind).toBe('template');
        const defaultTpl = nb.meta()?.defaults.template as { blob?: string } | undefined;
        const pageTpl = nb.pages.list()[0]?.template as { blob?: string } | undefined;
        expect(defaultTpl?.blob).toBe(sha256);
        expect(pageTpl?.blob).toBe(sha256);
      } finally {
        services.docStore.release(docId);
      }
      expect(getActiveToast()).toBeNull();
    } finally {
      await services.dispose();
      resetToasts();
    }
  });

  it('falls back to lined template and shows a warning toast when custom template blob is missing', async () => {
    resetToasts();
    const { services } = await createTestServices();
    const hasSpy = vi.spyOn(services.blobStore, 'has');
    try {
      const missingSha = 'f'.repeat(64);
      const entry = await createNotebook(
        services,
        {
          title: 'Fallback Notebook',
          folder: null,
          cover: { kind: 'page1' },
          defaults: {
            size: DEFAULT_PAGE_SIZE,
            paper: 'ivory',
            template: {
              kind: 'custom',
              customId: 'c-missing',
              name: 'Missing',
              blob: missingSha,
              mime: 'image/png',
              bytes: 42,
              sourceKind: 'image',
              naturalSize: { w: 600, h: 800 },
            },
          },
        },
        (write) => write(),
      );

      expect(hasSpy).toHaveBeenCalledWith(missingSha);
      const docId = notebookDocId(entry.id);
      const doc = await services.docStore.open(docId);
      try {
        const nb = notebookOf(doc, services.model);
        expect(nb.asset(missingSha)).toBeNull();
        expect(nb.meta()?.defaults.template).toEqual({ kind: 'lined' });
        expect(nb.pages.list()[0]?.template).toEqual({ kind: 'lined' });
      } finally {
        services.docStore.release(docId);
      }
      const toast = getActiveToast();
      expect(toast).not.toBeNull();
      expect(toast?.tone).toBe('warning');
    } finally {
      await services.dispose();
      resetToasts();
    }
  });
});
