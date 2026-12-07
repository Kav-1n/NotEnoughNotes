import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import {
  closeTopOverlay,
  computePopoverPosition,
  ContextMenu,
  Dialog,
  EmptyState,
  OverlayHost,
  Popover,
  ProgressIndicator,
  resetOverlayStack,
  Sheet,
  ToastPill,
} from './index';

afterEach(() => {
  cleanup();
  resetOverlayStack();
  resetLiveRegion();
  vi.useRealTimers();
});

describe('src/ui/overlays — OverlayHost, focus return, Escape & closeTopOverlay', () => {
  it('moves focus into Sheet, closes on Escape unless defaultPrevented, and returns focus to invoker', () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <OverlayHost />
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open sheet
          </button>
          <Sheet
            open={open}
            onClose={() => {
              setOpen(false);
            }}
            title="Export & share"
          >
            <p>Read-only body without buttons</p>
          </Sheet>
        </>
      );
    }

    render(<Harness />);
    expect(closeTopOverlay()).toBe(false);

    const trigger = screen.getByRole('button', { name: 'Open sheet' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Export & share' });
    expect(dialog).toBeTruthy();
    // m5: scrollable body without focusable children gets role="region" + tabindex="0"
    const bodyRegion = screen.getByRole('region', { name: 'Export & share' });
    expect(bodyRegion.getAttribute('tabindex')).toBe('0');

    // Escape with defaultPrevented does NOT close
    const prevented = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    prevented.preventDefault();
    act(() => {
      document.dispatchEvent(prevented);
    });
    expect(screen.getByRole('dialog', { name: 'Export & share' })).toBeTruthy();

    // Unprevented Escape closes and restores focus to trigger
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close programmatically via closeTopOverlay() (B12 contract)
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeTruthy();
    act(() => {
      expect(closeTopOverlay()).toBe(true);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Popover positions toward non-writing side (R12) and renders as Sheet at compact', () => {
    const anchor = { left: 500, top: 60, right: 544, bottom: 104, width: 44, height: 44 };
    const rightHandPos = computePopoverPosition(anchor, 'right', 1180, 820, 320);
    const leftHandPos = computePopoverPosition(anchor, 'left', 1180, 820, 320);
    expect(Number.parseInt(String(rightHandPos.insetInlineStart), 10)).toBeLessThan(
      Number.parseInt(String(leftHandPos.insetInlineStart), 10),
    );

    const onClose = vi.fn();
    render(
      <Popover open onClose={onClose} title="Pen options" compact>
        <p>Body</p>
      </Popover>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Pen options' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('data-sheet-detent')).toBe('medium');
  });

  it('ContextMenu supports arrow/Home/End navigation and invokes selection', () => {
    const onCut = vi.fn();
    const onDelete = vi.fn();
    const onClose = vi.fn();

    render(
      <ContextMenu
        open
        onClose={onClose}
        label="Actions"
        header="MATH 204"
        groups={[
          {
            id: 'edit',
            label: 'Edit',
            items: [
              { id: 'cut', label: 'Cut', icon: 'scissors', shortcut: '⌘X', onSelect: onCut },
              { id: 'delete', label: 'Delete', icon: 'trash', danger: true, onSelect: onDelete },
            ],
          },
        ]}
      />,
    );

    const cut = screen.getByRole('menuitem', { name: 'Cut' });
    const del = screen.getByRole('menuitem', { name: 'Delete' });
    cut.focus();
    fireEvent.keyDown(cut, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(del);
    fireEvent.keyDown(del, { key: 'Home' });
    expect(document.activeElement).toBe(cut);

    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Dialog places initial focus on Cancel when destructive and confirms safely', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    render(
      <Dialog
        open
        destructive
        onClose={onClose}
        onConfirm={onConfirm}
        title="Empty Trash permanently?"
        body="This removes 3 items."
        confirmLabel="Empty Trash"
      />,
    );

    expect(screen.getByRole('alertdialog')).toBeTruthy();
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.click(screen.getByRole('button', { name: 'Empty Trash' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ToastPill announces politely, enforces >= 8s for action toasts, and pauses on hover/focus (R11)', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const onRestore = vi.fn();

    render(
      <>
        <LiveRegion />
        <ToastPill
          open
          message="MATH 204 was moved to Trash on another device"
          tone="warning"
          durationMs={2000}
          action={{ label: 'Restore', onAction: onRestore }}
          onDismiss={onDismiss}
        />
      </>,
    );

    // Announced via polite live region, never role="alert"
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent.replaceAll('\u200B', '')).toBe(
      'MATH 204 was moved to Trash on another device',
    );

    // Enforces >= 8000ms even though durationMs=2000 was passed
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Hover pauses countdown indefinitely
    const toast = screen.getByTestId('nen-toast-pill');
    fireEvent.mouseEnter(toast);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Mouse leave resumes remaining 3000ms
    fireEvent.mouseLeave(toast);
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Focus pauses again
    const restoreBtn = screen.getByRole('button', { name: 'Restore' });
    fireEvent.focus(restoreBtn);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.blur(restoreBtn);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('EmptyState and ProgressIndicator render accessible semantics', () => {
    render(
      <>
        <EmptyState
          icon="folder-open"
          title="This folder is empty"
          body="Start a fresh notebook."
        />
        <ProgressIndicator label="Exporting PDF" value={60} showLabel />
        <ProgressIndicator label="Syncing" />
      </>,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'This folder is empty' })).toBeTruthy();
    const bars = screen.getAllByRole('progressbar');
    expect(bars.length).toBe(2);
    expect(bars[0]?.getAttribute('aria-valuenow')).toBe('60');
    expect(bars[1]?.getAttribute('aria-valuenow')).toBeNull();
  });
});
