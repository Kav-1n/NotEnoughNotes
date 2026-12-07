import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPenActive } from '@/ui/a11y';
import { resetOverlayStack } from '@/ui/overlays';
import { SyncStatusIndicator } from '@/ui/status';
import { EditorChrome, FocusPuck, type DocumentSyncPresentation, type ToolbarItem } from './index';

afterEach(() => {
  cleanup();
  setPenActive(false);
  resetOverlayStack();
  vi.useRealTimers();
});

const SAMPLE_ITEMS: readonly ToolbarItem[] = [
  { id: 'back', slot: 'back', label: 'Back to Library', icon: 'chevron-left' },
  {
    id: 'pen',
    slot: 'pen',
    label: 'Pen',
    icon: 'fountain-pen',
    pressed: true,
    inkColor: 'var(--ink-lavender)',
  },
  { id: 'highlighter', slot: 'highlighter', label: 'Highlighter', icon: 'highlighter' },
  { id: 'eraser', slot: 'eraser', label: 'Eraser', icon: 'eraser' },
  { id: 'lasso', slot: 'lasso', label: 'Lasso', icon: 'lasso' },
  { id: 'shapes', slot: 'shapes', label: 'Shapes', icon: 'shapes' },
  { id: 'text', slot: 'text', label: 'Text box', icon: 'type' },
  { id: 'image', slot: 'image', label: 'Insert image', icon: 'image-plus' },
  {
    id: 'prev',
    slot: 'previousTool',
    label: 'Switch back to previous tool',
    icon: 'arrow-left-right',
  },
  { id: 'p1', slot: 'preset1', label: 'Preset 1', icon: 'pen' },
  { id: 'p2', slot: 'preset2', label: 'Preset 2', icon: 'pen' },
  { id: 'p3', slot: 'preset3', label: 'Preset 3', icon: 'pen' },
  { id: 'p4', slot: 'preset4', label: 'Preset 4', icon: 'pen' },
  { id: 'undo', slot: 'undo', label: 'Undo', icon: 'undo-2', ariaKeyShortcuts: 'Meta+Z' },
  { id: 'redo', slot: 'redo', label: 'Redo', icon: 'redo-2', ariaKeyShortcuts: 'Shift+Meta+Z' },
  { id: 'record', slot: 'record', label: 'Record audio', icon: 'mic' },
  { id: 'addPage', slot: 'addPage', label: 'Add page', icon: 'file-plus' },
  { id: 'pageNav', slot: 'pageNavigator', label: 'Page navigator', icon: 'panel-right' },
  { id: 'share', slot: 'share', label: 'Share & export', icon: 'share' },
  { id: 'focus', slot: 'focus', label: 'Focus mode', icon: 'focus-mode' },
  { id: 'more', slot: 'more', label: 'More options', icon: 'ellipsis' },
];

describe('src/ui/toolbar — EditorChrome, roving tabindex, sync slots, MoreMenu, FocusPuck & palm guard', () => {
  it('supports roving tabindex in ToolbarCapsule and invokes syncSlot with the width-chosen presentation (Amendment 4)', () => {
    const onActivate = vi.fn();
    const seenPresentations: DocumentSyncPresentation[] = [];
    const syncSlot = (p: DocumentSyncPresentation) => {
      seenPresentations.push(p);
      return <SyncStatusIndicator state="synced" presentation={p} onActivate={() => undefined} />;
    };

    const { rerender } = render(
      <EditorChrome
        width={1180}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="MATH 204"
        syncState="synced"
        syncSlot={syncSlot}
      />,
    );

    expect(seenPresentations[seenPresentations.length - 1]).toBe('chipShort');
    const penBtn = screen.getByRole('button', { name: 'Pen' });
    const hlBtn = screen.getByRole('button', { name: 'Highlighter' });
    expect(penBtn.getAttribute('tabindex')).toBe('0');
    expect(hlBtn.getAttribute('tabindex')).toBe('-1');

    penBtn.focus();
    fireEvent.keyDown(penBtn, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(hlBtn);

    // 1366 -> chipFull
    rerender(
      <EditorChrome
        width={1366}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="MATH 204"
        syncState="synced"
        syncSlot={syncSlot}
      />,
    );
    expect(seenPresentations[seenPresentations.length - 1]).toBe('chipFull');

    // 590 (medium unified) -> icon
    rerender(
      <EditorChrome
        width={590}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="MATH 204"
        syncState="synced"
        syncSlot={syncSlot}
      />,
    );
    expect(seenPresentations[seenPresentations.length - 1]).toBe('icon');

    // Compact (375) -> syncSlot NOT called at all (Amendment 4)
    const countBeforeCompact = seenPresentations.length;
    rerender(
      <EditorChrome
        width={375}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="MATH 204"
        syncState="reconnect"
        syncSlot={syncSlot}
      />,
    );
    expect(seenPresentations.length).toBe(countBeforeCompact);
    // Compact More button gets reconnect badge + accessible name (Amendment 3)
    expect(
      screen.getByRole('button', { name: 'More options, Reconnect Google Drive' }),
    ).toBeTruthy();
  });

  it('opens compact More Sheet with title header, statusRow first, Zoom and Find', () => {
    const onActivate = vi.fn();
    const onZoom = vi.fn();
    const onFind = vi.fn();

    render(
      <EditorChrome
        width={375}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="Organic Chemistry"
        syncState="error"
        statusRow={
          <SyncStatusIndicator state="error" presentation="moreRow" onActivate={() => undefined} />
        }
        zoomPercent={100}
        onZoomChange={onZoom}
        onFind={onFind}
      />,
    );

    const moreBtn = screen.getByRole('button', { name: 'More options, Sync needs attention' });
    fireEvent.click(moreBtn);

    const sheet = screen.getByRole('dialog', { name: 'Organic Chemistry' });
    expect(sheet.getAttribute('data-sheet-detent')).toBe('medium');
    expect(screen.getByText('Sync needs attention')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(onZoom).toHaveBeenCalledWith(125);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Find in notebook' }));
    expect(onFind).toHaveBeenCalledTimes(1);
  });

  it('FocusPuck restores on tap, opens menu on longPressMs or Shift+F10, and respects palm guard', () => {
    vi.useFakeTimers();
    const onRestore = vi.fn();
    const onOpenMenu = vi.fn();

    render(
      <FocusPuck longPressMs={450} onRestore={onRestore} onOpenMenu={onOpenMenu} hand="left" />,
    );

    const puck = screen.getByRole('button', { name: 'Show toolbar' });
    expect(puck.getAttribute('data-hand')).toBe('left');

    // Tap restores
    fireEvent.click(puck);
    expect(onRestore).toHaveBeenCalledTimes(1);

    // Shift+F10 opens menu
    fireEvent.keyDown(puck, { key: 'F10', shiftKey: true });
    expect(onOpenMenu).toHaveBeenCalledTimes(1);

    // Long-press opens menu without restoring
    fireEvent.pointerDown(puck, { pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(onOpenMenu).toHaveBeenCalledTimes(2);
    fireEvent.click(puck);
    expect(onRestore).toHaveBeenCalledTimes(1);

    // Palm guard blocks touch activation when data-pen-active="true"
    setPenActive(true);
    fireEvent.click(puck);
    expect(onRestore).toHaveBeenCalledTimes(1);
  });
});
