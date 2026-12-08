/**
 * The `Gestures & shortcuts` overlay (B12 item 6, GEST-4, `components.md` §6.1): dialog semantics and the overlay
 * stack, the Keyboard tab over the live action registry, the filter and its single announcement, the Touch & Pencil
 * tab over the live gesture settings, the three ways to close, and the lazy host.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Shortcut } from '@/engine/actions';
import { createFakeBridge } from '@/platform/testing';
import { createTestServices } from '@/test/services';
import { getLiveRegionSnapshot, resetLiveRegion } from '@/ui/a11y';
import { closeTopOverlay, getOverlayStack, resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { type AppServices, ServicesProvider } from '../services';
import { formatShortcut } from './format';
import ShortcutOverlay, { SHORTCUT_OVERLAY_ID, splitColumns } from './ShortcutOverlay';
import { ShortcutOverlayHost } from './ShortcutOverlayHost';
import {
  getShortcutOverlayState,
  openShortcutOverlay,
  resetShortcutOverlay,
} from './shortcutOverlayState';

type Handle = Awaited<ReturnType<typeof createTestServices>>;
let handle: Handle | null = null;

afterEach(async () => {
  cleanup();
  resetShortcutOverlay();
  resetOverlayStack();
  resetLiveRegion();
  await handle?.dispose();
  handle = null;
});

async function renderWith(ui: JSX.Element = <ShortcutOverlay />): Promise<Handle> {
  handle = await createTestServices({
    bridge: createFakeBridge({ caps: { edgeDeferral: false, pencilInteraction: false } }),
  });
  render(
    <ServicesProvider services={handle.services as unknown as AppServices}>{ui}</ServicesProvider>,
  );
  return handle;
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: t('shortcuts.title') });
}

describe('[GEST-4] ShortcutOverlay', () => {
  it('is a modal dialog named by its title, on the overlay stack, with focus on the selected tab', async () => {
    openShortcutOverlay();
    await renderWith();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(dialog().dataset.testid).toBe('shortcut-overlay');
    expect(getOverlayStack().map((entry) => entry.id)).toEqual([SHORTCUT_OVERLAY_ID]);
    const tabs = within(dialog()).getByRole('tablist', { name: t('shortcuts.tabsLabel') });
    const keyboard = within(tabs).getByRole('tab', { name: t('shortcuts.tabKeyboard') });
    expect(keyboard.getAttribute('aria-selected')).toBe('true');
    // Not the filter field: the iPad on-screen keyboard stays down.
    expect(document.activeElement).toBe(keyboard);
    const panel = within(dialog()).getByRole('tabpanel', { name: t('shortcuts.tabKeyboard') });
    expect(panel.dataset.tab).toBe('keyboard');
    // The panel scrolls, so the keyboard can reach it (axe scrollable-region-focusable).
    expect(panel.tabIndex).toBe(0);
    // The sheet's head and foot add no landmarks next to the page's own banner (axe landmark-no-duplicate-banner).
    expect(dialog().querySelector('header, footer')).toBeNull();

    // Escape goes through the overlay stack (the keymap's closeTopOverlay step).
    act(() => {
      expect(closeTopOverlay()).toBe(true);
    });
    expect(getShortcutOverlayState().open).toBe(false);
  });

  it('lists the descriptor rows and live shortcut actions, with the typing and reserved notes', async () => {
    openShortcutOverlay();
    const { services } = await renderWith();
    const grid = (): HTMLElement => screen.getByTestId('shortcut-grid');
    const undoRedo = grid().querySelector('[data-shortcut-id="desc.undoRedo"]');
    expect(undoRedo?.textContent).toContain('⌘Z');
    expect(undoRedo?.textContent).toContain('⇧⌘Z');
    expect(grid().querySelector('[data-shortcut-id="b12.test.ruler"]')).toBeNull();

    // A registration while the overlay is open shows at once, in its group's category.
    const shortcut: Shortcut = { key: 'u', mod: true, alt: true };
    act(() => {
      services.actions.register({
        id: 'b12.test.ruler',
        title: 'Ruler',
        group: 'tools',
        shortcuts: [shortcut],
        enabled: () => true,
        run: () => undefined,
      });
    });
    const row = grid().querySelector('[data-shortcut-id="b12.test.ruler"]');
    expect(row?.textContent).toContain(formatShortcut(shortcut, 'apple'));
    expect(row?.closest('[data-category]')?.getAttribute('data-category')).toBe('tools');
    const tools = row?.closest('section');
    expect(tools?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(
      screen.getByText(`${t('shortcuts.typingNote')} ${t('shortcuts.reservedNote')}`),
    ).toBeTruthy();
  });

  it('filters by title, highlights the match, and announces once when nothing matches', async () => {
    openShortcutOverlay();
    await renderWith();
    const field = screen.getByRole('searchbox', { name: t('shortcuts.filterLabel') });

    fireEvent.change(field, { target: { value: 'undo' } });
    const marks = Array.from(screen.getByTestId('shortcut-grid').querySelectorAll('mark'));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((mark) => mark.textContent.toLocaleLowerCase() === 'undo')).toBe(true);

    const before = getLiveRegionSnapshot().seq;
    fireEvent.change(field, { target: { value: ' qqqq ' } });
    const empty = t('shortcuts.noMatches', { query: 'qqqq' });
    expect(screen.queryByTestId('shortcut-grid')).toBeNull();
    expect(screen.getByText(empty)).toBeTruthy();
    expect(getLiveRegionSnapshot()).toEqual({ message: empty, seq: before + 1 });
    // Still empty: no second announcement.
    fireEvent.change(field, { target: { value: 'qqqqq' } });
    expect(getLiveRegionSnapshot().seq).toBe(before + 1);

    fireEvent.change(field, { target: { value: '' } });
    expect(screen.getByTestId('shortcut-grid')).toBeTruthy();
    expect(getLiveRegionSnapshot().seq).toBe(before + 1);
  });

  it('switches to Touch & Pencil and follows the live gesture settings', async () => {
    openShortcutOverlay();
    const { services } = await renderWith();
    fireEvent.click(screen.getByRole('tab', { name: t('shortcuts.tabTouchPencil') }));
    expect(getShortcutOverlayState().tab).toBe('touch');
    const panel = screen.getByRole('tabpanel', { name: t('shortcuts.tabTouchPencil') });
    expect(panel.dataset.tab).toBe('touch');
    // No control of its own: the panel itself takes focus so the keyboard can scroll it.
    expect(panel.tabIndex).toBe(0);
    const grid = within(panel).getByTestId('gesture-grid');
    const row = (id: string): Element | null => grid.querySelector(`[data-gesture-id="${id}"]`);
    expect(row('touch.tap2')?.getAttribute('data-off')).toBeNull();
    expect(row('touch.tap2')?.textContent).toContain(t('editor.undo'));
    expect(row('touch.tap4')?.getAttribute('data-off')).toBe('true');

    await act(async () => {
      services.prefs.accessor.setGesture('touch.tap2', 'none');
      await Promise.resolve();
    });
    expect(row('touch.tap2')?.getAttribute('data-off')).toBe('true');
    expect(row('touch.tap2')?.textContent).toContain(t('settings.optOff'));
    await act(async () => {
      await services.device.set('oneFingerMode', 'draw');
    });
    expect(row('touch.drag1')?.textContent).toContain(t('settings.oneFingerDraw'));
    // The typing note belongs to the Keyboard tab.
    expect(screen.queryByText(t('shortcuts.typingNote'), { exact: false })).toBeNull();
  });

  it('closes from Close, Done and the scrim, but not from a press inside the sheet', async () => {
    openShortcutOverlay();
    await renderWith();
    fireEvent.mouseDown(dialog());
    expect(getShortcutOverlayState().open).toBe(true);
    const scrim = dialog().parentElement;
    if (scrim === null) throw new Error('the dialog has no scrim');
    fireEvent.mouseDown(scrim);
    expect(getShortcutOverlayState().open).toBe(false);

    act(() => {
      openShortcutOverlay();
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: t('common.close') }));
    expect(getShortcutOverlayState().open).toBe(false);

    act(() => {
      openShortcutOverlay();
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: t('common.done') }));
    expect(getShortcutOverlayState().open).toBe(false);
  });
});

describe('[GEST-4] ShortcutOverlayHost', () => {
  it('loads the overlay only while open and returns focus to the invoker when it closes', async () => {
    await renderWith(
      <>
        <button type="button">{t('editor.more')}</button>
        <ShortcutOverlayHost />
      </>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    const invoker = screen.getByRole('button', { name: t('editor.more') });
    invoker.focus();

    act(() => {
      openShortcutOverlay('touch');
    });
    const opened = await screen.findByRole('dialog', { name: t('shortcuts.title') });
    expect(within(opened).getByRole('tabpanel').dataset.tab).toBe('touch');
    expect(document.activeElement).not.toBe(invoker);

    fireEvent.click(within(opened).getByRole('button', { name: t('common.done') }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(getOverlayStack()).toEqual([]);
    expect(document.activeElement).toBe(invoker);
  });
});

describe('[GEST-4] splitColumns', () => {
  const section = (rows: number): { rows: number[] } => ({
    rows: Array.from({ length: rows }, (_, i) => i),
  });

  it('keeps reading order and moves the break to balance the two columns', () => {
    expect(splitColumns([])).toEqual([[], []]);
    const one = section(3);
    expect(splitColumns([one])).toEqual([[one], []]);
    const even = [section(4), section(4), section(4), section(4)];
    expect(splitColumns(even)).toEqual([even.slice(0, 2), even.slice(2)]);
    const heavyFirst = [section(10), section(1), section(1)];
    expect(splitColumns(heavyFirst)).toEqual([heavyFirst.slice(0, 1), heavyFirst.slice(1)]);
    const heavyLast = [section(1), section(1), section(10)];
    expect(splitColumns(heavyLast)).toEqual([heavyLast.slice(0, 2), heavyLast.slice(2)]);
  });
});
