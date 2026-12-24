/**
 * NEN-COVER-BLOB: the order between `revokeObjectURL` and the card's `<img>`. A browser still loading a URL that is
 * revoked logs "Failed to load resource", so no URL may be revoked while a card shows it. See docs/notes/COVER-BLOB.md.
 */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notebookOf, type PageEntry } from '@/model';
import { createTestServices } from '@/test/services';
import { setActiveThumbnailService } from '../runtime';
import { THUMB_REVOKE_GRACE_MS, createThumbnailService } from '../thumbnails';
import { LibraryCoverThumbnail } from './LibraryCoverThumbnail';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  setActiveThumbnailService(null);
  vi.restoreAllMocks();
});

async function setup(maxEntries: number, notebooks: number) {
  const { services, frames } = await createTestServices();
  const created: string[] = [];
  const revoked: string[] = [];
  /** Revocations made while a card still pointed at the URL. */
  const revokedInUse: string[] = [];
  const srcs = () => [...document.querySelectorAll('img')].map((img) => img.getAttribute('src'));
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    created.push(`blob:cover-${String(created.length + 1)}`);
    return created.at(-1) ?? '';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
    revoked.push(url);
    if (srcs().includes(url)) revokedInUse.push(url);
  });

  const covers: { readonly id: string; readonly page: PageEntry }[] = [];
  for (let i = 0; i < notebooks; i++) {
    const id = services.ids.newId();
    const nb = notebookOf(await services.docStore.open(`nb:${id}`), services.model);
    nb.ensureMeta({ notebookId: id }, 'local');
    nb.pages.create({ order: 'a0' }, 'local');
    const page = nb.pages.list()[0];
    if (page === undefined) throw new Error('No page');
    covers.push({ id, page });
  }

  let jobs = 0;
  const worker = {
    onmessage: null as ((ev: MessageEvent<unknown>) => void) | null,
    onerror: null,
    postMessage(msg: { id: string }) {
      jobs += 1;
      queueMicrotask(() => {
        const blob = new Blob([new Uint8Array([1])], { type: 'image/png' });
        worker.onmessage?.({
          data: { id: msg.id, ok: true, result: { blob, widthPx: 280, heightPx: 396 } },
        } as MessageEvent<unknown>);
      });
    },
    terminate: () => undefined,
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
    createWorker: () => worker as unknown as Worker,
    maxEntries,
  });
  setActiveThumbnailService(service);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        frames.flushAll();
        await new Promise((r) => setTimeout(r, 15));
      });
    }
  };
  const waitOutGrace = async (): Promise<void> => {
    await act(() => vi.advanceTimersByTimeAsync(THUMB_REVOKE_GRACE_MS));
  };
  return {
    services,
    service,
    jobs: () => jobs,
    waitOutGrace,
    covers,
    created,
    revoked,
    revokedInUse,
    srcs,
    settle,
  };
}

describe('[NEN-COVER-BLOB] library cover object URLs', () => {
  it('a replaced picture is revoked only after the card has left it', async () => {
    const t = await setup(64, 1);
    const [cover] = t.covers;
    if (cover === undefined) throw new Error('No cover');
    render(<LibraryCoverThumbnail notebookId={cover.id} />);
    await t.settle();
    expect(t.srcs()).toEqual(['blob:cover-1']);

    act(() => {
      t.service.requestPage({ ...cover.page, paper: 'dark' }, { immediate: true });
    });
    await t.settle();

    // (jsdom's IndexedDB does not keep a Blob, so the cover can be rendered more than twice here.)
    expect(t.created.length).toBeGreaterThanOrEqual(2);
    expect(t.srcs()).toEqual([t.created.at(-1)]);
    expect(t.revoked).toEqual([]);
    await t.waitOutGrace();
    expect(t.revoked).toEqual(t.created.slice(0, -1));
    cleanup();
    t.service.destroy();
    expect(t.revoked).toEqual(t.created);
    expect(t.revokedInUse).toEqual([]);
    await t.services.dispose();
  });

  it('mounted cards keep their pictures past the limit, without rendering for ever (COVER-EVICT)', async () => {
    const t = await setup(1, 3);
    const view = render(
      <>
        {t.covers.map(({ id }) => (
          <LibraryCoverThumbnail key={id} notebookId={id} />
        ))}
      </>,
    );
    await t.settle();

    await t.settle();
    const shown = t.srcs();
    expect(shown).toHaveLength(3);
    const jobs = t.jobs();
    const made = t.created.length;
    // jsdom renders each cover at most twice (see above), never once per eviction.
    expect(jobs).toBeLessThanOrEqual(6);
    await t.settle();
    await t.settle();
    await t.waitOutGrace();
    expect(t.jobs()).toBe(jobs);
    expect(t.created.length).toBe(made);
    expect(t.srcs()).toEqual(shown);

    // The page sidebar's pictures still have the whole limit to themselves.
    const [first] = t.covers;
    if (first === undefined) throw new Error('No cover');
    const other = { ...first.page, id: 'sidebar-page' };
    act(() => {
      t.service.requestPage(other);
    });
    await t.settle();
    expect(t.service.get(other.id)).not.toBeNull();
    expect(t.srcs()).toEqual(shown);

    // Once the cards are gone, the next picture brings the cache back to its limit.
    view.unmount();
    act(() => {
      t.service.requestPage({ ...other, id: 'another-page' });
    });
    await t.settle();
    expect(t.service.stats().entries).toBe(1);
    await t.waitOutGrace();
    expect(t.revoked.length).toBe(t.created.length - 1);
    t.service.destroy();
    expect([...t.revoked].sort()).toEqual([...t.created].sort());
    expect(t.revokedInUse).toEqual([]);
    await t.services.dispose();
  });

  it('destroy revokes what still waits, once', async () => {
    const t = await setup(64, 1);
    const [cover] = t.covers;
    if (cover === undefined) throw new Error('No cover');
    const view = render(<LibraryCoverThumbnail notebookId={cover.id} />);
    await t.settle();
    act(() => {
      t.service.requestPage({ ...cover.page, paper: 'dark' }, { immediate: true });
    });
    await t.settle();
    expect(t.revoked).toEqual([]);
    view.unmount();
    t.service.destroy();
    expect(t.revoked).toEqual(t.created);
    await t.waitOutGrace();
    expect(t.revoked).toEqual(t.created);
    await t.services.dispose();
  });
});
