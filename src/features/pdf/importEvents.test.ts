/**
 * "A PDF became a notebook or was inserted into one" (B7 item 5): notices wait while the text job has not loaded yet
 * and reach it when it subscribes, so an early import makes the job start at once with that PDF first.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  notifyPdfImported,
  onPdfImported,
  PENDING_IMPORTS_LIMIT,
  resetPdfImportEventsForTests,
} from './importEvents';

afterEach(() => {
  resetPdfImportEventsForTests();
});

describe('PDF import notices', () => {
  it('keep the notices nobody heard and replay them to the next subscriber only', () => {
    notifyPdfImported('nb-1', 'h1');
    notifyPdfImported('nb-2', 'h2');
    const first = vi.fn();
    onPdfImported(first);
    expect(first.mock.calls).toEqual([
      ['nb-1', 'h1'],
      ['nb-2', 'h2'],
    ]);

    const second = vi.fn();
    onPdfImported(second);
    expect(second).not.toHaveBeenCalled();
  });

  it('reach every listener live until it unsubscribes, then wait again', () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = onPdfImported(first);
    const offSecond = onPdfImported(second);
    notifyPdfImported('nb-1', 'h1');
    offFirst();
    notifyPdfImported('nb-2', 'h2');
    expect(first.mock.calls).toEqual([['nb-1', 'h1']]);
    expect(second.mock.calls).toEqual([
      ['nb-1', 'h1'],
      ['nb-2', 'h2'],
    ]);

    offSecond();
    notifyPdfImported('nb-3', 'h3');
    const late = vi.fn();
    onPdfImported(late);
    expect(late.mock.calls).toEqual([['nb-3', 'h3']]);
  });

  it('let a listener unsubscribe while the others are notified', () => {
    const calls: string[] = [];
    const offFirst = onPdfImported(() => {
      calls.push('first');
      offFirst();
    });
    onPdfImported(() => {
      calls.push('second');
    });
    notifyPdfImported('nb-1', 'h1');
    notifyPdfImported('nb-2', 'h2');
    expect(calls).toEqual(['first', 'second', 'second']);
  });

  it('keep at most PENDING_IMPORTS_LIMIT waiting notices, dropping the oldest', () => {
    for (let index = 0; index <= PENDING_IMPORTS_LIMIT; index++) {
      notifyPdfImported(`nb-${String(index)}`, `h${String(index)}`);
    }
    const listener = vi.fn();
    onPdfImported(listener);
    expect(listener).toHaveBeenCalledTimes(PENDING_IMPORTS_LIMIT);
    expect(listener.mock.calls[0]).toEqual(['nb-1', 'h1']);
    const last = String(PENDING_IMPORTS_LIMIT);
    expect(listener.mock.calls.at(-1)).toEqual([`nb-${last}`, `h${last}`]);
  });

  it('forget every listener and waiting notice on reset', () => {
    const listener = vi.fn();
    onPdfImported(listener);
    resetPdfImportEventsForTests();
    notifyPdfImported('nb-1', 'h1');
    expect(listener).not.toHaveBeenCalled();

    resetPdfImportEventsForTests();
    const next = vi.fn();
    onPdfImported(next);
    expect(next).not.toHaveBeenCalled();
  });
});
