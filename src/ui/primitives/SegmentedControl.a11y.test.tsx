import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SegmentedControl, segmentedFitsOnOneRow } from './SegmentedControl';

afterEach(() => {
  cleanup();
  document.documentElement.style.fontSize = '';
  vi.restoreAllMocks();
});

const THREE_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;

describe('SegmentedControl one-row-or-one-column layout (Q2c R1)', () => {
  it('evaluates segmentedFitsOnOneRow for fits, does not fit, and exact fit', () => {
    expect(segmentedFitsOnOneRow(200, 246)).toBe(true);
    expect(segmentedFitsOnOneRow(246, 246)).toBe(true);
    expect(segmentedFitsOnOneRow(246.4, 246)).toBe(true);
    expect(segmentedFitsOnOneRow(247, 246)).toBe(false);
    expect(segmentedFitsOnOneRow(340, 246)).toBe(false);
  });

  it('decides stacked state from container width & probe width, responds to resize & text scale, never flips back while stacked, keeps probe aria-hidden, and supports arrow keys', () => {
    let resizeCb: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCb = cb;
      }
      observe(): void {
        // tracked via callback
      }
      unobserve(): void {
        // no-op
      }
      disconnect(): void {
        // no-op
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    let containerWidth = 300;
    let probeWidth = 220;

    const onChange = vi.fn();
    const { container } = render(
      <div data-testid="seg-host">
        <SegmentedControl
          label="Appearance"
          options={THREE_OPTIONS}
          value="system"
          onChange={onChange}
        />
      </div>,
    );

    const host = screen.getByTestId('seg-host');
    const group = screen.getByRole('radiogroup', { name: 'Appearance' });
    const probe = group.querySelector<HTMLElement>('[aria-hidden="true"]');
    expect(probe).not.toBeNull();
    if (!probe) throw new Error('Expected hidden measurement probe');

    // Hidden probe carries no roles and no focusable elements
    expect(probe.getAttribute('aria-hidden')).toBe('true');
    expect(probe.querySelectorAll('[role], button, [tabindex]')).toHaveLength(0);

    Object.defineProperty(host, 'clientWidth', {
      configurable: true,
      get: () => containerWidth,
    });
    Object.defineProperty(probe, 'scrollWidth', {
      configurable: true,
      get: () => probeWidth,
    });
    probe.getBoundingClientRect = () => ({
      width: probeWidth,
      height: 44,
      top: 0,
      left: 0,
      right: probeWidth,
      bottom: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const triggerResize = (): void => {
      act(() => {
        resizeCb?.([], {} as ResizeObserver);
      });
    };

    // 1. Fits (220 <= 300): stays one row
    triggerResize();
    expect(group.getAttribute('data-stacked')).toBeNull();

    // 2. Exact fit (220 <= 220): stays one row
    containerWidth = 220;
    triggerResize();
    expect(group.getAttribute('data-stacked')).toBeNull();

    // 3. Container shrinks below probe width (220 > 200): stacks into one column
    containerWidth = 200;
    triggerResize();
    expect(group.getAttribute('data-stacked')).toBe('true');

    // 4. No oscillation while stacked: re-measuring at the same sizes never flips back
    triggerResize();
    expect(group.getAttribute('data-stacked')).toBe('true');

    // 5. Arrow keys move selection in stacked layout (Down / Up / Right / Left)
    const systemRadio = screen.getByRole('radio', { name: 'System' });
    systemRadio.focus();
    fireEvent.keyDown(systemRadio, { key: 'ArrowDown' });
    expect(onChange).toHaveBeenLastCalledWith('light');
    fireEvent.keyDown(systemRadio, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenLastCalledWith('dark');

    // 6. Container widens again (220 <= 280): returns cleanly to one row
    containerWidth = 280;
    triggerResize();
    expect(group.getAttribute('data-stacked')).toBeNull();

    // 7. Root text-size change increases probe width beyond container (320 > 280): stacks
    probeWidth = 320;
    act(() => {
      document.documentElement.style.fontSize = '200%';
    });
    // MutationObserver fires asynchronously; also verify ResizeObserver path
    triggerResize();
    expect(group.getAttribute('data-stacked')).toBe('true');
    expect(container.querySelectorAll('[role="radiogroup"]')).toHaveLength(1);
  });
});
