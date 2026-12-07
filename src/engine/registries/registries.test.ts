import { describe, expect, it, vi } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { createActionRegistry } from '../actions';
import type { Action, ActionContext } from '../actions';
import type { BackgroundFactory, ItemKind, PageBackground } from '../types';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from './index';

const ctx: ActionContext = { screen: 'editor', source: 'toolbar' };

function action(id: string, extra: Partial<Action> = {}): Action {
  return { id, title: id, group: 'view', enabled: () => true, run: vi.fn(), ...extra };
}

describe('registries (dupes throw in dev)', () => {
  it('tool registry keeps order, throws on duplicates and unregisters once', () => {
    const tools = createToolRegistry({ strict: true });
    const f = vi.fn();
    const off = tools.register('ballpoint', f);
    tools.register('pen', vi.fn());
    expect(tools.ids()).toEqual(['ballpoint', 'pen']);
    expect(() => tools.register('ballpoint', vi.fn())).toThrow(/Duplicate tool id/);
    expect(tools.get('ballpoint')).toBe(f);
    const cb = vi.fn();
    tools.subscribe(cb);
    off();
    off();
    expect(tools.ids()).toEqual(['pen']);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('ignores duplicates with a warning in production mode', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const filters = createStrokeFilterRegistry({ strict: false });
    const first = vi.fn();
    filters.register('scribble', first);
    const off = filters.register('scribble', vi.fn());
    off();
    expect(filters.entries()).toEqual([['scribble', first]]);
    expect(warn).toHaveBeenCalled();
  });

  it('rejects invalid ids', () => {
    expect(() => createEngineExtensionRegistry({ strict: true }).register('', vi.fn())).toThrow(
      /Invalid/,
    );
    expect(() =>
      createEngineExtensionRegistry({ strict: true }).register('Bad Id', vi.fn()),
    ).toThrow(/Invalid/);
  });

  it('stroke filters and extensions keep registration order', () => {
    const ext = createEngineExtensionRegistry({ strict: true });
    ext.register('pages', vi.fn());
    ext.register('text', vi.fn());
    expect(ext.ids()).toEqual(['pages', 'text']);
    expect(ext.entries().map(([id]) => id)).toEqual(['pages', 'text']);
    expect(ext.entries()).toBe(ext.entries());
  });

  it('item kind registry keys by kind', () => {
    const items = createItemKindRegistry({ strict: true });
    const kind = { kind: 'image', layer: 'canvas' } as unknown as ItemKind;
    items.register(kind);
    expect(items.get('image')).toBe(kind);
    expect(items.kinds()).toEqual(['image']);
    expect(() => items.register(kind)).toThrow();
  });

  it('background stack: newest wins and Unsubscribe restores the previous', () => {
    const bg = createBackgroundRegistry();
    const make = (): BackgroundFactory => ({ create: () => ({}) as PageBackground });
    const plain = make();
    const b4 = make();
    const later = make();
    const cb = vi.fn();
    bg.subscribe(cb);
    expect(bg.current('template')).toBeNull();
    const offPlain = bg.register('template', plain);
    const offB4 = bg.register('template', b4);
    expect(bg.current('template')).toBe(b4);
    const offLater = bg.register('template', later);
    offB4();
    expect(bg.current('template')).toBe(later);
    offLater();
    expect(bg.current('template')).toBe(plain);
    offPlain();
    expect(bg.current('template')).toBeNull();
    expect(bg.current('pdf')).toBeNull();
    expect(cb).toHaveBeenCalledTimes(5);
  });
});

describe('action registry', () => {
  it('registers, lists, invokes and reports false when missing or disabled', async () => {
    const actions = createActionRegistry({ strict: true });
    const run = vi.fn();
    actions.register(action('view.zoomIn', { run }));
    actions.register(action('view.zoomOut', { enabled: () => false }));
    expect(actions.list().map((a) => a.id)).toEqual(['view.zoomIn', 'view.zoomOut']);
    expect(await actions.invoke('view.zoomIn', ctx)).toBe(true);
    expect(run).toHaveBeenCalledWith(ctx, undefined);
    expect(await actions.invoke('view.zoomOut', ctx)).toBe(false);
    expect(await actions.invoke('missing', ctx)).toBe(false);
  });

  it('throws on duplicate ids in development', () => {
    const actions = createActionRegistry({ strict: true });
    actions.register(action('none'));
    expect(() => actions.register(action('none'))).toThrow(/Duplicate action id/);
  });

  it('changed() notifies subscribers, and unregistering removes the action', () => {
    const actions = createActionRegistry({ strict: true });
    const cb = vi.fn();
    actions.subscribe(cb);
    const off = actions.register(action('page.next'));
    actions.changed();
    off();
    expect(cb).toHaveBeenCalledTimes(3);
    expect(actions.get('page.next')).toBeUndefined();
  });

  it('catches a throwing run and reports false', async () => {
    const onError = vi.fn();
    const actions = createActionRegistry({ strict: true, onError });
    actions.register(
      action('history.undo', {
        run: () => {
          throw new Error('boom');
        },
      }),
    );
    expect(await actions.invoke('history.undo', ctx)).toBe(false);
    expect(onError).toHaveBeenCalled();
  });
});

describe('registries/actions import graph (no engine core)', () => {
  const fs = getNodeFs();
  const path = getNodePath();
  const engineDir = path.join(getRepoRoot(), 'src', 'engine');
  const files = [
    'registries/index.ts',
    'registries/registries.ts',
    'registries/editorRegistries.ts',
    'builtin/plainBackground.ts',
    'actions/index.ts',
    'actions/registry.ts',
    'actions/types.ts',
    'types.ts',
  ];
  const allowed = new Set(files);

  function resolveRel(from: string, spec: string): string {
    const parts = from.split('/').slice(0, -1);
    for (const seg of spec.split('/')) {
      if (seg === '..') parts.pop();
      else if (seg !== '.') parts.push(seg);
    }
    const base = parts.join('/');
    if (base.endsWith('.ts')) return base;
    return fs.existsSync(path.join(engineDir, `${base}.ts`)) ? `${base}.ts` : `${base}/index.ts`;
  }

  it.each(files)('%s imports only types, lib and its siblings', (rel) => {
    const source = fs.readFileSync(path.join(engineDir, rel), 'utf8');
    const specs = [...source.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1] ?? '');
    for (const spec of specs) {
      if (spec.startsWith('.')) {
        expect(allowed.has(resolveRel(rel, spec)), `${rel} → ${spec}`).toBe(true);
      } else {
        const typeOnly = new RegExp(
          `import type [^;]*from\\s+'${spec.replace(/[/@]/g, '\\$&')}'`,
        ).test(source);
        const okRuntime = spec === '@/lib/emitter';
        expect(typeOnly || okRuntime, `${rel} → ${spec}`).toBe(true);
      }
    }
  });
});
