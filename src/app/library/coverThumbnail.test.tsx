import { act, cleanup, render, screen } from '@testing-library/react';
import type { ComponentType, JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

/**
 * The Library cover thumbnail is a lazy chunk. When its import fails (offline before the chunk is cached), Vite's
 * preload helper rejects, or resolves `undefined` when B14's `vite:preloadError` listener prevents the error. The card
 * must keep its plain fill, throw nothing, and try again later.
 */

const { loadLibraryCoverThumbnail } = vi.hoisted(() => ({
  loadLibraryCoverThumbnail: vi.fn<() => Promise<unknown>>(),
}));
vi.mock('@/features/templates/boot', () => ({ loadLibraryCoverThumbnail }));

function Thumbnail({ notebookId }: { readonly notebookId: string }): JSX.Element {
  return <img alt="" data-testid="thumbnail" data-notebook={notebookId} />;
}
const CHUNK = { LibraryCoverThumbnail: Thumbnail };
const FETCH_FAILED = new TypeError('Failed to fetch dynamically imported module');

type Fill = ComponentType<{ readonly notebookId: string }>;

/** A fresh copy of the loader module per test, so a thumbnail loaded in one test is not reused by the next. */
async function freshFill(): Promise<Fill> {
  vi.resetModules();
  return (await import('./coverThumbnail')).LibraryCoverThumbnailFill;
}

/** A card preview as `NotebookCard` renders it: the fill, then the rest of the card. */
function showCard(Fill: Fill, notebookId = 'nb-1') {
  return render(
    <div data-testid={`preview-${notebookId}`}>
      <Fill notebookId={notebookId} />
      <span>Field sketches</span>
    </div>,
  );
}

/** Lets the import settle and React commit what follows. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** The plain fill: the preview holds only the rest of the card, and no thumbnail. */
function expectPlainFill(notebookId = 'nb-1'): void {
  const preview = screen.getByTestId(`preview-${notebookId}`);
  expect(preview.children).toHaveLength(1);
  expect(preview.textContent).toBe('Field sketches');
  expect(screen.queryByTestId('thumbnail')).toBeNull();
}

let consoleError: MockInstance<typeof console.error>;
const pageErrors: unknown[] = [];
const onPageError = (event: ErrorEvent): void => {
  pageErrors.push(event.error);
};

beforeEach(() => {
  loadLibraryCoverThumbnail.mockReset();
  pageErrors.length = 0;
  window.addEventListener('error', onPageError);
  consoleError = vi.spyOn(console, 'error');
});

afterEach(() => {
  cleanup();
  window.removeEventListener('error', onPageError);
  consoleError.mockRestore();
});

/** No page error and no React error log (an unhandled rejection fails the run on its own). */
function expectNoPageError(): void {
  expect(pageErrors).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
}

describe('LibraryCoverThumbnailFill when the lazy chunk is missing', () => {
  it('keeps the plain fill without throwing when the import rejects, and a later mount tries again', async () => {
    const Fill = await freshFill();
    loadLibraryCoverThumbnail.mockRejectedValue(FETCH_FAILED);

    const first = showCard(Fill);
    await settle();
    expectPlainFill();
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(1);

    first.unmount();
    showCard(Fill);
    await settle();
    expectPlainFill();
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(2);
    expectNoPageError();
  });

  it('keeps the plain fill without throwing when the import resolves undefined (prevented preload error)', async () => {
    const Fill = await freshFill();
    loadLibraryCoverThumbnail.mockResolvedValue(undefined);

    const first = showCard(Fill);
    await settle();
    expectPlainFill();

    first.unmount();
    showCard(Fill);
    await settle();
    expectPlainFill();
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(2);
    expectNoPageError();
  });

  it('shows the thumbnail when a later mount loads the chunk', async () => {
    const Fill = await freshFill();
    loadLibraryCoverThumbnail.mockRejectedValueOnce(FETCH_FAILED).mockResolvedValue(CHUNK);

    const first = showCard(Fill);
    await settle();
    expectPlainFill();

    first.unmount();
    showCard(Fill);
    await settle();
    expect(screen.getByTestId('thumbnail').getAttribute('data-notebook')).toBe('nb-1');
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(2);
    expectNoPageError();
  });

  it('tries again on the online event and shows the thumbnail in every card on screen, then keeps it', async () => {
    const Fill = await freshFill();
    loadLibraryCoverThumbnail.mockResolvedValueOnce(undefined).mockResolvedValue(CHUNK);

    showCard(Fill, 'nb-1');
    showCard(Fill, 'nb-2');
    await settle();
    expectPlainFill('nb-1');
    expectPlainFill('nb-2');
    // Both cards share the one import in flight.
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(2);
    expect(
      screen.getAllByTestId('thumbnail').map((img) => img.getAttribute('data-notebook')),
    ).toEqual(['nb-1', 'nb-2']);

    // A loaded thumbnail is kept: a new card shows it at once, and online events import nothing more.
    showCard(Fill, 'nb-3');
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(screen.getAllByTestId('thumbnail')).toHaveLength(3);
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(2);
    expectNoPageError();
  });

  it('stops listening for online events once no card is on screen', async () => {
    const Fill = await freshFill();
    loadLibraryCoverThumbnail.mockResolvedValue(undefined);

    const card = showCard(Fill);
    await settle();
    card.unmount();
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(loadLibraryCoverThumbnail).toHaveBeenCalledTimes(1);
    expectNoPageError();
  });
});
