import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAccessor } from '@/model';
import { t } from '@/ui/strings';
import { getActiveToast, getToastQueueLength, resetToasts } from '../status';
import { createSyncEventHandler } from './events';

afterEach(() => {
  resetToasts();
});

function library(titles: Record<string, string>): () => Pick<LibraryAccessor, 'notebooks'> {
  const accessor = {
    notebooks: {
      get: (id: string) => {
        const title = titles[id];
        return title === undefined ? null : { id, title };
      },
    },
  } as unknown as Pick<LibraryAccessor, 'notebooks'>;
  return () => accessor;
}

describe('createSyncEventHandler', () => {
  it('shows exactly one toast with a Restore action per trashedElsewhere event', () => {
    const restore = vi.fn(() => Promise.resolve());
    const handle = createSyncEventHandler({
      library: library({ 'nb-1': '  Physics  ' }),
      restore,
      untitled: t('library.untitled'),
    });
    handle({ type: 'trashedElsewhere', notebookId: 'nb-1' });
    expect(getToastQueueLength()).toBe(1);
    const toast = getActiveToast();
    expect(toast?.message).toBe(t('sync.movedToTrashToast', { title: 'Physics' }));
    expect(toast?.action?.label).toBe(t('library.restore'));

    toast?.action?.onAction();
    expect(restore).toHaveBeenCalledWith('nb-1');
    expect(getToastQueueLength()).toBe(1);
  });

  it('names an untitled notebook "Untitled" and reports a failed restore as a diagnostic only', async () => {
    const toast = vi.fn(() => () => undefined);
    const codes: string[] = [];
    const handle = createSyncEventHandler({
      library: library({ 'nb-2': '   ' }),
      restore: () => Promise.reject(new Error('gone')),
      untitled: 'Untitled',
      toast,
      onDiagnostic: (code) => {
        codes.push(code);
      },
    });
    handle({ type: 'trashedElsewhere', notebookId: 'nb-2' });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'sync.movedToTrashToast', params: { title: 'Untitled' } }),
    );
    const options = (toast.mock.calls[0] as unknown as [{ action: { run: () => void } }])[0];
    options.action.run();
    await Promise.resolve();
    await Promise.resolve();
    expect(codes).toEqual(['app.restoreFailed']);
  });

  it('shows nothing for a notebook this device does not have', () => {
    const codes: string[] = [];
    const handle = createSyncEventHandler({
      library: library({}),
      restore: () => Promise.resolve(),
      untitled: 'Untitled',
      onDiagnostic: (code) => {
        codes.push(code);
      },
    });
    handle({ type: 'trashedElsewhere', notebookId: 'nb-missing' });
    expect(getToastQueueLength()).toBe(0);
    expect(codes).toEqual(['app.trashedElsewhereMissing']);
  });
});
