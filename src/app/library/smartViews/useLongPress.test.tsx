import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_DELAY_MS, useLongPress } from './useLongPress';

function Probe({
  disabled = false,
  onLongPress,
  onNavigate,
}: {
  readonly disabled?: boolean;
  readonly onLongPress: (pt: { x: number; y: number }) => void;
  readonly onNavigate: () => void;
}) {
  const lp = useLongPress({ disabled, onLongPress });
  return (
    <a
      href="#/view/sv-1"
      onPointerDown={lp.onPointerDown}
      onPointerMove={lp.onPointerMove}
      onPointerUp={lp.onPointerUp}
      onPointerCancel={lp.onPointerCancel}
      onContextMenu={(e) => {
        if (lp.consumeContextMenuSuppression()) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onLongPress({ x: e.clientX, y: e.clientY });
      }}
      onClick={(e) => {
        e.preventDefault();
        if (lp.consumeClickSuppression()) return;
        onNavigate();
      }}
    >
      Row
    </a>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useLongPress — [LIB-5] (B9b-fix R2)', () => {
  it('does not fire at 449 ms and fires at 450 ms for touch/pen, suppressing trailing click and duplicate contextmenu', () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const onNavigate = vi.fn();
    render(<Probe onLongPress={onLongPress} onNavigate={onNavigate} />);

    const link = screen.getByRole('link', { name: 'Row' });
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 80 });

    vi.advanceTimersByTime(LONG_PRESS_DELAY_MS - 1);
    expect(onLongPress).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress).toHaveBeenCalledWith({ x: 50, y: 80 });

    // Duplicate contextmenu from same press does not open a second time
    fireEvent.contextMenu(link, { clientX: 50, clientY: 80 });
    expect(onLongPress).toHaveBeenCalledTimes(1);

    // Trailing click does not navigate
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(link);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('cancels on pointer up at 300 ms and on 11 pt drift', () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const onNavigate = vi.fn();
    render(<Probe onLongPress={onLongPress} onNavigate={onNavigate} />);

    const link = screen.getByRole('link', { name: 'Row' });

    // Pointer up at 300 ms cancels
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'pen', clientX: 20, clientY: 20 });
    vi.advanceTimersByTime(300);
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'pen' });
    vi.advanceTimersByTime(200);
    expect(onLongPress).not.toHaveBeenCalled();

    // 11 pt drift cancels
    fireEvent.pointerDown(link, { pointerId: 2, pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.pointerMove(link, { pointerId: 2, pointerType: 'touch', clientX: 31, clientY: 20 });
    vi.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('ignores mouse pointers and read-only mode', () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const onNavigate = vi.fn();
    const { rerender } = render(<Probe onLongPress={onLongPress} onNavigate={onNavigate} />);

    const link = screen.getByRole('link', { name: 'Row' });
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 10 });
    vi.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();

    rerender(<Probe disabled onLongPress={onLongPress} onNavigate={onNavigate} />);
    fireEvent.pointerDown(link, { pointerId: 2, pointerType: 'touch', clientX: 10, clientY: 10 });
    vi.advanceTimersByTime(500);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('clears click suppression after pointerup with no click so a later click or Enter navigates (Nit 2)', () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const onNavigate = vi.fn();
    render(<Probe onLongPress={onLongPress} onNavigate={onNavigate} />);

    const link = screen.getByRole('link', { name: 'Row' });
    fireEvent.pointerDown(link, { pointerId: 1, pointerType: 'touch', clientX: 30, clientY: 40 });
    vi.advanceTimersByTime(LONG_PRESS_DELAY_MS);
    expect(onLongPress).toHaveBeenCalledTimes(1);

    // Finger lifts without a trailing click (e.g. slid off row)
    fireEvent.pointerUp(link, { pointerId: 1, pointerType: 'touch' });
    vi.advanceTimersByTime(0);

    // Later keyboard Enter / click navigates normally
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
