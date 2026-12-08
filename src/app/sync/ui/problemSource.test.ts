import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NotebookProblem } from '@/sync';
import { TEST_SYNC_STATUS } from '@/test/syncHandle';
import { INITIAL_SYNC_VIEW, syncViewStore } from '../store';
import { createSyncProblemSource } from './problemSource';

function publish(problems: readonly NotebookProblem[], pendingChanges = 0): void {
  syncViewStore.setState({
    status: { ...TEST_SYNC_STATUS, state: 'synced', problems: [...problems], pendingChanges },
  });
}

afterEach(() => {
  syncViewStore.setState(INITIAL_SYNC_VIEW, true);
});

describe('createSyncProblemSource (B9 notebook problem feed)', () => {
  it('reports nothing while unbound or for a notebook without problems', () => {
    const source = createSyncProblemSource({ resolve: vi.fn(() => Promise.resolve()) });
    expect(source.get('nb-1')).toBeUndefined();
    publish([{ notebookId: 'nb-2', code: 'readOnly' }]);
    expect(source.get('nb-1')).toBeUndefined();
  });

  it("turns the engine's notebook problems into Library badges", () => {
    const source = createSyncProblemSource({ resolve: vi.fn(() => Promise.resolve()) });
    publish([
      { notebookId: 'nb-1', code: 'quarantined' },
      { notebookId: 'nb-1', code: 'readOnly' },
      { notebookId: 'nb-2', code: 'notebookUpdateRequired' },
    ]);
    expect(source.get('nb-1')).toEqual({ quarantined: true, readOnly: true });
    expect(source.get('nb-2')).toEqual({ syncUpdate: true });
  });

  it('notifies only when the set of problems changes, not on every status tick', () => {
    const source = createSyncProblemSource({ resolve: vi.fn(() => Promise.resolve()) });
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    publish([], 3);
    publish([], 4);
    expect(listener).not.toHaveBeenCalled();
    publish([{ notebookId: 'nb-1', code: 'quarantined' }], 4);
    expect(listener).toHaveBeenCalledTimes(1);
    publish([{ notebookId: 'nb-1', code: 'quarantined' }], 5);
    expect(listener).toHaveBeenCalledTimes(1);
    publish([]);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    publish([{ notebookId: 'nb-1', code: 'readOnly' }]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('retries through retryNow', async () => {
    const resolve = vi.fn(() => Promise.resolve());
    const source = createSyncProblemSource({ resolve });
    await source.retry?.('nb-1');
    expect(resolve).toHaveBeenCalledWith('retryNow');
  });
});
