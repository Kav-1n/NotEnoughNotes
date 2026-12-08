/**
 * Zoom Box engine extension (INK-8; B3x items 10–15, rulings 4, 7, 17).
 *
 * Registers engine-side actions:
 * - `zoomBox.toggle` (group `'view'`, icon `'zoom-window'`, checked when open)
 * - `zoomBox.newLine` (group `'view'`, shortcut `Enter` / Return, `inEditable: false`, enabled when
 *   open and — for `source === 'keyboard'` — focus is not inside a widget)
 * - `zoomBox.previousLine` (group `'view'`, no shortcut, enabled when open except on first line of first page)
 * - `zoomBox.back` (group `'view'`, enabled when open)
 * - `zoomBox.advance` (group `'view'`, enabled when open)
 *
 * Never declares Escape or Space (B12's Escape chain and Space-pan are unchanged).
 */
import type { Action, ActionContext } from '../actions/types';
import type { EngineExtension, EngineExtensionContext, Unsubscribe } from '../types';
import { createZoomBoxController, type ZoomBoxControllerOptions } from './controller';

/**
 * Copied entry-for-entry from `WIDGET_SELECTOR` in `src/app/keyboard/keymap.ts:124-133`
 * (ruling 4) so bare Enter never intercepts a focused interactive widget.
 */
const WIDGET_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="toolbar"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="listbox"]',
  '[role="grid"]',
  '[role="tree"]',
  '[role="tablist"]',
  '[role="radiogroup"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '[role="treeitem"]',
  '[role="gridcell"]',
  '[role="scrollbar"]',
].join(',');

function isFocusInsideWidget(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!(active instanceof Element)) return false;
  return active.closest(WIDGET_SELECTOR) !== null;
}

export type ZoomBoxExtensionOptions = ZoomBoxControllerOptions;

export function createZoomBoxExtension(
  ctx: EngineExtensionContext,
  options?: ZoomBoxExtensionOptions,
): EngineExtension {
  let destroyed = false;
  const ctrl = createZoomBoxController(ctx, options);
  const isWritable = (): boolean => !destroyed && !ctx.engine.getSnapshot('status').readOnly;
  const isBoxOpen = (): boolean => isWritable() && ctrl.snapshot().open;
  const isNewLineEnabled = (actionCtx: ActionContext): boolean => {
    if (!isBoxOpen()) return false;
    if (actionCtx.source === 'keyboard' && isFocusInsideWidget()) return false;
    return true;
  };
  const isPreviousLineEnabled = (): boolean => isBoxOpen() && ctrl.snapshot().canPreviousLine;

  const s = ctx.strings;
  const cleanups: Unsubscribe[] = [];
  const register = <A = void>(action: Action<A>): void => {
    cleanups.push(ctx.actions.register(action));
  };

  register({
    id: 'zoomBox.toggle',
    group: 'view',
    title: s.zoomBox ?? 'Zoom box',
    icon: 'zoom-window',
    enabled: isWritable,
    checked: () => ctrl.snapshot().open,
    run: () => {
      if (!isWritable()) return;
      ctrl.toggle();
    },
  });

  register({
    id: 'zoomBox.newLine',
    group: 'view',
    title: s.zoomBoxNewLine ?? 'New line',
    shortcuts: [{ key: 'Enter' }],
    inEditable: false,
    enabled: isNewLineEnabled,
    run: (actionCtx) => {
      if (!isNewLineEnabled(actionCtx)) return;
      ctrl.newLine();
    },
  });

  register({
    id: 'zoomBox.previousLine',
    group: 'view',
    title: s.zoomBoxPreviousLine ?? 'Previous line',
    enabled: isPreviousLineEnabled,
    run: () => {
      if (!isPreviousLineEnabled()) return;
      ctrl.previousLine();
    },
  });

  register({
    id: 'zoomBox.back',
    group: 'view',
    title: s.zoomBoxBack ?? 'Move frame left',
    enabled: isBoxOpen,
    run: () => {
      if (!isBoxOpen()) return;
      ctrl.back();
    },
  });

  register({
    id: 'zoomBox.advance',
    group: 'view',
    title: s.zoomBoxAdvance ?? 'Move frame right',
    enabled: isBoxOpen,
    run: () => {
      if (!isBoxOpen()) return;
      ctrl.advance();
    },
  });

  cleanups.push(
    ctx.engine.subscribe('status', () => {
      ctx.actions.changed();
    }),
  );

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const off of cleanups.reverse()) off();
      ctrl.destroy();
    },
  };
}
