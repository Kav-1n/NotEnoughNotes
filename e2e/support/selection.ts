import type { Page } from './test.ts';

export interface SelectionHookSnapshot {
  readonly empty: boolean;
  readonly strokeIds: readonly string[];
  readonly itemIds: readonly string[];
  readonly phase: string;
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
export function invokeAction(page: Page, id: string, args?: unknown): Promise<boolean> {
  return page.evaluate(
    ({ id: actionId, args: actionArgs }) => {
      const hooks = (globalThis as unknown as { __nen: SelectionHooks }).__nen;
      if (!hooks.services) throw new Error('Missing services hooks');
      return hooks.services.services.actions.invoke(
        actionId,
        { screen: 'editor', source: 'toolbar' },
        actionArgs,
      );
    },
    { id, args },
  );
}

export function hasAction(page: Page, id: string): Promise<boolean> {
  return page.evaluate((actionId) => {
    const hooks = (globalThis as unknown as { __nen: SelectionHooks }).__nen;
    return hooks.services?.services.actions.get(actionId) !== undefined;
  }, id);
}
