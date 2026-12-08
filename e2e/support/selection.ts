import type { Page } from './test.ts';

export interface SelectionHookSnapshot {
  readonly empty: boolean;
  readonly strokeIds: readonly string[];
  readonly itemIds: readonly string[];
  readonly phase: string;
  readonly hasPen?: boolean;
  readonly penWidth?: number | null;
  readonly shape?: { readonly kind: number; readonly params: readonly number[] } | null;
  readonly preview?: unknown;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  } | null;
}

interface SelectionHooks {
  readonly editor?: { snapshot(topic: 'selection'): SelectionHookSnapshot };
  readonly services?: {
    readonly services: {
      readonly actions: {
        invoke(id: string, ctx: unknown, args?: unknown): Promise<boolean>;
        get(id: string): unknown;
        register(action: unknown): () => void;
      };
    };
  };
}

export function selectionSnapshot(page: Page): Promise<SelectionHookSnapshot> {
  return page.evaluate(() => {
    const hooks = (globalThis as unknown as { __nen: SelectionHooks }).__nen;
    if (!hooks.editor) throw new Error('Missing editor hooks');
    return hooks.editor.snapshot('selection');
  });
}

/** Runs a registered action the way a toolbar button would (the B3 toolbar is not part of B3s). */
export function invokeAction(
  page: Page,
  id: string,
  args?: unknown,
  source: 'toolbar' | 'keyboard' | 'menu' = 'toolbar',
  point?: { x: number; y: number },
): Promise<boolean> {
  return page.evaluate(
    ({ id: actionId, args: actionArgs, source: src, point: at }) => {
      const hooks = (globalThis as unknown as { __nen: SelectionHooks }).__nen;
      if (!hooks.services) throw new Error('Missing services hooks');
      return hooks.services.services.actions.invoke(
        actionId,
        { screen: 'editor', source: src, ...(at ? { point: at } : {}) },
        actionArgs,
      );
    },
    { id, args, source, point },
  );
}

export function hasAction(page: Page, id: string): Promise<boolean> {
  return page.evaluate((actionId) => {
    const hooks = (globalThis as unknown as { __nen: SelectionHooks }).__nen;
    return hooks.services?.services.actions.get(actionId) !== undefined;
  }, id);
}

/** Registers a fake action (the test names what it does); `calls()` reads how often it ran. */
export function registerFakeAction(page: Page, id: string): Promise<void> {
  return page.evaluate((actionId) => {
    const hooks = (globalThis as unknown as { __nen: SelectionHooks }).__nen;
    if (!hooks.services) throw new Error('Missing services hooks');
    const w = globalThis as unknown as Record<string, number>;
    w[`__fake_${actionId}`] = 0;
    hooks.services.services.actions.register({
      id: actionId,
      group: 'edit',
      title: 'Convert to text',
      enabled: () => true,
      run: () => {
        w[`__fake_${actionId}`] = (w[`__fake_${actionId}`] ?? 0) + 1;
      },
    });
  }, id);
}

export function fakeActionCalls(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (actionId) => (globalThis as unknown as Record<string, number>)[`__fake_${actionId}`] ?? 0,
    id,
  );
}
