import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPenActive } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { SyncStatusIndicator } from '@/ui/status';
import {
  EditorChrome,
  FocusPuck,
  ToolbarCapsule,
  type AnchorRect,
  type DocumentSyncPresentation,
  type DockPosition,
  type MoreRowItem,
  type PuckCorner,
  type ResolvedRowEntry,
  type SyncSlotRenderer,
  type ToolbarItem,
} from './index';

afterEach(() => {
  cleanup();
  setPenActive(false);
  resetOverlayStack();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'matchMedia');
});

function mockReducedMotion(reduced: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList,
  });
}

function mockElementRect(el: HTMLElement, rect: AnchorRect): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    ...rect,
    x: rect.left,
    y: rect.top,
    toJSON: () => rect,
  });
}

const SAMPLE_ITEMS: readonly ToolbarItem[] = [
  { id: 'back', slot: 'back', label: 'Back to Library', icon: 'chevron-left' },
  {
    id: 'pen',
    slot: 'pen',
    label: 'Pen',
    icon: 'fountain-pen',
    pressed: true,
    expanded: true,
    hasPopover: true,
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
    menu: true,
  },
  { id: 'p1', slot: 'preset1', label: 'Preset 1', icon: 'pen', menu: true },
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

    // Amendment 5: expanded + hasPopover forwarded to ToolButton
    expect(penBtn.getAttribute('aria-expanded')).toBe('true');
    expect(penBtn.getAttribute('aria-haspopup')).toBe('dialog');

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

  it('Amendment 5: passes AnchorRect on activation across pills & MoreMenu, and invokes onItemMenu on hold/right-click/Shift+F10/ContextMenu', () => {
    vi.useFakeTimers();
    const onActivate = vi.fn<(id: string, rect: AnchorRect) => void>();
    const onItemMenu = vi.fn<(id: string, rect: AnchorRect) => void>();

    render(
      <EditorChrome
        width={1180}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        onItemMenu={onItemMenu}
        longPressMs={400}
        title="MATH 204"
      />,
    );

    // 1. DocumentPill back button passes its rect
    const backBtn = screen.getByRole('button', { name: 'Back to Library' });
    const backRect: AnchorRect = {
      left: 88,
      top: 24,
      right: 132,
      bottom: 68,
      width: 44,
      height: 44,
    };
    mockElementRect(backBtn, backRect);
    fireEvent.click(backBtn);
    expect(onActivate).toHaveBeenLastCalledWith('back', backRect);

    // 2. UtilityPill share button passes its rect
    const shareBtn = screen.getByRole('button', { name: 'Share & export' });
    const shareRect: AnchorRect = {
      left: 1020,
      top: 24,
      right: 1064,
      bottom: 68,
      width: 44,
      height: 44,
    };
    mockElementRect(shareBtn, shareRect);
    fireEvent.click(shareBtn);
    expect(onActivate).toHaveBeenLastCalledWith('share', shareRect);

    // 3. ToolbarCapsule item with menu=true: touch hold -> onItemMenu + suppresses following click
    const prevBtn = screen.getByRole('button', { name: 'Switch back to previous tool' });
    const prevRect: AnchorRect = {
      left: 520,
      top: 24,
      right: 564,
      bottom: 68,
      width: 44,
      height: 44,
    };
    mockElementRect(prevBtn, prevRect);

    fireEvent.pointerDown(prevBtn, { pointerType: 'touch', clientX: 540, clientY: 40 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onItemMenu).toHaveBeenCalledTimes(1);
    expect(onItemMenu).toHaveBeenLastCalledWith('prev', prevRect);

    const activateCountBefore = onActivate.mock.calls.length;
    fireEvent.click(prevBtn);
    expect(onActivate).toHaveBeenCalledTimes(activateCountBefore);

    // Pen hold also triggers onItemMenu
    fireEvent.pointerDown(prevBtn, { pointerType: 'pen', clientX: 540, clientY: 40 });
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onItemMenu).toHaveBeenCalledTimes(2);
    fireEvent.click(prevBtn);
    expect(onActivate).toHaveBeenCalledTimes(activateCountBefore);

    // Right-click triggers onItemMenu & suppresses click
    fireEvent.contextMenu(prevBtn);
    expect(onItemMenu).toHaveBeenCalledTimes(3);
    fireEvent.click(prevBtn);
    expect(onActivate).toHaveBeenCalledTimes(activateCountBefore);

    // Shift+F10 and ContextMenu keys trigger onItemMenu
    fireEvent.keyDown(prevBtn, { key: 'F10', shiftKey: true });
    expect(onItemMenu).toHaveBeenCalledTimes(4);
    fireEvent.keyDown(prevBtn, { key: 'ContextMenu' });
    expect(onItemMenu).toHaveBeenCalledTimes(5);

    // Normal click still invokes onActivate with prevRect
    fireEvent.click(prevBtn);
    expect(onActivate).toHaveBeenLastCalledWith('prev', prevRect);

    // 4. MoreMenu row passes the More button's rect (not the closing row's rect)
    const moreBtn = screen.getByRole('button', { name: 'More options' });
    const moreRect: AnchorRect = {
      left: 1110,
      top: 24,
      right: 1154,
      bottom: 68,
      width: 44,
      height: 44,
    };
    mockElementRect(moreBtn, moreRect);
    fireEvent.click(moreBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Preset 4' }));
    expect(onActivate).toHaveBeenLastCalledWith('p4', moreRect);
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

  it('Amendment 8: renders extra More rows at compact, medium, and 1366+ with exact group placement and Help group', () => {
    const onActivate = vi.fn<(id: string, rect: AnchorRect) => void>();
    const extraItems: readonly MoreRowItem[] = [
      { id: 'palette.radial', label: 'Open radial palette', icon: 'palette', group: 'tools' },
      { id: 'page.template', label: 'Change paper', icon: 'layers', group: 'page' },
      { id: 'share.backup', label: 'Export backup', icon: 'download', group: 'share' },
      {
        id: 'help.shortcuts',
        label: 'Gestures & shortcuts',
        icon: 'keyboard',
        group: 'help',
        ariaKeyShortcuts: 'Meta+/',
      },
    ];

    // 1. Compact Sheet
    const { rerender } = render(
      <OverlayHost>
        <EditorChrome
          width={375}
          items={SAMPLE_ITEMS}
          onActivate={onActivate}
          title="Compact Note"
          moreExtraItems={extraItems}
        />
      </OverlayHost>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByRole('dialog', { name: 'Compact Note' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Open radial palette' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Gestures & shortcuts' })).toBeTruthy();
    expect(screen.getByText('Help')).toBeTruthy();

    // Check group placement: extra tools row comes AFTER overflowed tools items
    const allItemsCompact = screen.getAllByRole('menuitem');
    const labelsCompact = allItemsCompact.map((el) => el.textContent);
    expect(labelsCompact.indexOf('Open radial palette')).toBeGreaterThan(
      labelsCompact.indexOf('Insert image'),
    );
    // Help group is last
    expect(labelsCompact[labelsCompact.length - 1]).toContain('Gestures & shortcuts');

    // Close compact sheet
    fireEvent.keyDown(document, { key: 'Escape' });

    // 2. Medium+ ContextMenu (744 pt)
    rerender(
      <OverlayHost>
        <EditorChrome
          width={744}
          items={SAMPLE_ITEMS}
          onActivate={onActivate}
          title="Medium Note"
          moreExtraItems={extraItems}
        />
      </OverlayHost>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.getByRole('menu', { name: 'More options' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Open radial palette' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Change paper' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Export backup' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Gestures & shortcuts' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });

    // 3. 1366+ wide row (overflow items empty, yet More still shows extraItems + Help group)
    rerender(
      <OverlayHost>
        <EditorChrome
          width={1366}
          items={SAMPLE_ITEMS}
          onActivate={onActivate}
          title="Wide Note"
          moreExtraItems={extraItems}
        />
      </OverlayHost>,
    );
    const wideMoreBtn = screen.getByRole('button', { name: 'More options' });
    const wideMoreRect: AnchorRect = {
      left: 1300,
      top: 24,
      right: 1344,
      bottom: 68,
      width: 44,
      height: 44,
    };
    mockElementRect(wideMoreBtn, wideMoreRect);
    fireEvent.click(wideMoreBtn);

    const shortcutsRow = screen.getByRole('menuitem', { name: 'Gestures & shortcuts' });
    expect(shortcutsRow).toBeTruthy();
    fireEvent.click(shortcutsRow);
    expect(onActivate).toHaveBeenLastCalledWith('help.shortcuts', wideMoreRect);
  });

  it('Amendment 6: FocusPuck supports tap, long-press, drag to all 4 corners, <10pt tap, pointercancel, reduced motion, palm guard, and accessory placement', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

    const onRestore = vi.fn();
    const onOpenMenu = vi.fn();
    const onDragEnd = vi.fn<(corner: PuckCorner) => void>();

    const { rerender } = render(
      <FocusPuck
        longPressMs={450}
        onRestore={onRestore}
        onOpenMenu={onOpenMenu}
        corner="bottomLeft"
        onDragEnd={onDragEnd}
        accessory={<span>00:12</span>}
      />,
    );

    const puck = screen.getByRole('button', { name: 'Show toolbar' });
    const accessory = screen.getByTestId('nen-focus-puck-accessory');
    // Accessory lives beside the button (not inside it) toward screen centre (right for bottomLeft)
    expect(puck.contains(accessory)).toBe(false);
    expect(accessory.getAttribute('data-accessory-side')).toBe('right');

    // Move under 10 pt still counts as a tap
    fireEvent.pointerDown(puck, { pointerId: 1, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, { pointerId: 1, pointerType: 'touch', clientX: 45, clientY: 755 });
    fireEvent.pointerUp(puck, { pointerId: 1, pointerType: 'touch', clientX: 45, clientY: 755 });
    fireEvent.click(puck);
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onDragEnd).not.toHaveBeenCalled();

    // Drag > 10 pt cancels long-press, follows pointer, snaps to each corner, suppresses click
    const targets: readonly (readonly [PuckCorner, number, number])[] = [
      ['topLeft', 100, 100],
      ['topRight', 900, 100],
      ['bottomRight', 900, 700],
      ['bottomLeft', 100, 700],
    ];
    let currentCorner: PuckCorner = 'bottomLeft';
    for (const [expectedCorner, tx, ty] of targets) {
      rerender(
        <FocusPuck
          longPressMs={450}
          onRestore={onRestore}
          onOpenMenu={onOpenMenu}
          corner={currentCorner}
          onDragEnd={onDragEnd}
          accessory={<span>00:12</span>}
        />,
      );
      const btn = screen.getByRole('button', { name: 'Show toolbar' });
      const startX = currentCorner.includes('Left') ? 40 : 960;
      const startY = currentCorner.includes('top') ? 60 : 750;
      fireEvent.pointerDown(btn, {
        pointerId: 2,
        pointerType: 'touch',
        clientX: startX,
        clientY: startY,
      });
      // Move > 10 pt to enter drag
      fireEvent.pointerMove(btn, {
        pointerId: 2,
        pointerType: 'touch',
        clientX: tx,
        clientY: ty,
      });
      // Advance past longPressMs: long-press must NOT fire once drag has started
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(onOpenMenu).not.toHaveBeenCalled();
      expect(screen.getByTestId('nen-focus-puck-wrap').getAttribute('data-dragging')).toBe('true');

      fireEvent.pointerUp(btn, { pointerId: 2, pointerType: 'touch', clientX: tx, clientY: ty });
      // Pointer click (detail === 1) right after drag is suppressed
      fireEvent.click(btn, { detail: 1 });
      expect(onRestore).toHaveBeenCalledTimes(1);

      if (expectedCorner !== currentCorner) {
        expect(onDragEnd).toHaveBeenLastCalledWith(expectedCorner);
      }
      currentCorner = expectedCorner;

      // Verify accessory faces screen centre for every corner
      rerender(
        <FocusPuck
          longPressMs={450}
          onRestore={onRestore}
          onOpenMenu={onOpenMenu}
          corner={currentCorner}
          onDragEnd={onDragEnd}
          accessory={<span>00:12</span>}
        />,
      );
      const expectedSide =
        currentCorner === 'topLeft' || currentCorner === 'bottomLeft' ? 'right' : 'left';
      expect(
        screen.getByTestId('nen-focus-puck-accessory').getAttribute('data-accessory-side'),
      ).toBe(expectedSide);
    }

    // pointercancel returns puck without calling onDragEnd
    const callsBeforeCancel = onDragEnd.mock.calls.length;
    fireEvent.pointerDown(puck, { pointerId: 3, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, { pointerId: 3, pointerType: 'touch', clientX: 900, clientY: 100 });
    fireEvent.pointerCancel(puck, { pointerId: 3, pointerType: 'touch' });
    expect(screen.getByTestId('nen-focus-puck-wrap').getAttribute('data-dragging')).toBeNull();
    expect(onDragEnd).toHaveBeenCalledTimes(callsBeforeCancel);

    // Reduced motion: snap does not set transition class (data-snapping absent)
    mockReducedMotion(true);
    fireEvent.pointerDown(puck, { pointerId: 4, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, { pointerId: 4, pointerType: 'touch', clientX: 900, clientY: 100 });
    fireEvent.pointerUp(puck, { pointerId: 4, pointerType: 'touch', clientX: 900, clientY: 100 });
    expect(screen.getByTestId('nen-focus-puck-wrap').getAttribute('data-snapping')).toBeNull();

    // Shift+F10 opens menu; palm guard blocks touch drag & click
    fireEvent.keyDown(puck, { key: 'F10', shiftKey: true });
    expect(onOpenMenu).toHaveBeenCalledTimes(1);

    setPenActive(true);
    const callsBeforePalm = onDragEnd.mock.calls.length;
    fireEvent.pointerDown(puck, { pointerId: 5, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, { pointerId: 5, pointerType: 'touch', clientX: 900, clientY: 100 });
    fireEvent.pointerUp(puck, { pointerId: 5, pointerType: 'touch', clientX: 900, clientY: 100 });
    expect(onDragEnd).toHaveBeenCalledTimes(callsBeforePalm);
  });

  it('F7: FocusPuck drag does not swallow subsequent keyboard Enter or assistive detail===0 activation or post-cancel click', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

    const onRestore = vi.fn();
    const onDragEnd = vi.fn<(corner: PuckCorner) => void>();

    render(
      <FocusPuck
        longPressMs={450}
        onRestore={onRestore}
        corner="bottomLeft"
        onDragEnd={onDragEnd}
      />,
    );

    const puck = screen.getByRole('button', { name: 'Show toolbar' });

    // 1. Drag completes without browser firing a trailing click; keyboard Enter must restore immediately.
    fireEvent.pointerDown(puck, { pointerId: 10, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, {
      pointerId: 10,
      pointerType: 'touch',
      clientX: 900,
      clientY: 100,
    });
    fireEvent.pointerUp(puck, { pointerId: 10, pointerType: 'touch', clientX: 900, clientY: 100 });
    expect(onDragEnd).toHaveBeenCalledWith('topRight');

    fireEvent.keyDown(puck, { key: 'Enter' });
    fireEvent.click(puck, { detail: 0 });
    expect(onRestore).toHaveBeenCalledTimes(1);

    // 2. Even a bare detail===0 (assistive/VoiceOver) click right after drag restores immediately.
    fireEvent.pointerDown(puck, {
      pointerId: 11,
      pointerType: 'touch',
      clientX: 900,
      clientY: 100,
    });
    fireEvent.pointerMove(puck, { pointerId: 11, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerUp(puck, { pointerId: 11, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.click(puck, { detail: 0 });
    expect(onRestore).toHaveBeenCalledTimes(2);

    // 3. A trailing pointer click (detail===1) right after drag IS suppressed, and next tap restores.
    fireEvent.pointerDown(puck, { pointerId: 12, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, {
      pointerId: 12,
      pointerType: 'touch',
      clientX: 900,
      clientY: 750,
    });
    fireEvent.pointerUp(puck, { pointerId: 12, pointerType: 'touch', clientX: 900, clientY: 750 });
    fireEvent.click(puck, { detail: 1 });
    expect(onRestore).toHaveBeenCalledTimes(2);
    fireEvent.click(puck, { detail: 1 });
    expect(onRestore).toHaveBeenCalledTimes(3);

    // 4. pointercancel mid-drag clears suppression so a subsequent tap restores immediately.
    fireEvent.pointerDown(puck, { pointerId: 13, pointerType: 'touch', clientX: 40, clientY: 750 });
    fireEvent.pointerMove(puck, {
      pointerId: 13,
      pointerType: 'touch',
      clientX: 900,
      clientY: 100,
    });
    fireEvent.pointerCancel(puck, { pointerId: 13, pointerType: 'touch' });
    fireEvent.click(puck, { detail: 1 });
    expect(onRestore).toHaveBeenCalledTimes(4);
  });

  it('Amendment 7: supports drag-to-dock on tools capsule blank background (>24pt), ignores buttons, handles pointercancel and reduced motion', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1180 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 820 });

    const onActivate = vi.fn();
    const onDockDragEnd = vi.fn<(dock: DockPosition) => void>();

    const { rerender } = render(
      <EditorChrome
        width={1180}
        height={820}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="Dockable Note"
        dock="top"
        onDockDragEnd={onDockDragEnd}
      />,
    );

    const capsule = screen.getByRole('toolbar', { name: 'Writing tools' });
    const penBtn = screen.getByRole('button', { name: 'Pen' });

    // 1. Pressing on a button inside the capsule NEVER starts a dock drag
    fireEvent.pointerDown(penBtn, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 500,
      clientY: 40,
    });
    fireEvent.pointerMove(capsule, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 500,
      clientY: 780,
    });
    expect(capsule.getAttribute('data-dock-dragging')).toBeNull();
    expect(screen.queryByTestId('nen-dock-dropzones')).toBeNull();
    fireEvent.pointerUp(capsule, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 500,
      clientY: 780,
    });
    expect(onDockDragEnd).not.toHaveBeenCalled();

    // 2. Move <= 24 pt on capsule background does nothing
    fireEvent.pointerDown(capsule, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 500,
      clientY: 22,
    });
    fireEvent.pointerMove(capsule, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 510,
      clientY: 40,
    });
    expect(capsule.getAttribute('data-dock-dragging')).toBeNull();
    fireEvent.pointerUp(capsule, { pointerId: 2, pointerType: 'mouse', clientX: 510, clientY: 40 });
    expect(onDockDragEnd).not.toHaveBeenCalled();

    // 3. Drag > 24 pt to each edge (bottom, left, right, top)
    const edges: readonly (readonly [DockPosition, number, number])[] = [
      ['bottom', 590, 790],
      ['left', 30, 400],
      ['right', 1150, 400],
      ['top', 590, 25],
    ];
    let currentDock: DockPosition = 'top';
    for (const [targetEdge, tx, ty] of edges) {
      rerender(
        <EditorChrome
          width={1180}
          height={820}
          items={SAMPLE_ITEMS}
          onActivate={onActivate}
          title="Dockable Note"
          dock={currentDock}
          onDockDragEnd={onDockDragEnd}
        />,
      );
      const bar = screen.getByRole('toolbar', { name: 'Writing tools' });
      fireEvent.pointerDown(bar, {
        pointerId: 3,
        pointerType: 'mouse',
        clientX: 590,
        clientY: 410,
      });
      fireEvent.pointerMove(bar, { pointerId: 3, pointerType: 'mouse', clientX: tx, clientY: ty });

      expect(bar.getAttribute('data-dock-dragging')).toBe('true');
      const zones = screen.getByTestId('nen-dock-dropzones');
      expect(zones.querySelectorAll('[data-dock-dropzone]').length).toBe(4);
      expect(
        zones.querySelector(`[data-dock-dropzone="${targetEdge}"]`)?.getAttribute('data-active'),
      ).toBe('true');

      fireEvent.pointerUp(bar, { pointerId: 3, pointerType: 'mouse', clientX: tx, clientY: ty });
      expect(onDockDragEnd).toHaveBeenLastCalledWith(targetEdge);
      currentDock = targetEdge;
    }

    // 4. pointercancel aborts drag with no callback
    const callsBeforeCancel = onDockDragEnd.mock.calls.length;
    fireEvent.pointerDown(capsule, {
      pointerId: 4,
      pointerType: 'mouse',
      clientX: 590,
      clientY: 25,
    });
    fireEvent.pointerMove(capsule, {
      pointerId: 4,
      pointerType: 'mouse',
      clientX: 590,
      clientY: 790,
    });
    expect(capsule.getAttribute('data-dock-dragging')).toBe('true');
    fireEvent.pointerCancel(capsule, { pointerId: 4, pointerType: 'mouse' });
    expect(capsule.getAttribute('data-dock-dragging')).toBeNull();
    expect(onDockDragEnd).toHaveBeenCalledTimes(callsBeforeCancel);

    // 5. Reduced motion snaps instantly (no transition class)
    mockReducedMotion(true);
    fireEvent.pointerDown(capsule, {
      pointerId: 5,
      pointerType: 'mouse',
      clientX: 590,
      clientY: 25,
    });
    fireEvent.pointerMove(capsule, {
      pointerId: 5,
      pointerType: 'mouse',
      clientX: 590,
      clientY: 790,
    });
    fireEvent.pointerUp(capsule, {
      pointerId: 5,
      pointerType: 'mouse',
      clientX: 590,
      clientY: 790,
    });
    expect(onDockDragEnd).toHaveBeenLastCalledWith('bottom');
  });

  it('Amendment 9: gates bottom-corner Add Page button on addPage item or onAddPage handler while keeping pageIndicator', () => {
    const itemsWithoutAddPage = SAMPLE_ITEMS.filter((it) => it.slot !== 'addPage');
    const onActivate = vi.fn<(id: string, rect: AnchorRect) => void>();
    const onAddPage = vi.fn();

    // 1. Regular width (820 pt -> bottomCorner includes 'addPage'), no addPage item & no onAddPage -> NO button, pageIndicator kept
    const { rerender } = render(
      <EditorChrome
        width={820}
        items={itemsWithoutAddPage}
        onActivate={onActivate}
        title="Chemistry"
        pageIndicator={<span data-testid="page-ind">1 of 4</span>}
      />,
    );
    expect(screen.getByTestId('page-ind')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add page' })).toBeNull();

    // 2. With onAddPage handler only -> corner Add Page button renders and invokes handler
    rerender(
      <EditorChrome
        width={820}
        items={itemsWithoutAddPage}
        onActivate={onActivate}
        title="Chemistry"
        pageIndicator={<span data-testid="page-ind">1 of 4</span>}
        onAddPage={onAddPage}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    expect(onAddPage).toHaveBeenCalledTimes(1);

    // 3. With addPage item only -> corner Add Page button renders and invokes onActivate with AnchorRect
    rerender(
      <EditorChrome
        width={820}
        items={SAMPLE_ITEMS}
        onActivate={onActivate}
        title="Chemistry"
        pageIndicator={<span data-testid="page-ind">1 of 4</span>}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    expect(onActivate).toHaveBeenCalledTimes(1);
    const [calledId, calledRect] = onActivate.mock.calls[0] ?? [];
    expect(calledId).toBe('addPage');
    expect(typeof calledRect?.width).toBe('number');
  });

  it('F3 & F8: every role="toolbar" has one roving tab stop starting on its first item, traverses every item in DOM order including syncSlot, and supports Home/End/wrap & disabled skipping', () => {
    const onActivate = vi.fn();
    const itemsWithDisabled: readonly ToolbarItem[] = SAMPLE_ITEMS.map((it) =>
      it.slot === 'eraser' ? { ...it, disabled: true } : it,
    );
    const renderSync: SyncSlotRenderer = (p, rovingProps) => (
      <SyncStatusIndicator
        state="synced"
        presentation={p}
        onActivate={() => undefined}
        {...rovingProps}
      />
    );

    // Test unified compact (375), unified medium with sync slot (507, 600, 743), three-island (820, 1024, 1366), and vertical dock
    for (const cfg of [
      { width: 375, dock: 'top' as const },
      { width: 507, dock: 'top' as const },
      { width: 600, dock: 'top' as const },
      { width: 743, dock: 'top' as const },
      { width: 820, dock: 'top' as const },
      { width: 1024, dock: 'top' as const },
      { width: 1366, dock: 'top' as const },
      { width: 1024, dock: 'left' as const },
    ]) {
      cleanup();
      render(
        <EditorChrome
          width={cfg.width}
          height={820}
          dock={cfg.dock}
          items={itemsWithDisabled}
          onActivate={onActivate}
          title="MATH 204"
          syncState="synced"
          syncSlot={renderSync}
        />,
      );

      const toolbars = screen.getAllByRole('toolbar');
      expect(toolbars.length).toBeGreaterThanOrEqual(1);

      for (const bar of toolbars) {
        const isVert = bar.getAttribute('aria-orientation') === 'vertical';
        const nextKey = isVert ? 'ArrowDown' : 'ArrowRight';
        const prevKey = isVert ? 'ArrowUp' : 'ArrowLeft';

        const rovingAll = Array.from(
          bar.querySelectorAll<HTMLElement>('[data-roving-item="true"]'),
        );
        const enabled = Array.from(
          bar.querySelectorAll<HTMLElement>(
            '[data-roving-item="true"]:not([disabled]):not([aria-disabled="true"])',
          ),
        );
        expect(enabled.length).toBeGreaterThanOrEqual(1);

        // Exactly ONE tab stop in the entire toolbar, on its very first item in DOM order
        const tabStops = Array.from(
          bar.querySelectorAll<HTMLElement>('button, [tabindex="0"]'),
        ).filter((el) => el.tabIndex === 0);
        expect(tabStops).toEqual([rovingAll[0]]);

        // At 507..743 unified, sync button MUST be inside rovingAll (second item, right after Back)
        if (cfg.width >= 507 && cfg.width <= 743) {
          expect(rovingAll[0]?.getAttribute('data-item-id')).toBe('back');
          expect(rovingAll[1]?.getAttribute('data-sync-state')).toBe('synced');
        }

        // Traverse EVERY enabled item in DOM order via ArrowRight/ArrowDown and wrap back to first
        const first = enabled[0];
        if (!first) continue;
        first.focus();
        expect(document.activeElement).toBe(first);

        for (let i = 1; i < enabled.length; i++) {
          fireEvent.keyDown(document.activeElement as HTMLElement, { key: nextKey });
          expect(document.activeElement).toBe(enabled[i]);
          // Still strictly one tab stop, moved to current item
          const currentStops = Array.from(bar.querySelectorAll<HTMLElement>('button')).filter(
            (el) => el.tabIndex === 0,
          );
          expect(currentStops).toEqual([enabled[i]]);
        }

        // Wrap around from last -> first
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: nextKey });
        expect(document.activeElement).toBe(first);

        // Prev wraps from first -> last; Home -> first; End -> last
        fireEvent.keyDown(first, { key: prevKey });
        expect(document.activeElement).toBe(enabled[enabled.length - 1]);
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
        expect(document.activeElement).toBe(first);
        fireEvent.keyDown(first, { key: 'End' });
        expect(document.activeElement).toBe(enabled[enabled.length - 1]);
      }
    }
  });

  it('P3: ToolbarCapsule starts roving tabIndex on first enabled item when first item is disabled, and falls back to index 0 when all items are disabled', () => {
    const onActivate = vi.fn();

    // Case 1: first item disabled, second & third enabled -> single tab stop on second item
    const entriesFirstDisabled: readonly ResolvedRowEntry[] = [
      {
        kind: 'item',
        item: { id: 'undo', slot: 'undo', label: 'Undo', icon: 'undo-2', disabled: true },
      },
      {
        kind: 'item',
        item: { id: 'pen', slot: 'pen', label: 'Pen', icon: 'fountain-pen' },
      },
      {
        kind: 'item',
        item: { id: 'eraser', slot: 'eraser', label: 'Eraser', icon: 'eraser' },
      },
    ];

    const { rerender } = render(
      <ToolbarCapsule entries={entriesFirstDisabled} onActivate={onActivate} />,
    );

    const undoBtn = screen.getByRole('button', { name: 'Undo' });
    const penBtn = screen.getByRole('button', { name: 'Pen' });
    const eraserBtn = screen.getByRole('button', { name: 'Eraser' });

    expect(undoBtn.tabIndex).toBe(-1);
    expect(penBtn.tabIndex).toBe(0);
    expect(eraserBtn.tabIndex).toBe(-1);

    // ArrowRight moves focus from Pen -> Eraser and wraps back to Pen (skipping disabled Undo)
    penBtn.focus();
    fireEvent.keyDown(penBtn, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(eraserBtn);
    expect(eraserBtn.tabIndex).toBe(0);
    expect(penBtn.tabIndex).toBe(-1);

    // Case 2: every item disabled -> keeps exactly one tab stop on index 0
    const entriesAllDisabled: readonly ResolvedRowEntry[] = [
      {
        kind: 'item',
        item: { id: 'undo', slot: 'undo', label: 'Undo', icon: 'undo-2', disabled: true },
      },
      {
        kind: 'item',
        item: { id: 'redo', slot: 'redo', label: 'Redo', icon: 'redo-2', disabled: true },
      },
    ];

    rerender(<ToolbarCapsule entries={entriesAllDisabled} onActivate={onActivate} />);

    const bar = screen.getByRole('toolbar');
    const stops = Array.from(bar.querySelectorAll<HTMLElement>('[data-roving-item="true"]')).filter(
      (el) => el.tabIndex === 0,
    );
    expect(stops).toEqual([screen.getByRole('button', { name: 'Undo' })]);
    expect(screen.getByRole('button', { name: 'Redo' }).tabIndex).toBe(-1);
  });

  it('[APP-4] restores focus to Focus toggle (or More when Focus is in overflow) on focus-mode exit without stealing held focus', () => {
    // 1) Wide layout (1180 pt): Focus toggle is in the row -> gets focus when focusMode turns false.
    const { rerender } = render(
      <EditorChrome
        width={1180}
        items={SAMPLE_ITEMS}
        onActivate={() => undefined}
        title="Lecture"
        focusMode
        onExitFocus={() => undefined}
      />,
    );
    screen.getByTestId('nen-focus-puck').focus();
    rerender(
      <EditorChrome
        width={1180}
        items={SAMPLE_ITEMS}
        onActivate={() => undefined}
        title="Lecture"
        focusMode={false}
        onExitFocus={() => undefined}
      />,
    );
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('focus');

    // 2) Compact layout (390 pt): Focus sits in More overflow -> More button gets focus.
    rerender(
      <EditorChrome
        width={390}
        items={SAMPLE_ITEMS}
        onActivate={() => undefined}
        title="Lecture"
        focusMode
        onExitFocus={() => undefined}
      />,
    );
    screen.getByTestId('nen-focus-puck').focus();
    rerender(
      <EditorChrome
        width={390}
        items={SAMPLE_ITEMS}
        onActivate={() => undefined}
        title="Lecture"
        focusMode={false}
        onExitFocus={() => undefined}
      />,
    );
    expect(document.activeElement?.getAttribute('data-item-id')).toBe('more');

    // 3) Focus held by another element outside chrome -> stays put.
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.appendChild(outside);
    try {
      rerender(
        <EditorChrome
          width={1180}
          items={SAMPLE_ITEMS}
          onActivate={() => undefined}
          title="Lecture"
          focusMode
          onExitFocus={() => undefined}
        />,
      );
      outside.focus();
      rerender(
        <EditorChrome
          width={1180}
          items={SAMPLE_ITEMS}
          onActivate={() => undefined}
          title="Lecture"
          focusMode={false}
          onExitFocus={() => undefined}
        />,
      );
      expect(document.activeElement).toBe(outside);
    } finally {
      outside.remove();
    }
  });

  it('G1 ruling 9 & M2: FocusPuck and EditorChrome focus puck render Lucide minimize', () => {
    const { container: puck } = render(<FocusPuck longPressMs={400} onRestore={() => undefined} />);
    const { container: expected } = render(
      <FocusPuck longPressMs={400} icon="minimize" onRestore={() => undefined} />,
    );
    const expectedSvg = expected.querySelector('svg')?.innerHTML;
    expect(expectedSvg).toBeTruthy();
    expect(puck.querySelector('svg')?.innerHTML).toBe(expectedSvg);

    const { container: chrome } = render(
      <EditorChrome
        width={1180}
        items={SAMPLE_ITEMS}
        onActivate={() => undefined}
        title="Lecture"
        focusMode
        activeInkColor="#7151B8"
        onExitFocus={() => undefined}
      />,
    );
    expect(chrome.querySelector('[data-testid="nen-focus-puck"] svg')?.innerHTML).toBe(expectedSvg);
  });

  it('Ru1: marks the Writing tools ToolbarCapsule with data-nen-toolbar="writing" and omits it on UtilityPill', () => {
    const { container } = render(
      <EditorChrome
        width={1180}
        items={SAMPLE_ITEMS}
        onActivate={() => undefined}
        title="Lecture"
      />,
    );
    const writingBars = container.querySelectorAll('[data-nen-toolbar="writing"]');
    expect(writingBars).toHaveLength(1);
    expect(writingBars[0]?.getAttribute('role')).toBe('toolbar');
    expect(writingBars[0]?.getAttribute('aria-label')).toBe('Writing tools');
    const utilityBar = screen.getByRole('toolbar', { name: 'Document actions' });
    expect(utilityBar.hasAttribute('data-nen-toolbar')).toBe(false);
  });

  it('[TOOL-1] R1-1: pressed bare-id tool slots get the solid tool tile while pressed non-tool slots do not', () => {
    const entries: readonly ResolvedRowEntry[] = [
      {
        kind: 'item',
        item: {
          id: 'pen',
          slot: 'pen',
          label: 'Pen',
          icon: 'fountain-pen',
          pressed: true,
        },
      },
      {
        kind: 'item',
        item: {
          id: 'record',
          slot: 'record',
          label: 'Record audio',
          icon: 'mic',
          pressed: true,
        },
      },
      {
        kind: 'item',
        item: {
          id: 'pageNav',
          slot: 'pageNavigator',
          label: 'Page navigator',
          icon: 'panel-right',
          pressed: true,
        },
      },
    ];

    render(<ToolbarCapsule entries={entries} onActivate={() => undefined} label="Writing tools" />);

    const penBtn = screen.getByRole('button', { name: 'Pen' });
    const recordBtn = screen.getByRole('button', { name: 'Record audio' });
    const navBtn = screen.getByRole('button', { name: 'Page navigator' });

    expect(penBtn.getAttribute('aria-pressed')).toBe('true');
    expect(penBtn.className).toContain('selected');
    expect(penBtn.className).toContain('toolSelected');

    expect(recordBtn.getAttribute('aria-pressed')).toBe('true');
    expect(recordBtn.className).toContain('selected');
    expect(recordBtn.className).not.toContain('toolSelected');

    expect(navBtn.getAttribute('aria-pressed')).toBe('true');
    expect(navBtn.className).toContain('selected');
    expect(navBtn.className).not.toContain('toolSelected');
  });
});
