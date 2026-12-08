import { describe, expect, it, vi } from 'vitest';
import { createNotebookHistory, pageDocId } from '@/model';
import { createFakeClock } from '@/test/data';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createPageDocs, OPEN_ATTEMPTS, OPEN_RETRY_MS } from './docs';

function setup() {
  const docs = createMemoryDocs();
  const clock = createFakeClock();
  const kit = createModelKit(docs, clock);
  const history = createNotebookHistory({ docs, origins: kit.model.origins });
  const onOpened = vi.fn();
  const onClosing = vi.fn();
  const pages = createPageDocs({ docs, model: kit.model, history, onOpened, onClosing });
  return { docs, clock, kit, history, pages, onOpened, onClosing };
}

/** Lets the fixture's open promises and the page-docs callbacks settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe('createPageDocs', () => {
  it('opens wanted pages, builds accessors and releases pages that leave the window', async () => {
    const t = setup();
    t.pages.setWanted(['a', 'b']);
    const a = await t.pages.opened('a');
    await t.pages.opened('b');
    expect(a).not.toBeNull();
    expect(t.pages.get('a')).toBe(a);
    expect(t.onOpened).toHaveBeenCalledTimes(2);
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
    t.pages.setWanted(['b']);
    expect(t.onClosing).toHaveBeenCalledWith('a');
    expect(t.pages.get('a')).toBeNull();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
    expect(t.pages.openIds()).toEqual(['b']);
  });

  it('balances an open that resolves after the page left the window', async () => {
    const t = setup();
    const go = t.docs.hold(pageDocId('a'));
    t.pages.setWanted(['a']);
    const ready = t.pages.opened('a');
    t.pages.setWanted([]);
    go();
    await expect(ready).resolves.toBeNull();
    expect(t.onOpened).not.toHaveBeenCalled();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
  });

  it('keeps a page wanted again before its open resolved', async () => {
    const t = setup();
    const go = t.docs.hold(pageDocId('a'));
    t.pages.setWanted(['a']);
    t.pages.setWanted([]);
    t.pages.setWanted(['a']);
    go();
    await expect(t.pages.opened('a')).resolves.not.toBeNull();
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
  });

  it('logs a failed open, renders nothing for it and retries when wanted again', async () => {
    const t = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    t.docs.fail(pageDocId('a'), 1);
    t.pages.setWanted(['a']);
    await expect(t.pages.opened('a')).resolves.toBeNull();
    expect(error).toHaveBeenCalled();
    expect(t.pages.get('a')).toBeNull();
    expect(t.pages.openIds()).toEqual([]);
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
    // Leaving the window drops the pending retry; coming back opens the page afresh.
    t.pages.setWanted([]);
    expect(t.clock.pendingTimers()).toBe(0);
    t.pages.setWanted(['a']);
    const a = await t.pages.opened('a');
    expect(a).not.toBeNull();
    expect(t.pages.get('a')).toBe(a);
    expect(t.onOpened).toHaveBeenCalledWith('a', a);
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
    error.mockRestore();
  });

  it('retries a failed open of a page that stays wanted, with backoff, up to the bound', async () => {
    const t = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const open = vi.spyOn(t.docs, 'open');
    t.docs.fail(pageDocId('a'));
    t.pages.setWanted(['a', 'b']);
    await settle();
    expect(open.mock.calls.filter(([id]) => id === pageDocId('a'))).toHaveLength(1);
    // A window change that keeps the page leaves it to its retries.
    t.pages.setWanted(['a', 'b', 'c']);
    await settle();
    expect(open.mock.calls.filter(([id]) => id === pageDocId('a'))).toHaveLength(1);
    t.clock.advance(OPEN_RETRY_MS - 1);
    await settle();
    expect(open.mock.calls.filter(([id]) => id === pageDocId('a'))).toHaveLength(1);
    t.clock.advance(1);
    await settle();
    expect(open.mock.calls.filter(([id]) => id === pageDocId('a'))).toHaveLength(2);
    t.clock.advance(2 * OPEN_RETRY_MS);
    await settle();
    expect(open.mock.calls.filter(([id]) => id === pageDocId('a'))).toHaveLength(OPEN_ATTEMPTS);
    // The round is spent: nothing more is scheduled.
    expect(t.clock.pendingTimers()).toBe(0);
    t.clock.advance(60 * OPEN_RETRY_MS);
    await settle();
    expect(open.mock.calls.filter(([id]) => id === pageDocId('a'))).toHaveLength(OPEN_ATTEMPTS);
    expect(t.pages.get('a')).toBeNull();
    expect(t.pages.openIds()).toEqual(['b', 'c']);
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
    expect(error).toHaveBeenCalledTimes(OPEN_ATTEMPTS);
    error.mockRestore();
  });

  it('opens a failed page once a backoff retry succeeds', async () => {
    const t = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    t.docs.fail(pageDocId('a'), 1);
    t.pages.setWanted(['a']);
    await settle();
    expect(t.pages.get('a')).toBeNull();
    t.clock.advance(OPEN_RETRY_MS);
    const a = await t.pages.opened('a');
    expect(a).not.toBeNull();
    expect(t.onOpened).toHaveBeenCalledWith('a', a);
    expect(t.clock.pendingTimers()).toBe(0);
    error.mockRestore();
  });

  it('retry() opens a failed page now with a fresh round, and is a no-op otherwise', async () => {
    const t = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const open = vi.spyOn(t.docs, 'open');
    const opens = () => open.mock.calls.filter(([id]) => id === pageDocId('a')).length;
    t.docs.fail(pageDocId('a'), OPEN_ATTEMPTS + 1);
    t.pages.setWanted(['a', 'b']);
    await settle();
    t.clock.advance(OPEN_RETRY_MS);
    await settle();
    t.clock.advance(2 * OPEN_RETRY_MS);
    await settle();
    expect(opens()).toBe(OPEN_ATTEMPTS);
    // Not failed, unwanted: nothing to retry.
    expect(t.pages.retry('b')).toBe(false);
    expect(t.pages.retry('z')).toBe(false);
    // The spent page retries at once and gets a new round with its own backoff.
    expect(t.pages.retry('a')).toBe(true);
    expect(t.pages.retry('a')).toBe(false); // already opening
    await settle();
    expect(opens()).toBe(OPEN_ATTEMPTS + 1);
    expect(t.pages.get('a')).toBeNull();
    t.clock.advance(OPEN_RETRY_MS);
    const a = await t.pages.opened('a');
    expect(a).not.toBeNull();
    expect(opens()).toBe(OPEN_ATTEMPTS + 2);
    expect(t.pages.retry('a')).toBe(false); // open
    error.mockRestore();
  });

  it('cancels pending retries on destroy', async () => {
    const t = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    t.docs.fail(pageDocId('a'));
    t.pages.setWanted(['a']);
    await settle();
    expect(t.clock.pendingTimers()).toBe(1);
    await t.pages.destroy();
    expect(t.clock.pendingTimers()).toBe(0);
    expect(t.pages.retry('a')).toBe(false);
    error.mockRestore();
  });

  it('pins an edited page through history after release so undo still reaches it', async () => {
    const t = setup();
    t.pages.setWanted(['a']);
    const a = await t.pages.opened('a');
    if (a === null) throw new Error('not opened');
    t.history.run('ink', null, () => {
      a.ensureMeta({ notebookId: 'nb1' }, 'local');
      a.setStroke('s1', new Uint8Array([1]), 'local');
    });
    t.pages.setWanted([]);
    // The history pin keeps the document alive in the provider.
    expect(t.docs.refCount(pageDocId('a'))).toBe(1);
    expect(t.history.undo()).not.toBeNull();
    expect(a.stroke('s1')).toBeNull();
    t.history.destroy();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
  });

  it('waits for pending opens to release their provider references on destroy', async () => {
    const t = setup();
    const id = pageDocId('a');
    const release = t.docs.hold(id);
    t.pages.setWanted(['a']);
    const closing = t.pages.destroy();
    expect(t.pages.destroy()).toBe(closing);
    release();
    await closing;
    expect(t.docs.refCount(id)).toBe(0);
    expect(t.onOpened).not.toHaveBeenCalled();
  });

  it('destroy releases every open document once and is idempotent', async () => {
    const t = setup();
    t.pages.setWanted(['a', 'b']);
    await Promise.all([t.pages.opened('a'), t.pages.opened('b')]);
    await t.pages.destroy();
    await t.pages.destroy();
    expect(t.docs.refCount(pageDocId('a'))).toBe(0);
    expect(t.docs.refCount(pageDocId('b'))).toBe(0);
    expect(t.pages.isReadOnly('a')).toBe(false);
  });

  describe('hold (B3s-fix ruling 1)', () => {
    it('opens and attaches a page outside the window before ready resolves', async () => {
      const t = setup();
      t.pages.setWanted(['a']);
      const hold = t.pages.hold('z');
      const z = await hold.ready;
      expect(z).not.toBeNull();
      expect(t.pages.get('z')).toBe(z);
      expect(t.onOpened).toHaveBeenCalledWith('z', z);
      expect(t.docs.refCount(pageDocId('z'))).toBe(1);
    });

    it('counts holds: the page closes only on the last release, and release is idempotent', async () => {
      const t = setup();
      const one = t.pages.hold('z');
      const two = t.pages.hold('z');
      await Promise.all([one.ready, two.ready]);
      expect(t.docs.refCount(pageDocId('z'))).toBe(1);
      one.release();
      one.release();
      expect(t.pages.get('z')).not.toBeNull();
      two.release();
      two.release();
      expect(t.pages.get('z')).toBeNull();
      expect(t.onClosing).toHaveBeenCalledWith('z');
      expect(t.docs.refCount(pageDocId('z'))).toBe(0);
    });

    it('setWanted never closes a held page', async () => {
      const t = setup();
      t.pages.setWanted(['a']);
      const hold = t.pages.hold('a');
      await hold.ready;
      t.pages.setWanted([]);
      expect(t.pages.get('a')).not.toBeNull();
      expect(t.onClosing).not.toHaveBeenCalled();
      hold.release();
      expect(t.pages.get('a')).toBeNull();
    });

    it('keeps a page in the wanted window open after the last release', async () => {
      const t = setup();
      t.pages.setWanted(['a']);
      const hold = t.pages.hold('a');
      await hold.ready;
      hold.release();
      expect(t.pages.get('a')).not.toBeNull();
    });

    it('resolves null for a failed open', async () => {
      const t = setup();
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      t.docs.fail(pageDocId('z'), 1);
      const hold = t.pages.hold('z');
      await expect(hold.ready).resolves.toBeNull();
      hold.release();
      expect(t.docs.refCount(pageDocId('z'))).toBe(0);
      error.mockRestore();
    });

    it('resolves null after destroy, and a hold taken before destroy balances its open', async () => {
      const t = setup();
      const early = t.pages.hold('y');
      await t.pages.destroy();
      early.release();
      expect(t.docs.refCount(pageDocId('y'))).toBe(0);
      const late = t.pages.hold('z');
      await expect(late.ready).resolves.toBeNull();
      expect(() => {
        late.release();
      }).not.toThrow();
      expect(t.docs.refCount(pageDocId('z'))).toBe(0);
    });
  });
});
