import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE } from '@/model';
import { createTestServices } from '@/test/services';
import { notebookDefaults } from '../library/operations';
import {
  buildProceduralTemplateDefault,
  parseNewNotebookDefaults,
  writeNewNotebookDefaults,
} from './defaults';

describe('[SET-1] New notebook defaults parser and prefs.defaults persistence', () => {
  it('mirrors B9 notebookDefaults fallbacks on missing or invalid data', () => {
    expect(parseNewNotebookDefaults(undefined)).toEqual({
      size: { w: DEFAULT_PAGE_SIZE.w, h: DEFAULT_PAGE_SIZE.h },
      template: { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' },
      paper: 'white',
    });

    expect(
      parseNewNotebookDefaults({
        size: { w: -10, h: Number.NaN },
        template: null,
        paper: 'nonexistent-paper',
      }),
    ).toEqual({
      size: { w: DEFAULT_PAGE_SIZE.w, h: DEFAULT_PAGE_SIZE.h },
      template: { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' },
      paper: 'white',
    });
  });

  it('writes exact NotebookDefaults shape to prefs.defaults and round-trips through B9 notebookDefaults', async () => {
    const handle = await createTestServices();
    try {
      const next = {
        size: { w: 500, h: 700 },
        template: buildProceduralTemplateDefault('grid'),
        paper: 'ivory' as const,
      };
      writeNewNotebookDefaults(handle.services.prefs.accessor, next);

      const fromB13 = parseNewNotebookDefaults(handle.services.prefs.accessor.get('defaults'));
      expect(fromB13).toEqual(next);

      const fromB9 = notebookDefaults(
        handle.services as unknown as Parameters<typeof notebookDefaults>[0],
      );
      expect(fromB9.size).toEqual({ w: 500, h: 700 });
      expect(fromB9.paper).toBe('ivory');
      expect(fromB9.template).toEqual(next.template);
    } finally {
      await handle.dispose();
    }
  });
});
