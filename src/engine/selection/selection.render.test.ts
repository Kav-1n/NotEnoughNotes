import { describe, expect, it, vi } from 'vitest';
import { emptySelection } from '../core/defaults';
import { createSelection, type SelectionEnv } from './index';
import { createSelectionState } from './state';

/** The smallest env `createSelection` needs to install and tear down. */
function minimalEnv(renderSelection: SelectionEnv['renderSelection']): SelectionEnv {
  return {
    pages: { subscribe: () => () => undefined, page: () => null },
    items: { get: () => undefined },
    history: { subscribe: () => () => undefined, busy: false },
    actions: { changed: vi.fn() },
    setPointerInterceptor: () => () => undefined,
    renderSelection,
  } as unknown as SelectionEnv;
}

describe('SelectionApi.renderSelection (C2 seam)', () => {
  it('forwards the ids and the scale to SelectionEnv.renderSelection and returns its PNG', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    const render = vi.fn((_ids: readonly string[], _scale: number) => Promise.resolve(png));
    const install = createSelection(minimalEnv(render));

    await expect(install.selection.renderSelection(['s:1', 'i:2'], 3)).resolves.toBe(png);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith(['s:1', 'i:2'], 3);
    install.destroy();
  });

  it('passes a render failure through unchanged', async () => {
    const failure = new Error('no canvas');
    const install = createSelection(minimalEnv(() => Promise.reject(failure)));

    await expect(install.selection.renderSelection(['s:1'], 2)).rejects.toBe(failure);
    install.destroy();
  });

  it('rejects before an env is bound and on the engine stub', async () => {
    const ctrl = createSelectionState({
      pages: { subscribe: () => () => undefined, page: () => null } as never,
      items: { get: () => undefined } as never,
      onChange: () => undefined,
    });

    await expect(ctrl.api.renderSelection(['s:1'], 2)).rejects.toThrow(
      'selection env is not bound',
    );
    await expect(emptySelection.renderSelection(['s:1'], 2)).rejects.toThrow(
      'selection is not installed',
    );
  });
});
