/**
 * Component tests for the canvas context menu (B3s item 11; B3s-fix rulings 8 and 12; 03-tool-options §3.2).
 * - `menu.context` is registered by the mounted component (an effect), and the open state lives in each instance.
 * - jsdom does no layout, so the menu's laid-out size is mocked (`MENU_W` × `MENU_H`) for the placement checks.
 */
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ServicesProvider, type AppServices } from '@/app/services';
import { SIZE_PX } from '@/design/tokens';
import type { Action, ActionContext } from '@/engine/actions/types';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { OverlayHost, resetOverlayStack, type WritingHand } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { CanvasContextMenu } from './CanvasContextMenu';

/** 03-tool-options §3.2, in order. */
const ROWS: readonly (readonly [id: string, label: string])[] = [
  ['edit.paste', t('selection.paste')],
  ['text.insertAt', t('editor.insertTextBox')],
  ['image.insert', t('editor.insertImage')],
  ['page.insertAfter', t('editor.addPage')],
  ['page.paperTemplate', t('editor.paperTemplate')],
];
const ROW_IDS = ROWS.map(([id]) => id);
const RADIAL = 'palette.radial';
const MENU_W = 240;
const MENU_H = 280;
const VIEWPORT = { w: 1180, h: 820 } as const;
const AT = { x: 400, y: 300 } as const;

type Run = Mock<(ctx: ActionContext, args: unknown) => void>;

interface ActionsKit {
  run(id: string): Run;
  /** Turns one action on or off and calls `changed()`, as an owner does. */
  setEnabled(id: string, on: boolean): void;
}

let handle: TestServicesHandle;
let services: AppServices;

function setViewport(w: number, h: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
}

/** The positioned box that holds the menu: the parent of the ContextMenu panel. */
function isMenuBox(el: HTMLElement): boolean {
  const panel = el.firstElementChild;
  return panel !== null && panel.querySelector(':scope > [role="menu"]') !== null;
}

beforeEach(async () => {
  setViewport(VIEWPORT.w, VIEWPORT.h);
  handle = await createTestServices();
  services = handle.services;
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isMenuBox(this) ? MENU_W : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isMenuBox(this) ? MENU_H : 0;
  });
});

afterEach(async () => {
  cleanup();
  resetOverlayStack();
  vi.restoreAllMocks();
  setViewport(1024, 768);
  await handle.dispose();
});

function registerActions(ids: readonly string[] = ROW_IDS): ActionsKit {
  const off = new Set<string>();
  const runs = new Map<string, Run>();
  for (const id of ids) {
    const run: Run = vi.fn<(ctx: ActionContext, args: unknown) => void>();
    runs.set(id, run);
    const action: Action<unknown> = {
      id,
      title: id,
      group: 'edit',
      enabled: () => !off.has(id),
      run,
    };
    act(() => {
      services.actions.register(action);
    });
  }
  return {
    run: (id) => {
      const run = runs.get(id);
      if (run === undefined) throw new Error(`no test action ${id}`);
      return run;
    },
    setEnabled: (id, on) => {
      if (on) off.delete(id);
      else off.add(id);
      act(() => {
        services.actions.changed();
      });
    },
  };
}

function renderMenu(hand: WritingHand = 'right'): ReturnType<typeof render> {
  return render(
    <ServicesProvider services={services}>
      <OverlayHost />
      <CanvasContextMenu hand={hand} />
    </ServicesProvider>,
  );
}

/** Runs `menu.context` as the long-press and right-click paths do, and returns the opened menu. */
async function openMenu(point?: { readonly x: number; readonly y: number }): Promise<HTMLElement> {
  const ctx: ActionContext =
    point === undefined
      ? { screen: 'editor', source: 'menu' }
      : { screen: 'editor', source: 'menu', point };
  let ran = false;
  await act(async () => {
    ran = await services.actions.invoke('menu.context', ctx);
  });
  expect(ran).toBe(true);
  return screen.getByRole('menu', { name: t('editor.contextMenu') });
}

function queryMenu(): HTMLElement | null {
  return screen.queryByRole('menu', { name: t('editor.contextMenu') });
}

function menuBox(menu: HTMLElement): HTMLElement {
  const box = menu.parentElement?.parentElement;
  if (!(box instanceof HTMLElement)) throw new Error('no menu box');
  return box;
}

function item(name: string): HTMLButtonElement {
  const el = screen.getByRole('menuitem', { name });
  if (!(el instanceof HTMLButtonElement)) throw new Error(`${name} is not a button`);
  return el;
}

function radialPill(): HTMLButtonElement | null {
  const el = screen.queryByRole('button', { name: t('editor.radialPalette') });
  if (el !== null && !(el instanceof HTMLButtonElement))
    throw new Error('the pill is not a button');
  return el;
}

const AT_CTX: ActionContext = { screen: 'editor', source: 'menu', point: AT };

describe('CanvasContextMenu menu.context (ruling 12)', () => {
  it('registers menu.context while mounted and unregisters it on unmount', () => {
    const view = renderMenu();
    expect(services.actions.get('menu.context')?.title).toBe(t('editor.contextMenu'));
    view.unmount();
    expect(services.actions.get('menu.context')).toBeUndefined();
  });

  it('survives StrictMode’s double effect run with one registration', async () => {
    registerActions();
    render(
      <StrictMode>
        <ServicesProvider services={services}>
          <OverlayHost />
          <CanvasContextMenu hand="right" />
        </ServicesProvider>
      </StrictMode>,
    );
    expect(services.actions.list().filter((a) => a.id === 'menu.context')).toHaveLength(1);
    await openMenu(AT);
    expect(screen.getAllByRole('menuitem')).toHaveLength(ROWS.length);
  });

  it('keeps its open state per instance: a remount starts closed', async () => {
    registerActions();
    const view = renderMenu();
    await openMenu(AT);
    view.unmount();
    renderMenu();
    expect(queryMenu()).toBeNull();
  });
});

describe('CanvasContextMenu rows (item 11, 03 §3.2)', () => {
  it('opens at the press point with only the registered rows, in design order', async () => {
    registerActions(ROW_IDS.filter((id) => id !== 'image.insert'));
    renderMenu();
    expect(queryMenu()).toBeNull();
    await openMenu(AT);
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual([
      t('selection.paste'),
      t('editor.insertTextBox'),
      t('editor.addPage'),
      t('editor.paperTemplate'),
    ]);
  });

  it('runs a row with the press point, then closes', async () => {
    const kit = registerActions();
    renderMenu();
    await openMenu(AT);
    await act(async () => {
      fireEvent.click(item(t('selection.paste')));
      await Promise.resolve();
    });
    expect(kit.run('edit.paste').mock.calls).toEqual([[AT_CTX, undefined]]);
    expect(queryMenu()).toBeNull();
  });

  it('runs at the viewport centre when menu.context carries no point', async () => {
    const kit = registerActions();
    renderMenu();
    await openMenu();
    await act(async () => {
      fireEvent.click(item(t('editor.addPage')));
      await Promise.resolve();
    });
    expect(kit.run('page.insertAfter').mock.calls).toEqual([
      [
        { screen: 'editor', source: 'menu', point: { x: VIEWPORT.w / 2, y: VIEWPORT.h / 2 } },
        undefined,
      ],
    ]);
  });

  it('extends away from the writing hand and opens upward near the bottom edge', async () => {
    registerActions();
    const right = renderMenu('right');
    const menu = await openMenu(AT);
    expect([menuBox(menu).style.left, menuBox(menu).style.top]).toEqual([
      `${String(AT.x - MENU_W)}px`,
      `${String(AT.y)}px`,
    ]);
    right.unmount();
    renderMenu('left');
    const low = { x: 400, y: 700 };
    const flipped = await openMenu(low);
    expect([menuBox(flipped).style.left, menuBox(flipped).style.top]).toEqual([
      `${String(low.x)}px`,
      `${String(low.y - MENU_H)}px`,
    ]);
    // Inside the safe area.
    expect(low.y - MENU_H + MENU_H).toBeLessThanOrEqual(VIEWPORT.h - SIZE_PX.bottomSafeMin);
  });

  it('closes on a press outside it or on Escape, not on a press inside it', async () => {
    registerActions();
    renderMenu();
    await openMenu(AT);
    fireEvent.pointerDown(item(t('selection.paste')));
    expect(queryMenu()).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(queryMenu()).toBeNull();
    await openMenu(AT);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(queryMenu()).toBeNull();
  });
});

describe('CanvasContextMenu enabled state (ruling 8)', () => {
  it('re-reads each row’s enabled on every changed(), with no registration change', async () => {
    const kit = registerActions();
    renderMenu();
    await openMenu(AT);
    expect(item(t('selection.paste')).disabled).toBe(false);
    kit.setEnabled('edit.paste', false);
    expect(item(t('selection.paste')).disabled).toBe(true);
    fireEvent.click(item(t('selection.paste')));
    expect(kit.run('edit.paste')).not.toHaveBeenCalled();
    expect(queryMenu()).not.toBeNull();
    kit.setEnabled('edit.paste', true);
    expect(item(t('selection.paste')).disabled).toBe(false);
  });
});

describe('CanvasContextMenu radial pill (ruling 12)', () => {
  it('shows the pill once palette.radial is registered, disabled from its enabled, and runs it', async () => {
    const kit = registerActions();
    renderMenu();
    await openMenu(AT);
    expect(radialPill()).toBeNull();
    const radial = registerActions([RADIAL]);
    const pill = radialPill();
    expect(pill?.className).toMatch(/radialPill/);
    expect(pill?.disabled).toBe(false);
    radial.setEnabled(RADIAL, false);
    expect(radialPill()?.disabled).toBe(true);
    radial.setEnabled(RADIAL, true);
    await act(async () => {
      radialPill()?.click();
      await Promise.resolve();
    });
    expect(radial.run(RADIAL).mock.calls).toEqual([[AT_CTX, undefined]]);
    expect(queryMenu()).toBeNull();
    expect(kit.run('edit.paste')).not.toHaveBeenCalled();
  });
});
