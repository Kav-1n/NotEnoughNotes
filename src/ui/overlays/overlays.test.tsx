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
  NotificationsPortal,
  NotificationsRegion,
  OverlayHost,
  Popover,
  ProgressIndicator,
  resetNotificationsRegion,
  resetOverlayStack,
  Sheet,
  ToastPill,
} from './index';

afterEach(() => {
  cleanup();
  resetOverlayStack();
  resetNotificationsRegion();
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

  it('computePopoverPosition pins bottom edge when flipping above, supplies --popover-space in both directions, and handles short windows', () => {
    const spaceOf = (style: Record<string, unknown>) => style['--popover-space'];

    // No anchor: sets no --popover-space and no inline maxBlockSize
    const noAnchorPos = computePopoverPosition(null, 'right', 1180, 820, 320);
    expect(noAnchorPos.maxBlockSize).toBeUndefined();
    expect(spaceOf(noAnchorPos as Record<string, unknown>)).toBeUndefined();

    // Opens below: pinned to anchor.bottom + 8, --popover-space capped at bottomSafe (24)
    const belowAnchor = { left: 400, top: 100, right: 444, bottom: 144, width: 44, height: 44 };
    const belowPos = computePopoverPosition(belowAnchor, 'right', 1180, 820, 320);
    expect(belowPos.insetBlockStart).toBe('152px');
    expect(belowPos.insetBlockEnd).toBeUndefined();
    expect(belowPos.maxBlockSize).toBeUndefined();
    expect(spaceOf(belowPos as Record<string, unknown>)).toBe(`${String(820 - 24 - 152)}px`);

    // Opens above (flipped): pinned to vh - anchor.top + 8, --popover-space capped at minTop (48)
    const aboveAnchor = { left: 400, top: 620, right: 444, bottom: 664, width: 44, height: 44 };
    const abovePos = computePopoverPosition(aboveAnchor, 'right', 1180, 820, 320);
    expect(abovePos.insetBlockStart).toBeUndefined();
    expect(abovePos.insetBlockEnd).toBe(`${String(820 - 620 + 8)}px`);
    expect(abovePos.maxBlockSize).toBeUndefined();
    expect(spaceOf(abovePos as Record<string, unknown>)).toBe(`${String(620 - 8 - 48)}px`);

    // Short window (vh = 300), anchor low (top 210): more room above -> flips above with 154px space
    const shortLowAnchor = { left: 400, top: 210, right: 444, bottom: 254, width: 44, height: 44 };
    const shortLowPos = computePopoverPosition(shortLowAnchor, 'right', 1180, 300, 320);
    expect(shortLowPos.insetBlockStart).toBeUndefined();
    expect(shortLowPos.insetBlockEnd).toBe(`${String(300 - 210 + 8)}px`);
    expect(shortLowPos.maxBlockSize).toBeUndefined();
    expect(spaceOf(shortLowPos as Record<string, unknown>)).toBe(`${String(210 - 8 - 48)}px`);

    // Short window (vh = 300), anchor high (top 60): more room below -> stays below with 164px space
    const shortHighAnchor = { left: 400, top: 60, right: 444, bottom: 104, width: 44, height: 44 };
    const shortHighPos = computePopoverPosition(shortHighAnchor, 'right', 1180, 300, 320);
    expect(shortHighPos.insetBlockStart).toBe('112px');
    expect(shortHighPos.insetBlockEnd).toBeUndefined();
    expect(shortHighPos.maxBlockSize).toBeUndefined();
    expect(spaceOf(shortHighPos as Record<string, unknown>)).toBe('164px');
  });

  it('Popover backdrop and Sheet scrim preventDefault on mousedown and return focus to trigger', () => {
    function Harness({ mode }: { readonly mode: 'popover' | 'sheet' }) {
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
            Trigger {mode}
          </button>
          {mode === 'popover' ? (
            <Popover
              open={open}
              onClose={() => {
                setOpen(false);
              }}
              title="Pop"
              compact={false}
            >
              <button type="button">Inside pop</button>
            </Popover>
          ) : (
            <Sheet
              open={open}
              onClose={() => {
                setOpen(false);
              }}
              title="Sht"
              compact
              detent="medium"
            >
              <button type="button">Inside sheet</button>
            </Sheet>
          )}
        </>
      );
    }

    // 1. Popover backdrop mousedown
    const popView = render(<Harness mode="popover" />);
    const popTrigger = screen.getByRole('button', { name: 'Trigger popover' });
    popTrigger.focus();
    fireEvent.click(popTrigger);
    const popDialog = screen.getByRole('dialog', { name: 'Pop' });
    const backdrop = popDialog.previousElementSibling;
    expect(backdrop).not.toBeNull();
    const popEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      backdrop?.dispatchEvent(popEv);
    });
    expect(popEv.defaultPrevented).toBe(true);
    expect(screen.queryByRole('dialog', { name: 'Pop' })).toBeNull();
    expect(document.activeElement).toBe(popTrigger);
    popView.unmount();

    // 2. Sheet scrim mousedown
    const sheetView = render(<Harness mode="sheet" />);
    const sheetTrigger = screen.getByRole('button', { name: 'Trigger sheet' });
    sheetTrigger.focus();
    fireEvent.click(sheetTrigger);
    const sheetDialog = screen.getByRole('dialog', { name: 'Sht' });
    const scrim = sheetDialog.parentElement;
    expect(scrim).not.toBeNull();
    const sheetEv = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      scrim?.dispatchEvent(sheetEv);
    });
    expect(sheetEv.defaultPrevented).toBe(true);
    expect(screen.queryByRole('dialog', { name: 'Sht' })).toBeNull();
    expect(document.activeElement).toBe(sheetTrigger);
    sheetView.unmount();
  });

  it('ContextMenu uses roving focus (single tab stop in menu), renders bottomSlot outside role="menu" inside a named group, and invokes selection (F4)', () => {
    const onCut = vi.fn();
    const onDelete = vi.fn();
    const onClose = vi.fn();
    const onFooter = vi.fn();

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
              { id: 'copy', label: 'Copy', icon: 'copy', disabled: true, onSelect: vi.fn() },
              { id: 'delete', label: 'Delete', icon: 'trash', danger: true, onSelect: onDelete },
            ],
          },
        ]}
        bottomSlot={
          <button type="button" onClick={onFooter}>
            Reset zoom
          </button>
        }
        bottomSlotLabel="Zoom"
      />,
    );

    const menu = screen.getByRole('menu', { name: 'Actions' });
    const cut = screen.getByRole('menuitem', { name: 'Cut' });
    const del = screen.getByRole('menuitem', { name: 'Delete' });
    const footerBtn = screen.getByRole('button', { name: 'Reset zoom' });

    // bottomSlot lives OUTSIDE role="menu", inside a named role="group"
    expect(menu.contains(footerBtn)).toBe(false);
    const footerGroup = screen.getByRole('group', { name: 'Zoom' });
    expect(footerGroup.contains(footerBtn)).toBe(true);

    // Exactly ONE tab stop inside role="menu" (starts on first item)
    const tabStops = Array.from(menu.querySelectorAll<HTMLElement>('[tabindex="0"]'));
    expect(tabStops).toEqual([cut]);
    expect(del.getAttribute('tabindex')).toBe('-1');

    // ArrowDown skips disabled item, moves focus & tabIndex=0 to Delete
    cut.focus();
    fireEvent.keyDown(cut, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(del);
    expect(Array.from(menu.querySelectorAll<HTMLElement>('[tabindex="0"]'))).toEqual([del]);
    expect(cut.getAttribute('tabindex')).toBe('-1');

    // Home returns to Cut, End jumps to Delete
    fireEvent.keyDown(del, { key: 'Home' });
    expect(document.activeElement).toBe(cut);
    fireEvent.keyDown(cut, { key: 'End' });
    expect(document.activeElement).toBe(del);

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

  it('Dialog supports optional role="dialog" and confirmDisabled (B8 fix)', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    render(
      <Dialog
        open
        role="dialog"
        confirmDisabled
        onClose={onClose}
        onConfirm={onConfirm}
        title="Rename recording"
        body={<input aria-label="Name" defaultValue="" />}
        confirmLabel="Save"
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Rename recording' })).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const saveBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
    expect(saveBtn.disabled).toBe(true);
    fireEvent.click(saveBtn);
    const input = screen.getByLabelText('Name');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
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

  it('F1: Sheet, Popover, Dialog, and ContextMenu preserve focus and latest onClose across parent re-renders', () => {
    const closeTags: string[] = [];

    function OverlayReRenderHarness({
      kind,
    }: {
      readonly kind: 'sheet' | 'popover' | 'dialog' | 'menu';
    }) {
      const [open, setOpen] = useState(true);
      const [tick, setTick] = useState(0);
      const currentTick = tick;
      const handleClose = (): void => {
        closeTags.push(`${kind}:${String(currentTick)}`);
        setOpen(false);
      };

      return (
        <>
          <OverlayHost />
          <button
            type="button"
            data-testid="bump"
            onClick={() => {
              setTick((n) => n + 1);
            }}
          >
            Bump
          </button>
          {kind === 'sheet' ? (
            <Sheet open={open} onClose={handleClose} title="Export sheet">
              <button type="button">Action 1</button>
              <button type="button">Action 2</button>
            </Sheet>
          ) : null}
          {kind === 'popover' ? (
            <Popover open={open} onClose={handleClose} title="Pen popover" compact={false}>
              <button type="button">First control</button>
              <button type="button">Second control</button>
            </Popover>
          ) : null}
          {kind === 'dialog' ? (
            <Dialog
              open={open}
              onClose={handleClose}
              onConfirm={() => undefined}
              title="Confirm action"
              body="Are you sure?"
              confirmLabel="Proceed"
            />
          ) : null}
          {kind === 'menu' ? (
            <ContextMenu
              open={open}
              onClose={handleClose}
              label="Item actions"
              groups={[
                {
                  id: 'g',
                  items: [
                    { id: 'one', label: 'First item', onSelect: () => undefined },
                    { id: 'two', label: 'Second item', onSelect: () => undefined },
                  ],
                },
              ]}
            />
          ) : null}
        </>
      );
    }

    const secondControlLabel: Record<'sheet' | 'popover' | 'dialog' | 'menu', string> = {
      sheet: 'Action 1', // 1st control is sheet Close button; 2nd is Action 1
      popover: 'Second control',
      dialog: 'Proceed',
      menu: 'Second item',
    };

    for (const kind of ['sheet', 'popover', 'dialog', 'menu'] as const) {
      cleanup();
      resetOverlayStack();
      render(<OverlayReRenderHarness kind={kind} />);

      const secondCtrl =
        kind === 'menu'
          ? screen.getByRole('menuitem', { name: secondControlLabel[kind] })
          : screen.getByRole('button', { name: secondControlLabel[kind] });
      secondCtrl.focus();
      expect(document.activeElement).toBe(secondCtrl);

      // Re-render parent 3 times with fresh inline onClose closures
      const bump = screen.getByTestId('bump');
      fireEvent.click(bump);
      fireEvent.click(bump);
      fireEvent.click(bump);

      // Focus must remain on the second control
      expect(document.activeElement).toBe(secondCtrl);

      // Escape invokes the LATEST onClose (tick === 3)
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      });
      expect(closeTags[closeTags.length - 1]).toBe(`${kind}:3`);
    }
  });

  it('F1: Dialog stacked over Sheet keeps stack order when only Sheet parent re-renders and restores each invoker', () => {
    const closedOrder: string[] = [];

    function StackedHarness() {
      const [sheetOpen, setSheetOpen] = useState(false);
      const [sheetTick, setSheetTick] = useState(0);
      const [dialogOpen, setDialogOpen] = useState(false);

      return (
        <>
          <OverlayHost />
          <button
            type="button"
            onClick={() => {
              setSheetOpen(true);
            }}
          >
            Open Sheet
          </button>
          <button
            type="button"
            data-testid="bump-sheet"
            onClick={() => {
              setSheetTick((n) => n + 1);
            }}
          >
            Bump Sheet
          </button>
          <Sheet
            open={sheetOpen}
            onClose={() => {
              closedOrder.push(`sheet:${String(sheetTick)}`);
              setSheetOpen(false);
            }}
            title="Parent Sheet"
          >
            <button
              type="button"
              onClick={() => {
                setDialogOpen(true);
              }}
            >
              Open Dialog
            </button>
          </Sheet>
          <Dialog
            open={dialogOpen}
            onClose={() => {
              closedOrder.push('dialog');
              setDialogOpen(false);
            }}
            onConfirm={() => undefined}
            title="Child Dialog"
            body="Delete?"
            confirmLabel="Delete"
          />
        </>
      );
    }

    render(<StackedHarness />);
    const openSheetBtn = screen.getByRole('button', { name: 'Open Sheet' });
    openSheetBtn.focus();
    fireEvent.click(openSheetBtn);

    const openDialogBtn = screen.getByRole('button', { name: 'Open Dialog' });
    openDialogBtn.focus();
    fireEvent.click(openDialogBtn);

    // Re-render only Sheet's parent state (fresh inline onClose on Sheet)
    fireEvent.click(screen.getByTestId('bump-sheet'));
    fireEvent.click(screen.getByTestId('bump-sheet'));

    // First Escape closes Dialog (NOT Sheet) and returns focus to Open Dialog button
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(closedOrder).toEqual(['dialog']);
    expect(document.activeElement).toBe(openDialogBtn);

    // Re-open Dialog, bump Sheet again, verify closeTopOverlay() also closes Dialog first then Sheet
    fireEvent.click(openDialogBtn);
    fireEvent.click(screen.getByTestId('bump-sheet'));

    act(() => {
      expect(closeTopOverlay()).toBe(true);
    });
    expect(closedOrder).toEqual(['dialog', 'dialog']);
    expect(document.activeElement).toBe(openDialogBtn);

    act(() => {
      expect(closeTopOverlay()).toBe(true);
    });
    expect(closedOrder).toEqual(['dialog', 'dialog', 'sheet:3']);
    expect(document.activeElement).toBe(openSheetBtn);
  });

  it('P3: ContextMenu starts roving tabIndex on first enabled item when first item is disabled, and keeps index 0 tab stop when all items are disabled', () => {
    const onClose = vi.fn();

    // Case 1: first item disabled -> initial tab stop lands on first enabled item ("Duplicate")
    const { rerender } = render(
      <OverlayHost>
        <ContextMenu
          open
          onClose={onClose}
          label="Notebook actions"
          groups={[
            {
              id: 'actions',
              items: [
                { id: 'rename', label: 'Rename', disabled: true, onSelect: () => undefined },
                { id: 'dup', label: 'Duplicate', onSelect: () => undefined },
                { id: 'del', label: 'Delete', danger: true, onSelect: () => undefined },
              ],
            },
          ]}
        />
      </OverlayHost>,
    );

    const rename = screen.getByRole('menuitem', { name: 'Rename' });
    const dup = screen.getByRole('menuitem', { name: 'Duplicate' });
    const del = screen.getByRole('menuitem', { name: 'Delete' });

    expect(rename.tabIndex).toBe(-1);
    expect(dup.tabIndex).toBe(0);
    expect(del.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(dup);

    // ArrowDown moves to Delete and wraps back to Duplicate (skipping disabled Rename)
    fireEvent.keyDown(dup, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(del);
    expect(del.tabIndex).toBe(0);
    expect(dup.tabIndex).toBe(-1);

    fireEvent.keyDown(del, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(dup);

    // Case 2: every item disabled -> keeps exactly one tab stop on the first item
    rerender(
      <OverlayHost>
        <ContextMenu
          open
          onClose={onClose}
          label="Notebook actions"
          groups={[
            {
              id: 'actions',
              items: [
                { id: 'rename', label: 'Rename', disabled: true, onSelect: () => undefined },
                { id: 'dup', label: 'Duplicate', disabled: true, onSelect: () => undefined },
              ],
            },
          ]}
        />
      </OverlayHost>,
    );

    const menu = screen.getByRole('menu', { name: 'Notebook actions' });
    const stops = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
      (el) => el.tabIndex === 0,
    );
    expect(stops).toEqual([screen.getByRole('menuitem', { name: 'Rename' })]);
    expect(screen.getByRole('menuitem', { name: 'Duplicate' }).tabIndex).toBe(-1);
  });
});

describe('Popover side (B3s-fix2 ruling 2)', () => {
  // The safe area for a named side: below the top tool pill (the 20 pt edge band plus the 52 pt toolbar) and above
  // the 24 pt bottom safe band; the popover keeps an 8 pt gap from its anchor.
  const SAFE_TOP = 72;
  const BOTTOM = 24;
  const GAP = 8;
  const cap = (room: number): string =>
    `min(${String(room)}px, 60vh, calc(var(--vv-height, 100dvh) - 96px))`;
  const anchorAt = (top: number, bottom: number) => ({
    left: 500,
    top,
    right: 544,
    bottom,
    width: 44,
    height: bottom - top,
  });

  it("keeps 'auto' as it was: under the anchor, toward the non-writing side, with only the --popover-space cap", () => {
    const anchor = anchorAt(400, 444);
    const before = {
      insetBlockStart: '452px',
      insetInlineStart: '224px',
      '--popover-space': '344px',
    };
    expect(computePopoverPosition(anchor, 'right', 1180, 820, 320)).toEqual(before);
    expect(computePopoverPosition(anchor, 'right', 1180, 820, 320, 'auto', 500)).toEqual(before);
    expect(computePopoverPosition(null, 'right', 1180, 820, 320, 'auto', 500)).toEqual(
      computePopoverPosition(null, 'right', 1180, 820, 320),
    );
  });

  it("opens 'above' with its bottom edge over the anchor and 'below' with its top edge under it, capped to the room", () => {
    const anchor = anchorAt(400, 444);
    expect(computePopoverPosition(anchor, 'right', 1180, 820, 320, 'above', 200)).toEqual({
      insetBlockEnd: `${String(820 - (400 - GAP))}px`,
      insetInlineStart: '224px',
      maxHeight: cap(400 - GAP - SAFE_TOP),
    });
    expect(computePopoverPosition(anchor, 'right', 1180, 820, 320, 'below', 200)).toEqual({
      insetBlockStart: `${String(444 + GAP)}px`,
      insetInlineStart: '224px',
      maxHeight: cap(820 - BOTTOM - (444 + GAP)),
    });
  });

  it('follows decision 5 when the named side is short: the named side while it shows half, else the roomier side', () => {
    // Near the top, 'above' has 40 pt of room: a 200 pt popover opens below.
    expect(
      computePopoverPosition(anchorAt(120, 164), 'right', 1180, 820, 320, 'above', 200),
    ).toHaveProperty('insetBlockStart', `${String(164 + GAP)}px`);
    // 300 pt above and 364 pt below: a 400 pt popover fits neither side and keeps 'above', which shows over half of it.
    const mid = anchorAt(380, 424);
    expect(computePopoverPosition(mid, 'right', 1180, 820, 320, 'above', 400)).toEqual({
      insetBlockEnd: `${String(820 - (380 - GAP))}px`,
      insetInlineStart: '224px',
      maxHeight: cap(380 - GAP - SAFE_TOP),
    });
    // A 340 pt popover would fit whole below (over whatever the named side keeps clear), yet 'above' shows over half
    // of it, so it stays above, capped.
    expect(computePopoverPosition(mid, 'right', 1180, 820, 320, 'above', 340)).toEqual({
      insetBlockEnd: `${String(820 - (380 - GAP))}px`,
      insetInlineStart: '224px',
      maxHeight: cap(380 - GAP - SAFE_TOP),
    });
    // A 700 pt popover would show under half above, so it takes the roomier side.
    expect(computePopoverPosition(mid, 'right', 1180, 820, 320, 'above', 700)).toHaveProperty(
      'insetBlockStart',
      `${String(424 + GAP)}px`,
    );
  });

  it('never puts a named side above the top chrome', () => {
    const high = anchorAt(20, 50);
    expect(computePopoverPosition(high, 'right', 1180, 820, 320, 'below', 100)).toHaveProperty(
      'insetBlockStart',
      `${String(SAFE_TOP)}px`,
    );
    expect(computePopoverPosition(high, 'right', 1180, 820, 320, 'above', 100)).toHaveProperty(
      'insetBlockStart',
      `${String(SAFE_TOP)}px`,
    );
  });

  it('renders a named side on the popover style', () => {
    const onClose = vi.fn();
    const anchor = anchorAt(400, 444);
    const view = render(
      <Popover
        open
        onClose={onClose}
        title="Move to page"
        anchorRect={anchor}
        side="above"
        compact={false}
      >
        <button type="button">Move</button>
      </Popover>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Move to page' });
    expect(dialog.style.insetBlockEnd).toBe(`${String(window.innerHeight - (400 - GAP))}px`);
    expect(dialog.style.insetBlockStart).toBe('');
    view.rerender(
      <Popover
        open
        onClose={onClose}
        title="Move to page"
        anchorRect={anchor}
        side="below"
        compact={false}
      >
        <button type="button">Move</button>
      </Popover>,
    );
    expect(screen.getByRole('dialog', { name: 'Move to page' }).style.insetBlockStart).toBe(
      `${String(444 + GAP)}px`,
    );
  });

  it('clamps the right edge with the 20 pt edge band at both 320 pt and 340 pt widths (RC3-3)', () => {
    const rightAnchor = {
      left: 480,
      top: 12,
      right: 524,
      bottom: 56,
      width: 44,
      height: 44,
    };
    // At 507 pt viewport: 320 pt popover clamps to 507 - 20 - 320 = 167; 340 pt clamps to 507 - 20 - 340 = 147.
    expect(computePopoverPosition(rightAnchor, 'right', 507, 820, 320)).toMatchObject({
      insetInlineStart: '167px',
    });
    expect(computePopoverPosition(rightAnchor, 'right', 507, 820, 340)).toMatchObject({
      insetInlineStart: '147px',
    });

    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 507 });
    try {
      const view = render(
        <Popover
          open
          onClose={vi.fn()}
          title="Default 320"
          anchorRect={rightAnchor}
          compact={false}
        >
          <button type="button">Item</button>
        </Popover>,
      );
      expect(screen.getByRole('dialog', { name: 'Default 320' }).style.insetInlineStart).toBe(
        '167px',
      );

      view.rerender(
        <Popover
          open
          onClose={vi.fn()}
          title="Elements 340"
          anchorRect={rightAnchor}
          compact={false}
          width={340}
        >
          <button type="button">Item</button>
        </Popover>,
      );
      expect(screen.getByRole('dialog', { name: 'Elements 340' }).style.insetInlineStart).toBe(
        '147px',
      );
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
    }
  });

  it('ContextMenu supports additive ariaLabel, detail, swatch, and inline fillWidth without affecting plain rows', () => {
    const onSelect = vi.fn();
    render(
      <ContextMenu
        open
        inline
        fillWidth
        onClose={vi.fn()}
        label="More options"
        groups={[
          {
            id: 'tools',
            items: [
              {
                id: 'p1',
                label: 'Preset 1',
                ariaLabel: 'Preset 1: Ballpoint, Obsidian, 1.5 points',
                detail: 'Ballpoint · 1.5',
                swatch: '#191820',
                icon: 'pencil',
                onSelect,
              },
              {
                id: 'plain',
                label: 'Shapes',
                icon: 'shapes',
                shortcut: 'S',
                onSelect,
              },
            ],
          },
        ]}
      />,
    );

    const presetItem = screen.getByRole('menuitem', {
      name: 'Preset 1: Ballpoint, Obsidian, 1.5 points',
    });
    expect(presetItem.textContent).toContain('Preset 1');
    expect(presetItem.querySelector('[data-detail="Ballpoint · 1.5"]')).toBeTruthy();
    expect(presetItem.querySelector('[style*="background-color"]')).toBeTruthy();

    const plainItem = screen.getByRole('menuitem', { name: 'Shapes' });
    expect(plainItem.getAttribute('aria-label')).toBeNull();
    expect(plainItem.querySelector('[style*="background-color"]')).toBeNull();
    // Nit 9: shortcut-only row renders bare shortcut span directly under the button (no .menuItemTrail wrapper)
    expect(plainItem.children).toHaveLength(2);
    expect(plainItem.lastElementChild?.textContent).toBe('S');
    // Ruling 4: plain rows without detail do not receive truncation class even in inline fillWidth menus
    const plainLabel = plainItem.querySelector('span > span');
    expect(plainLabel?.className ?? '').not.toContain('menuItemLabelTruncate');
  });

  it('Sheet applies sheetBodyDense only when dense is set (U2 polish finding 1)', () => {
    const { rerender } = render(
      <Sheet open onClose={() => undefined} title="Pen options" compact>
        <p data-testid="sheet-child">Content</p>
      </Sheet>,
    );
    const defaultBody = screen.getByTestId('sheet-child').parentElement;
    expect(defaultBody?.className ?? '').toContain('sheetBody');
    expect(defaultBody?.className ?? '').not.toContain('sheetBodyDense');

    rerender(
      <Sheet open onClose={() => undefined} title="More options" compact dense>
        <p data-testid="sheet-child">Content</p>
      </Sheet>,
    );
    const denseBody = screen.getByTestId('sheet-child').parentElement;
    expect(denseBody?.className ?? '').toContain('sheetBody');
    expect(denseBody?.className ?? '').toContain('sheetBodyDense');
  });
});

describe('NotificationsRegion & NotificationsPortal (T10a)', () => {
  it('omits the Notifications landmark when nothing is active and mounts one shared region for host and portals', () => {
    function Harness({
      hostActive,
      portalA,
      portalB,
    }: {
      readonly hostActive: boolean;
      readonly portalA: boolean;
      readonly portalB: boolean;
    }) {
      return (
        <>
          <NotificationsRegion active={hostActive}>
            {hostActive ? <div data-testid="host-item">Host banner</div> : null}
          </NotificationsRegion>
          {portalA ? (
            <NotificationsPortal>
              <div data-testid="portal-a">
                <button type="button">Cancel A</button>
              </div>
            </NotificationsPortal>
          ) : null}
          {portalB ? (
            <NotificationsPortal>
              <div data-testid="portal-b">Portal B</div>
            </NotificationsPortal>
          ) : null}
        </>
      );
    }

    const { rerender } = render(<Harness hostActive={false} portalA={false} portalB={false} />);
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    // Portal A mounts first while host is idle: single Notifications landmark appears
    rerender(<Harness hostActive={false} portalA portalB={false} />);
    expect(screen.getAllByRole('region', { name: 'Notifications' })).toHaveLength(1);
    const region = screen.getByRole('region', { name: 'Notifications' });
    const cancelBtn = screen.getByRole('button', { name: 'Cancel A' });
    expect(region.contains(cancelBtn)).toBe(true);

    // Focus Cancel A, then add host item and Portal B: focus stays on Cancel A (no remount),
    // still exactly one Notifications region, and host item precedes portaled items in DOM order.
    cancelBtn.focus();
    expect(document.activeElement).toBe(cancelBtn);

    rerender(<Harness hostActive portalA portalB />);
    expect(screen.getAllByRole('region', { name: 'Notifications' })).toHaveLength(1);
    expect(document.activeElement).toBe(cancelBtn);
    const hostItem = screen.getByTestId('host-item');
    const portalAEl = screen.getByTestId('portal-a');
    const portalBEl = screen.getByTestId('portal-b');
    expect(
      hostItem.compareDocumentPosition(portalAEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      hostItem.compareDocumentPosition(portalBEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Removing host item and Portal B keeps focus on Cancel A without remounting Portal A
    rerender(<Harness hostActive={false} portalA portalB={false} />);
    expect(screen.getAllByRole('region', { name: 'Notifications' })).toHaveLength(1);
    expect(document.activeElement).toBe(cancelBtn);

    // Removing the last notification unmounts the landmark completely
    rerender(<Harness hostActive={false} portalA={false} portalB={false} />);
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
  });

  it('NotificationsPortal falls back to its own Notifications section only when no region host is mounted', () => {
    render(
      <NotificationsPortal>
        <div data-testid="isolated-pill">Isolated pill</div>
      </NotificationsPortal>,
    );
    const region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.contains(screen.getByTestId('isolated-pill'))).toBe(true);
  });

  it('R4: ContextMenu renders a trailing check icon when menuitemcheckbox is checked and omits it when unchecked', () => {
    render(
      <ContextMenu
        open
        onClose={vi.fn()}
        label="Tool menu"
        groups={[
          {
            id: 'lock',
            items: [
              { id: 'checked-row', label: 'Keep tool selected', checked: true, onSelect: vi.fn() },
              { id: 'unchecked-row', label: 'Unchecked option', checked: false, onSelect: vi.fn() },
            ],
          },
        ]}
      />,
    );
    const checkedRow = screen.getByRole('menuitemcheckbox', { name: 'Keep tool selected' });
    const uncheckedRow = screen.getByRole('menuitemcheckbox', { name: 'Unchecked option' });
    expect(checkedRow.getAttribute('aria-checked')).toBe('true');
    expect(uncheckedRow.getAttribute('aria-checked')).toBe('false');
    expect(checkedRow.querySelector('svg')).not.toBeNull();
    expect(uncheckedRow.querySelector('svg')).toBeNull();
  });
});
