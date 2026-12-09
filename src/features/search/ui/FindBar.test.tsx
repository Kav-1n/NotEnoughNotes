import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine/types';
import { closeTopOverlay, getOverlayStack, resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { bindFind, createFindController, type FindController } from '../find';
import type { TypedItemText } from '../sources';
import type { FindResult } from '../types';
import { FindBar } from './FindBar';

const FRAME = { x: 0, y: 0, w: 100, h: 20, rot: 0 };
const TEXTS: Record<string, string> = { p1: 'beta one', p2: 'beta two' };

afterEach(() => {
  cleanup();
  resetOverlayStack();
});

function result(query: string): FindResult {
  if (!query.includes('beta')) return { pages: [], partial: false };
  return {
    pages: ['p1', 'p2'].map((pageId, i) => ({
      pageId,
      pageNo: i + 1,
      terms: ['beta'],
      sources: ['typed'],
    })),
    partial: false,
  };
}

function setup(): { engine: Engine; controller: FindController } {
  const engine = {} as Engine;
  const controller = createFindController({
    notebookId: 'nb1',
    client: {
      find: (_notebookId, query) => Promise.resolve(result(query)),
      subscribeIndex: () => () => undefined,
    },
    readers: {
      typed: (pageId): Promise<readonly TypedItemText[]> =>
        Promise.resolve([{ itemId: `i-${pageId}`, frame: FRAME, text: TEXTS[pageId] ?? '' }]),
      pdf: () => Promise.resolve(null),
      hwr: () => Promise.resolve([]),
    },
    currentPageId: () => 'p1',
    pageNo: (pageId) => (pageId === 'p1' ? 1 : 2),
    show: vi.fn(),
    announce: () => undefined,
  });
  bindFind(engine, controller);
  return { engine, controller };
}

function readout(): HTMLElement {
  const el = document.querySelector<HTMLElement>('[data-find-readout]');
  if (el === null) throw new Error('no readout');
  return el;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('searchbox', { name: t('editor.findInNotebook') });
}

const count = (current: number, total: number): string =>
  t('search.hitCount', { current: String(current), total: String(total) });

describe('FindBar', () => {
  it('renders nothing until the controller is bound and open', () => {
    const engine = {} as Engine;
    const { container } = render(<FindBar engine={engine} widthClass="regular" />);
    expect(container.innerHTML).toBe('');
    const { controller } = setup();
    let unbind = (): void => undefined;
    act(() => {
      unbind = bindFind(engine, controller);
    });
    expect(container.innerHTML).toBe('');
    act(() => {
      controller.open();
    });
    expect(screen.getByRole('search', { name: t('editor.findInNotebook') })).toBeTruthy();
    act(() => {
      unbind();
    });
    expect(container.innerHTML).toBe('');
  });

  it('focuses and selects the field on every open, reads "current of total" in bdi elements and steps', async () => {
    const { engine, controller } = setup();
    render(<FindBar engine={engine} widthClass="regular" />);
    act(() => {
      controller.open({ query: 'beta' });
    });
    const input = field();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('beta');
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
    await waitFor(() => {
      expect(readout().textContent).toBe(count(1, 2));
    });
    expect([...readout().querySelectorAll('bdi')].map((el) => el.textContent)).toEqual(['1', '2']);
    // Enter steps forward, Shift+Enter back (wrapping); so do the buttons.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(readout().textContent).toBe(count(2, 2));
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(readout().textContent).toBe(count(1, 2));
    fireEvent.click(button(t('search.prevMatch')));
    expect(readout().textContent).toBe(count(2, 2));
    fireEvent.click(button(t('search.nextMatch')));
    expect(controller.getSnapshot().index).toBe(0);
    expect(button(t('search.nextMatch')).getAttribute('aria-keyshortcuts')).toBeTruthy();
    // Another open (⌘F again, a Library result) focuses the field again.
    act(() => {
      input.blur();
      controller.open();
    });
    expect(document.activeElement).toBe(input);
  });

  it('debounces typing and shows no matches with the steppers disabled', async () => {
    const { engine, controller } = setup();
    render(<FindBar engine={engine} widthClass="regular" />);
    act(() => {
      controller.open();
    });
    expect(readout().textContent).toBe('');
    fireEvent.change(field(), { target: { value: 'gamma' } });
    expect(controller.getSnapshot()).toMatchObject({ query: 'gamma', pending: true });
    expect(readout().textContent).toBe('');
    await waitFor(() => {
      expect(readout().textContent).toBe(t('search.noMatches'));
    });
    expect(button(t('search.nextMatch')).disabled).toBe(true);
    expect(button(t('search.prevMatch')).disabled).toBe(true);
    fireEvent.change(field(), { target: { value: 'beta' } });
    await waitFor(() => {
      expect(button(t('search.nextMatch')).disabled).toBe(false);
    });
  });

  it('joins the overlay stack while focused: Escape closes it and focus returns where it was', () => {
    const { engine, controller } = setup();
    render(
      <>
        <button type="button">Before</button>
        <FindBar engine={engine} widthClass="regular" />
      </>,
    );
    const before = button('Before');
    before.focus();
    act(() => {
      controller.open({ query: 'beta' });
    });
    expect(getOverlayStack().map((entry) => entry.id)).toEqual(['b10.find']);
    act(() => {
      expect(closeTopOverlay()).toBe(true);
    });
    expect(screen.queryByRole('search')).toBeNull();
    expect(document.activeElement).toBe(before);
    expect(getOverlayStack()).toHaveLength(0);
    // Closing keeps the query for the next open.
    expect(controller.getSnapshot()).toMatchObject({ open: false, query: 'beta' });
  });

  it('leaves the overlay stack when focus moves to the canvas, and rejoins on focus', () => {
    const { engine, controller } = setup();
    render(
      <>
        <div data-nen-canvas="true" tabIndex={-1} data-testid="canvas" />
        <FindBar engine={engine} widthClass="regular" />
      </>,
    );
    act(() => {
      controller.open();
    });
    expect(getOverlayStack()).toHaveLength(1);
    act(() => {
      screen.getByTestId('canvas').focus();
    });
    expect(getOverlayStack()).toHaveLength(0);
    // The bar stays open: Escape on the canvas belongs to the canvas now.
    expect(screen.getByRole('search')).toBeTruthy();
    act(() => {
      field().focus();
    });
    expect(getOverlayStack()).toHaveLength(1);
    // Moving between the bar's own controls keeps it registered.
    act(() => {
      within(screen.getByRole('search'))
        .getByRole('button', { name: t('search.closeFind') })
        .focus();
    });
    expect(getOverlayStack()).toHaveLength(1);
  });

  it('closes from its close button and falls back to the canvas for focus', () => {
    const { engine, controller } = setup();
    render(
      <>
        <div data-nen-canvas="true" tabIndex={-1} data-testid="canvas" />
        <FindBar engine={engine} widthClass="compact" />
      </>,
    );
    act(() => {
      controller.open();
    });
    expect(screen.getByRole('search').getAttribute('data-compact')).toBe('true');
    const close = button(t('search.closeFind'));
    expect(close.getAttribute('aria-keyshortcuts')).toBe('Escape');
    fireEvent.click(close);
    expect(screen.queryByRole('search')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('canvas'));
    expect(getOverlayStack()).toHaveLength(0);
  });
});
