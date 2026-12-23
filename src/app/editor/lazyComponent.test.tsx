// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLazyComponent } from './lazyComponent';

function Sample({ label }: { readonly label: string }) {
  return <div data-testid="sample">{label}</div>;
}

describe('createLazyComponent', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders nothing while cold, then mounts once loaded, and synchronously thereafter', async () => {
    let resolveComp!: (c: typeof Sample) => void;
    const loader = vi.fn(
      () =>
        new Promise<typeof Sample>((resolve) => {
          resolveComp = resolve;
        }),
    );
    const lazy = createLazyComponent(loader);
    const Lazy = lazy.Component;

    render(<Lazy label="hello" />);
    expect(screen.queryByTestId('sample')).toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveComp(Sample);
      await Promise.resolve();
    });
    expect(screen.getByTestId('sample').textContent).toBe('hello');

    cleanup();
    render(<Lazy label="warm" />);
    expect(screen.getByTestId('sample').textContent).toBe('warm');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('calls onError on failed load and retries on the next mount', async () => {
    const onError = vi.fn();
    const loader = vi
      .fn<() => Promise<typeof Sample>>()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValueOnce(Sample);
    const lazy = createLazyComponent(loader, { onError });
    const Lazy = lazy.Component;

    const { unmount } = render(<Lazy label="retry" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByTestId('sample')).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    unmount();

    render(<Lazy label="retry" />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('sample').textContent).toBe('retry');
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
