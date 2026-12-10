// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SAMPLE_PROPS = {
  mode: 'pen' as const,
  value: '#18181BFF',
  customColors: [],
  onChange: () => undefined,
  onAddCustomColor: () => undefined,
  onDeleteCustomColor: () => undefined,
};

describe('[T14l] LazyColorPicker', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('renders nothing before load, renders ColorPicker once loaded, and synchronously after warming', async () => {
    let resolveMod!: (mod: { ColorPicker: (props: { mode: string }) => React.JSX.Element }) => void;
    const deferred = new Promise<{
      ColorPicker: (props: { mode: string }) => React.JSX.Element;
    }>((resolve) => {
      resolveMod = resolve;
    });
    vi.doMock('./ColorPicker', () => deferred);

    const { LazyColorPicker, peekColorPicker } = await import('./LazyColorPicker');
    expect(peekColorPicker()).toBeNull();

    render(<LazyColorPicker {...SAMPLE_PROPS} />);
    expect(screen.queryByTestId('mock-color-picker')).toBeNull();

    await act(async () => {
      resolveMod({
        ColorPicker: ({ mode }: { mode: string }) => (
          <div data-testid="mock-color-picker">{mode}</div>
        ),
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(peekColorPicker()).not.toBeNull();
    expect(screen.getByTestId('mock-color-picker').textContent).toBe('pen');

    cleanup();
    render(<LazyColorPicker {...SAMPLE_PROPS} mode="highlighter" />);
    expect(screen.getByTestId('mock-color-picker').textContent).toBe('highlighter');
  });

  it('recovers from a failed chunk load on the next mount', async () => {
    let attempts = 0;
    vi.doMock('./ColorPicker', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('chunk failed');
      return {
        ColorPicker: ({ mode }: { mode: string }) => (
          <div data-testid="mock-color-picker">{mode}</div>
        ),
      };
    });

    const { LazyColorPicker, peekColorPicker } = await import('./LazyColorPicker');
    const first = render(<LazyColorPicker {...SAMPLE_PROPS} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(attempts).toBe(1);
    expect(peekColorPicker()).toBeNull();
    expect(screen.queryByTestId('mock-color-picker')).toBeNull();
    first.unmount();

    render(<LazyColorPicker {...SAMPLE_PROPS} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(attempts).toBe(2);
    expect(screen.getByTestId('mock-color-picker').textContent).toBe('pen');
  });
});
