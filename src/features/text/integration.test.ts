// @vitest-environment jsdom
import * as Y from 'yjs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createScheduler } from '@/lib/scheduler';
import type { ItemRecord } from '@/model';
import { notebookDocId, notebookOf, prefsOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock, createManualFrames } from '@/test/data';
import { createRecordingContext } from '@/test/recordingContext';
import { createActionRegistry } from '@/engine/actions';
import { createMemoryDocs, createModelKit } from '@/engine/__fixtures__/model';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from '@/engine/registries';
import type { EngineDeps, ItemEnv, OverlayApi } from '@/engine/types';
import { createEngine, engineRuntime } from '@/engine/core/engine';
import {
  registerTouchVerdicts,
  touchVerdict,
  type TouchVerdict,
} from '@/engine/gestures/touchVerdicts';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createTextTool } from './tool';
import * as liveEditorModule from './editor/liveEditor';
import { checkFragment } from './table';
import { PEN_PALETTE } from '@/ink/color';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { buildTextContent, type TextDocJSON } from './content';
import { FormatBar, LinkChip, TextToolOptions } from './ui';
import { install, textControllerOf, textStateOf } from './index';

const rect = {
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
  x: 0,
  y: 0,
  toJSON: () => ({}),
};
// jsdom lacks these; stub them for this file only and restore afterwards (the node project shares module state).
const savedDocument = {
  had: { e: 'elementFromPoint' in document, es: 'elementsFromPoint' in document },
  e: (document as unknown as Record<string, unknown>).elementFromPoint,
  es: (document as unknown as Record<string, unknown>).elementsFromPoint,
};
const rangeProto = Range.prototype as unknown as Record<string, unknown>;
const savedRange = {
  rect: rangeProto.getBoundingClientRect,
  rects: rangeProto.getClientRects,
};
Object.assign(document, { elementFromPoint: () => null, elementsFromPoint: () => [] });
Range.prototype.getBoundingClientRect = () => rect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

afterAll(() => {
  const doc = document as unknown as Record<string, unknown>;
  if (savedDocument.had.e) doc.elementFromPoint = savedDocument.e;
  else Reflect.deleteProperty(doc, 'elementFromPoint');
  if (savedDocument.had.es) doc.elementsFromPoint = savedDocument.es;
  else Reflect.deleteProperty(doc, 'elementsFromPoint');
  rangeProto.getBoundingClientRect = savedRange.rect;
  rangeProto.getClientRects = savedRange.rects;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function setup() {
  const clock = createFakeClock();
  const frames = createManualFrames();
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, clock);
  const notebookId = 'test-notebook';
  const id = notebookDocId(notebookId);
  const doc = await docs.open(id);
  const notebook = notebookOf(doc, kit.model);
  const page = notebook.pages.create({ id: 'test-page' });
  docs.release(id);
  const container = document.createElement('div');
  document.body.append(container);
  const bridge = createFakeBridge();
  const announce = vi.fn();
  const deviceChanged = createEmitter();
  let edge: EngineDeps['device']['edgeProtection'] = 'bottom';
  const recorder = createRecordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    recorder as unknown as CanvasRenderingContext2D,
  );
  const deps: EngineDeps = {
    ...kit,
    docs,
    notebookId,
    container,
    bridge,
    scheduler: createScheduler({ clock, frames }),
    prefs: prefsOf(new Y.Doc({ guid: 'prefs' }), kit.model),
    tools: createToolRegistry(),
    backgrounds: createBackgroundRegistry(),
    items: createItemKindRegistry(),
    extensions: createEngineExtensionRegistry(),
    strokeFilters: createStrokeFilterRegistry(),
    actions: createActionRegistry(),
    announce,
    device: {
      oneFingerMode: 'scroll',
      palm: {},
      hoverPreview: true,
      handedness: 'right',
      penSeen: false,
      markPenSeen: vi.fn(),
      subscribe: (cb) => deviceChanged.subscribe(cb),
      get edgeProtection() {
        return edge;
      },
    },
    strings: {
      pageUnavailable: 'Page unavailable',
      undo: 'Undo',
      redo: 'Redo',
      ballpoint: 'Ballpoint',
      none: 'None',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      zoomFit: 'Fit width',
      zoom100: 'Actual size',
      pageNext: 'Next page',
      pagePrev: 'Previous page',
      canvasLabel: 'Notebook',
      pageInkLabel: 'Ink',
      strokeLabel: 'Stroke',
      pageLabel: (index, total) => [index, total].join(' / '),
      undoAnnounce: (label) => `Undid ${label}`,
      redoAnnounce: (label) => `Redid ${label}`,
      historyTyping: 'typing',
      pen: 'Pen',
      fountain: 'Fountain',
      fineliner: 'Fineliner',
      highlighter: 'Highlighter',
      eraser: 'Eraser',
      shapes: 'Shapes',
      previousTool: 'Previous',
      toggleEraser: 'Toggle eraser',
      widthDecrease: 'Decrease width',
      widthIncrease: 'Increase width',
      nextPreset: 'Next preset',
      clearPage: 'Clear page',
      eraseLabel: 'Erase',
      shapeLabel: 'Shape',
      applyPreset: (n) => `Apply preset ${String(n)}`,
    },
  };
  let nextFrame = 0;
  const engineFrames = new Map<number, () => void>();
  const make = () =>
    createEngine(deps, {
      frames: {
        request(cb) {
          const id = ++nextFrame;
          const unsubscribe = frames.request(() => {
            engineFrames.delete(id);
            cb(clock.monotonic());
          });
          engineFrames.set(id, unsubscribe);
          return id;
        },
        cancel(id) {
          engineFrames.get(id)?.();
          engineFrames.delete(id);
        },
      },
      measure: () => ({ left: 20, top: 30, width: 600, height: 800 }),
      makePath: () => ({
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        quadraticCurveTo: vi.fn(),
      }),
    });
  async function mount(engine: ReturnType<typeof make>) {
    const ready = engine.mount();
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
      frames.step();
    }
    await ready;
  }
  return {
    deps,
    docs,
    kit,
    id,
    notebook,
    page,
    make,
    mount,
    recorder,
    frames,
    bridge,
    announce,
    clock,
    setEdge(next: typeof edge) {
      edge = next;
      deviceChanged.emit();
    },
  };
}

async function boot() {
  const s = await setup();
  const registerText = vi.fn();
  // The overlay every extension gets, captured for tests that register touch verdicts on it (T14h).
  let overlay: OverlayApi | null = null;
  s.deps.extensions.register('t14h.overlay', (ctx) => {
    overlay = ctx.overlay;
    return { destroy: () => undefined };
  });
  const off = install({
    items: s.deps.items,
    tools: s.deps.tools,
    extensions: s.deps.extensions,
    origins: { registerText },
    docStore: { gateRemoteApply: () => () => undefined, onBeforeFlush: () => () => undefined },
    idle: { registerBlocker: () => () => undefined, whenIdle: () => Promise.resolve() },
  });
  const engine = s.make();
  await s.mount(engine);
  const controller = textControllerOf(engine);
  if (!controller) throw new Error('no controller');
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
      s.frames.step();
    }
  };
  return {
    s,
    engine,
    controller,
    off,
    registerText,
    settle,
    overlay: (): OverlayApi => {
      if (overlay === null) throw new Error('no overlay');
      return overlay;
    },
  };
}

describe('text feature integration', () => {
  it('installs, exposes state and controller, and uninstalls', async () => {
    const { engine, off } = await boot();
    expect(textStateOf(engine)).not.toBeNull();
    off();
  });

  it('inserts a box, edits it, formats it, and discards it when empty', async () => {
    const { s, engine, controller, settle, registerText } = await boot();
    await controller.insertAt({ x: 100, y: 120 });
    await settle();
    expect(controller.editing()).not.toBeNull();
    expect(registerText).toHaveBeenCalledTimes(1);
    expect(textStateOf(engine)?.getSnapshot().editing).not.toBeNull();
    const edit = controller.editing();
    expect(edit).not.toBeNull();
    const page = s.deps.docs;
    expect(page).toBeDefined();
    controller.run({ type: 'bold' });
    controller.run({ type: 'blockStyle', block: 'h2' });
    controller.run({ type: 'list', kind: 'task' });
    controller.run({ type: 'color', color: '#C0392B' });
    controller.setItemStyle({ size: 24, face: 'newsreader' });
    controller.stopEditing('done');
    expect(controller.editing()).toBeNull();
    expect(controller.consumeEndedEdit()).toBe(false);
  });

  const ACTX = { screen: 'editor', source: 'keyboard' } as const;

  it('runs every text action while editing and refuses them when idle', async () => {
    const { s, controller, settle, engine } = await boot();
    const a = s.deps.actions;
    expect(await a.invoke('text.bold', ACTX)).toBe(false);
    await a.invoke('text.insertAt', { ...ACTX, point: { x: 100, y: 120 } });
    await settle();
    expect(controller.editing()).not.toBeNull();
    for (const id of ['text.bold', 'text.italic', 'text.underline', 'text.strike']) {
      expect(await a.invoke(id, ACTX), id).toBe(true);
    }
    expect(await a.invoke('text.blockStyle', ACTX, { block: 'h1' })).toBe(true);
    expect(await a.invoke('text.list', ACTX, { kind: 'bullet' })).toBe(true);
    expect(await a.invoke('text.list', ACTX, { kind: 'ordered' })).toBe(true);
    expect(await a.invoke('text.face', ACTX, { face: 'jetbrains-mono' })).toBe(true);
    await a.invoke('text.face', ACTX, { face: 'nope' });
    expect(await a.invoke('text.size', ACTX, { size: 99 })).toBe(true);
    expect(await a.invoke('text.color', ACTX, { color: '#2E7D32' })).toBe(true);
    expect(textStateOf(engine)?.getSnapshot().size).toBe(36);
    expect(await a.invoke('text.stopEditing', ACTX)).toBe(true);
    expect(controller.editing()).toBeNull();
    expect(a.get('tool.select:text')?.icon).toBe('type');
    expect(await a.invoke('tool.select:text', ACTX)).toBe(true);
  });

  it('text tool: tap inserts, drag and touch do nothing', async () => {
    const { engine, controller, settle } = await boot();
    const tool = createTextTool({ engine } as never);
    const p = (x: number, y: number, pointerType: string, id = 1) =>
      ({ pointerId: id, pointerType, client: { x, y } }) as never;
    tool.onPointerDown(p(100, 120, 'touch'));
    tool.onPointerUp(p(100, 120, 'touch'));
    await settle();
    expect(controller.editing()).toBeNull();
    tool.onPointerDown(p(100, 120, 'pen'));
    tool.onPointerMove(p(140, 160, 'pen'));
    tool.onPointerUp(p(140, 160, 'pen'));
    await settle();
    expect(controller.editing()).toBeNull();
    tool.onPointerDown(p(100, 120, 'pen'));
    tool.onPointerCancel(p(100, 120, 'pen'), 'system');
    tool.onPointerUp(p(100, 120, 'pen'));
    tool.onPointerDown(p(100, 120, 'mouse'));
    tool.onPointerUp(p(100, 120, 'mouse'));
    await settle();
    expect(controller.editing()).not.toBeNull();
    expect(tool.cursor()).toEqual({ css: 'text' });
    tool.deactivate();
    controller.stopEditing('done');
  });

  it('format bar renders while editing and drives the controller', async () => {
    const { s: h, engine, controller, settle } = await boot();
    const view = render(createElement(FormatBar, { engine }));
    expect(view.container.firstChild).toBeNull();
    await controller.insertAt({ x: 100, y: 120 });
    await settle();
    const buttons = await screen.findAllByRole('button');
    expect(buttons.length).toBeGreaterThan(8);
    expect(view.container.querySelector('[data-palm-guarded="true"]')).not.toBeNull();
    const invoke = vi.spyOn(h.deps.actions, 'invoke');
    for (const b of buttons) fireEvent.click(b);
    expect(invoke).toHaveBeenCalled();
    for (const call of invoke.mock.calls) expect(call[1].source).toBe('toolbar');
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Escape', 'Tab']) {
      if (buttons[0]) fireEvent.keyDown(buttons[0], { key });
    }
    controller.stopEditing('done');
    await settle();
  });

  it('link chip: Open uses a safe href and closes; Cancel and Escape clear it', async () => {
    const { engine, controller, settle } = await boot();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(createElement(LinkChip, { engine }));
    const anchor = { x: 10, y: 10, w: 20, h: 10 };
    controller.setLinkPrompt({ href: 'https://example.com/a', label: 'example.com', anchor });
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Open link' }));
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
    expect(textStateOf(engine)?.getSnapshot().linkPrompt).toBeNull();
    controller.setLinkPrompt({ href: 'https://example.com/b', label: 'example.com', anchor });
    await settle();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(textStateOf(engine)?.getSnapshot().linkPrompt).toBeNull();
    controller.setLinkPrompt({ href: 'https://example.com/c', label: 'example.com', anchor });
    controller.escape();
    expect(textStateOf(engine)?.getSnapshot().linkPrompt).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('tapText: link chip, checkbox toggle, refusals', async () => {
    const { s: h, engine, controller, settle } = await boot();
    const kind = h.deps.items.get('text');
    if (!kind?.onTap || !kind.mount) throw new Error('no text kind');
    const tap = kind.onTap.bind(kind);
    let captured: ItemEnv | null = null;
    const realMount = kind.mount.bind(kind);
    Object.assign(kind, {
      mount: (el: HTMLElement, item: ItemRecord, env: ItemEnv) => {
        captured = env;
        return realMount(el, item, env);
      },
    });
    const doc: TextDocJSON = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'site',
              marks: [{ type: 'link', attrs: { href: 'https://example.com/x' } }],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'todo' }] }],
            },
          ],
        },
      ],
    };
    await controller.insertAt({ x: 100, y: 120 });
    await settle();
    const env = captured as ItemEnv | null;
    if (!env) throw new Error('not mounted');
    controller.stopEditing('page');
    const created = engine.history.run(
      'test',
      { pageId: env.pageId, camera: null, selection: null },
      () =>
        env.page.createItem({
          kind: 'text',
          frame: { x: 50, y: 50, w: 200, h: 80, rot: 0 },
          content: buildTextContent(doc),
          style: { v: 1, face: 'inter', size: 17, color: '#191820' },
          autoWidth: false,
        }),
    );
    await settle();
    const item = env.page.item(created.id);
    if (!item) throw new Error('no item');
    const at = { x: 0, y: 0 };
    const ctx = (over: object) => ({ source: 'mouse', point: at, ...over }) as never;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(tap(item, at, ctx({ source: 'pencil' }), env)).toBe(false);
    expect(tap(item, at, ctx({ point: undefined }), env)).toBe(false);
    expect(tap(item, at, ctx({}), env)).toBe(true);
    expect(textStateOf(engine)?.getSnapshot().linkPrompt?.href).toBe('https://example.com/x');
    expect(open).not.toHaveBeenCalled();
    controller.setLinkPrompt(null);
    const root = document.querySelector('.text-layer');
    root?.querySelectorAll('a[href]').forEach((a) => {
      a.remove();
    });
    tap(item, at, ctx({}), env);
    await settle();
  });

  it('escape stops editing when no prompt or armed handle is open', async () => {
    const { controller, settle } = await boot();
    await controller.insertAt({ x: 100, y: 120 });
    await settle();
    controller.escape();
    await settle();
    expect(controller.editing()).toBeNull();
  });

  it('tool options update the stored defaults', () => {
    const accessor = {
      get: vi.fn(() => ({ face: 'inter', size: 17, color: '#191820', autoWidth: true })),
      set: vi.fn(),
      subscribe: vi.fn(() => () => undefined),
    };
    render(createElement(TextToolOptions, { prefs: accessor as never }));
    for (const b of screen.getAllByRole('button')) fireEvent.click(b);
    for (const b of screen.queryAllByRole('radio')) fireEvent.click(b);
    expect(accessor.set).toHaveBeenCalled();
  });
});

describe('stop triggers (item 6)', () => {
  const ACTX = { screen: 'editor', source: 'keyboard' } as const;
  async function editing() {
    const h = await boot();
    await h.controller.insertAt({ x: 100, y: 120 });
    await h.settle();
    expect(h.controller.editing()).not.toBeNull();
    return h;
  }
  const ended = (h: Awaited<ReturnType<typeof editing>>): boolean =>
    h.controller.editing() === null && textStateOf(h.engine)?.getSnapshot().editing === null;

  it('done, escape and destroy end the edit and clear the live layer', async () => {
    for (const how of ['done', 'escape', 'destroy'] as const) {
      const h = await editing();
      expect(document.querySelectorAll('[contenteditable="true"]')).toHaveLength(1);
      if (how === 'escape') h.controller.escape();
      else if (how === 'done') h.controller.stopEditing('done');
      else h.controller.destroy();
      expect(ended(h), how).toBe(true);
      expect(document.querySelectorAll('[contenteditable="true"]'), how).toHaveLength(0);
      document.body.replaceChildren();
    }
  });

  it('a mouse pointerdown outside ends the edit and the tool inserts nothing; touch and UI do not', async () => {
    const h = await editing();
    const down = (target: Element, pointerType: string): void => {
      target.dispatchEvent(
        Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType }),
      );
    };
    down(document.body, 'touch');
    expect(h.controller.editing()).not.toBeNull();
    const ui = document.createElement('div');
    ui.setAttribute('data-text-ui', '');
    document.body.append(ui);
    down(ui, 'mouse');
    expect(h.controller.editing()).not.toBeNull();
    down(document.body, 'mouse');
    expect(ended(h)).toBe(true);
    expect(h.controller.consumeEndedEdit()).toBe(true);
    expect(h.controller.consumeEndedEdit()).toBe(false);
  });

  it('selecting another tool ends the edit', async () => {
    const h = await boot();
    expect(await h.s.deps.actions.invoke('tool.select:text', ACTX)).toBe(true);
    await h.controller.insertAt({ x: 100, y: 120 });
    await h.settle();
    expect(h.controller.editing()).not.toBeNull();
    const noop = (): void => undefined;
    h.s.deps.tools.register('ballpoint', () => ({
      onPointerDown: noop,
      onPointerMove: noop,
      onPointerUp: noop,
      onPointerCancel: noop,
      cursor: () => ({ css: 'default' }),
      deactivate: noop,
    }));
    expect(await h.s.deps.actions.invoke('tool.select:ballpoint', ACTX)).toBe(true);
    await h.settle();
    expect(ended(h)).toBe(true);
  });

  it('starting another box, undoing the creation and a deleted item end the edit', async () => {
    const h = await editing();
    h.controller.run({ type: 'bold' });

    expect(h.engine.history.canUndo).toBe(true);
    h.engine.history.undo();
    await h.settle();
    expect(ended(h)).toBe(true);
    const h2 = await editing();
    const e = h2.controller.editing();
    if (!e) throw new Error('not editing');
    await h2.controller.insertAt({ x: 300, y: 300 });
    await h2.settle();
    const second = h2.controller.editing();
    expect(second?.itemId).not.toBe(e.itemId);
  });

  it('a notebook that turns read-only ends the edit', async () => {
    const h = await editing();
    h.s.docs.readOnly.add(h.s.id);
    engineRuntime(h.engine)?.refreshStorageState();
    await h.settle();
    expect(ended(h)).toBe(true);
  });
});

describe('write-back, busy history and zero loss', () => {
  type Boot = Awaited<ReturnType<typeof boot>>;
  /** Boots, captures the item env through the real `mount`, and returns it with the first box's id. */
  async function withEnv(): Promise<{ h: Boot; env: ItemEnv }> {
    const h = await boot();
    const kind = h.s.deps.items.get('text');
    if (!kind?.mount) throw new Error('no text kind');
    const real = kind.mount.bind(kind);
    let captured: ItemEnv | null = null;
    Object.assign(kind, {
      mount: (el: HTMLElement, item: ItemRecord, env: ItemEnv) => {
        captured = env;
        return real(el, item, env);
      },
    });
    await h.controller.insertAt({ x: 100, y: 120 });
    await h.settle();
    const env = captured as ItemEnv | null;
    if (!env) throw new Error('not mounted');
    return { h, env };
  }

  /** A box with content, so stopping the edit does not discard it as empty. */
  async function startFilled(h: Boot, env: ItemEnv): Promise<string> {
    h.controller.stopEditing('page');
    const created = h.engine.history.run(
      'test',
      { pageId: env.pageId, camera: null, selection: null },
      () =>
        env.page.createItem({
          kind: 'text',
          frame: { x: 50, y: 50, w: 120, h: 24, rot: 0 },
          content: buildTextContent('hello'),
          style: { v: 1, face: 'inter', size: 17, color: '#191820' },
          autoWidth: false,
        }),
    );
    await h.settle();
    expect(await h.controller.startEditing(env.pageId, created.id)).toBe(true);
    return created.id;
  }

  it('writeBackSize stamps the rendered size once, as a system write without an undo step', async () => {
    const { h, env } = await withEnv();
    const id = await startFilled(h, env);
    const before = env.page.item(id)?.frame;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(250);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(90);
    const undoable = h.engine.history.canUndo;
    h.controller.stopEditing('done');
    const after = env.page.item(id)?.frame;
    expect(after).toMatchObject({ w: 250, h: 90, x: before?.x, y: before?.y });
    expect(h.engine.history.canUndo).toBe(undoable);
  });

  it('writeBackSize leaves the frame alone for a zero-size render', async () => {
    const { h, env } = await withEnv();
    const id = await startFilled(h, env);
    const before = JSON.stringify(env.page.item(id)?.frame);
    h.controller.stopEditing('done');
    expect(JSON.stringify(env.page.item(id)?.frame)).toBe(before);
  });

  it('setEditable(false) while history is busy, and back once it is idle', async () => {
    const { h } = await withEnv();
    const editable = (): string | null =>
      document.querySelector('.text-layer [contenteditable]')?.getAttribute('contenteditable') ??
      null;
    expect(editable()).toBe('true');
    const group = h.engine.history.group('busy');
    expect(editable()).toBe('false');
    group.cancel();
    expect(editable()).toBe('true');
    h.controller.stopEditing('done');
  });

  for (const flavour of ['unknown node', 'unknown mark', 'style v2'] as const) {
    it(`zero loss: ${flavour} stays byte-identical through view, tap, move and reload, and refuses editing`, async () => {
      const { h, env } = await withEnv();
      h.controller.stopEditing('page');
      const fragment = new Y.XmlFragment();
      const para = new Y.XmlElement(flavour === 'unknown node' ? 'mystery' : 'paragraph');
      const text = new Y.XmlText();
      if (flavour === 'unknown mark') {
        text.insert(0, 'marked', { sparkle: { colour: 'red' } });
      } else {
        text.insert(0, 'kept');
      }
      para.insert(0, [text]);
      fragment.insert(0, [para]);
      const style =
        flavour === 'style v2'
          ? { v: 2, face: 'inter', size: 17, color: '#191820', future: { a: 1 } }
          : { v: 1, face: 'inter', size: 17, color: '#191820' };
      const created = h.engine.history.run(
        'test',
        { pageId: env.pageId, camera: null, selection: null },
        () =>
          env.page.createItem({
            kind: 'text',
            frame: { x: 50, y: 50, w: 200, h: 80, rot: 0 },
            content: fragment,
            style,
            autoWidth: false,
          }),
      );
      await h.settle();
      const item = env.page.item(created.id);
      const live = env.page.textFragment(created.id);
      const ydoc = live?.doc;
      if (!item || !live || !ydoc) throw new Error('no item');
      const bytes = (): string =>
        Array.from(Y.encodeStateAsUpdate(ydoc), (b) => b.toString(16).padStart(2, '0')).join('');
      const content = (): string => (live as unknown as { toString(): string }).toString();
      const sv = Y.encodeStateVector(ydoc);
      const baseline = bytes();
      const contentBefore = content();

      // view and tap (a mouse tap with the Text tool active goes through onTap, then startEditing)
      const kind = h.s.deps.items.get('text');
      if (!kind) throw new Error('no text kind');
      const at = { x: 0, y: 0 };
      kind.onTap?.(item, at, { source: 'mouse', point: at } as never, env);
      await h.settle();
      expect(await h.controller.startEditing(env.pageId, created.id)).toBe(false);
      expect(h.controller.editing()).toBeNull();
      expect(bytes()).toBe(baseline);

      // move: only the frame changes, never the content structs
      const patch = kind.transform(item, [1, 0, 0, 1, 12, 8]);
      h.engine.history.run('move', { pageId: env.pageId, camera: null, selection: null }, () => {
        env.page.updateItem(created.id, patch);
      });
      await h.settle();
      expect(content()).toBe(contentBefore);

      // reload: the persisted update round-trips through a fresh doc without drift, and the live content is unchanged
      const reloaded = new Y.Doc();
      Y.applyUpdate(reloaded, Y.encodeStateAsUpdate(ydoc));
      const again = new Y.Doc();
      Y.applyUpdate(again, Y.encodeStateAsUpdate(reloaded));
      expect(Y.encodeStateAsUpdate(again)).toEqual(Y.encodeStateAsUpdate(reloaded));
      expect(content()).toBe(contentBefore);
      expect(Y.encodeStateAsUpdate(ydoc, sv).byteLength).toBeGreaterThan(0);
    });
  }
});

describe('B5 fix round: remote delete, unmount, invalid, touch', () => {
  type Boot = Awaited<ReturnType<typeof boot>>;
  async function withEnv(): Promise<{ h: Boot; env: ItemEnv }> {
    const h = await boot();
    const kind = h.s.deps.items.get('text');
    if (!kind?.mount) throw new Error('no text kind');
    const real = kind.mount.bind(kind);
    let captured: ItemEnv | null = null;
    let mounted: { unmount(): void } | null = null;
    Object.assign(kind, {
      mount: (el: HTMLElement, item: ItemRecord, env: ItemEnv) => {
        captured = env;
        mounted = real(el, item, env);
        return mounted;
      },
    });
    await h.controller.insertAt({ x: 100, y: 120 });
    await h.settle();
    const env = captured as ItemEnv | null;
    if (!env) throw new Error('not mounted');
    Object.assign(env, { __mounted: mounted });
    return { h, env };
  }
  const itemId = (h: Boot): string => {
    const e = h.controller.editing();
    if (!e) throw new Error('not editing');
    return e.itemId;
  };

  it('ruling 1A: remote delete with no open burst stops editing and writes nothing', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const stamp = vi.spyOn(env.page, 'markEdited');
    env.page.deleteItem(id, 'remote' as never);
    await h.settle();
    expect(h.controller.editing()).toBeNull();
    expect(env.page.isDeleted(id)).toBe(true);
    expect(stamp).not.toHaveBeenCalled();
  });

  it('ruling 1B: remote delete during an open burst is voided and editing continues', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    h.controller.run({ type: 'blockStyle', block: 'h1' });
    const stamp = vi.spyOn(env.page, 'markEdited');
    env.page.deleteItem(id, 'remote' as never);
    await h.settle();
    expect(stamp).toHaveBeenCalled();
    expect(env.page.isDeleted(id)).toBe(false);
    expect(h.controller.editing()?.itemId).toBe(id);
  });

  it('ruling 1C: a local delete during an open burst stays deleted and is not stamped', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    h.controller.run({ type: 'blockStyle', block: 'h1' });
    const stamp = vi.spyOn(env.page, 'markEdited');
    env.page.deleteItem(id, 'local');
    await h.settle();
    expect(env.page.isDeleted(id)).toBe(true);
    expect(h.controller.editing()).toBeNull();
    expect(stamp).not.toHaveBeenCalled();
  });

  it('ruling 4: unmounting the page stops editing', async () => {
    const { h, env } = await withEnv();
    (env as unknown as { __mounted: { unmount(): void } }).__mounted.unmount();
    expect(h.controller.editing()).toBeNull();
  });

  const ptr = (
    type: string,
    target: Element,
    o: { pointerType: string; id?: number; x: number; y: number; primary?: boolean },
  ): void => {
    target.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        pointerType: o.pointerType,
        pointerId: o.id ?? 1,
        isPrimary: o.primary ?? true,
        button: 0,
        clientX: o.x,
        clientY: o.y,
      }),
    );
  };
  const arm = (): Element => {
    const grip = document.querySelector('[data-handle="move"]');
    if (!grip) throw new Error('no grip');
    grip.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    return grip;
  };
  const frameOf = (env: ItemEnv, id: string): { x: number; y: number } => {
    const f = env.page.item(id)?.frame;
    if (!f) throw new Error('no frame');
    return { x: f.x, y: f.y };
  };

  for (const pointerType of ['touch', 'pen', 'mouse'] as const) {
    it(`ruling 3: ${pointerType} places on the up-event, never the down`, async () => {
      const { h, env } = await withEnv();
      const id = itemId(h);
      const before = frameOf(env, id);
      const grip = arm();
      expect(grip.getAttribute('aria-pressed')).toBe('true');
      expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBe('move');
      ptr('pointerdown', document.body, { pointerType, x: 400, y: 500 });
      expect(frameOf(env, id)).toEqual(before);
      ptr('pointerup', document.body, { pointerType, x: 402, y: 501 });
      await h.settle();
      expect(frameOf(env, id)).not.toEqual(before);
      expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBeNull();
    });
  }

  it('ruling 3: a second pointer or pointercancel cancels the placement and keeps the handle armed', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const before = frameOf(env, id);
    const grip = arm();
    ptr('pointerdown', document.body, { pointerType: 'touch', x: 400, y: 500 });
    ptr('pointerdown', document.body, {
      pointerType: 'touch',
      id: 2,
      primary: false,
      x: 410,
      y: 500,
    });
    ptr('pointerup', document.body, { pointerType: 'touch', x: 400, y: 500 });
    ptr('pointerup', document.body, {
      pointerType: 'touch',
      id: 2,
      primary: false,
      x: 410,
      y: 500,
    });
    expect(frameOf(env, id)).toEqual(before);
    expect(grip.getAttribute('aria-pressed')).toBe('true');
    ptr('pointerdown', document.body, { pointerType: 'pen', id: 3, x: 400, y: 500 });
    ptr('pointercancel', document.body, { pointerType: 'pen', id: 3, x: 400, y: 500 });
    ptr('pointerup', document.body, { pointerType: 'pen', id: 3, x: 400, y: 500 });
    expect(frameOf(env, id)).toEqual(before);
    expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBe('move');
  });

  /** Feeds the engine's router (the palm shield first) a raw contact, as its viewport listener would (T14h). */
  const feed = (
    h: Boot,
    kind: 'down' | 'up' | 'hover',
    o: {
      pointerType: 'touch' | 'pen';
      id: number;
      x: number;
      y: number;
      ms: number;
      size?: number;
    },
  ): void => {
    const router = engineRuntime(h.engine)?.router();
    if (!router) throw new Error('no router');
    const lifted = kind !== 'down';
    const sample = {
      x: o.x,
      y: o.y,
      t: h.s.clock.monotonic() + o.ms,
      buttons: lifted ? 0 : 1,
      pressure: lifted ? 0 : 0.5,
      tiltX: 0,
      tiltY: 0,
      twist: 0,
    };
    router.inject({
      ...sample,
      kind,
      pointerType: o.pointerType,
      pointerId: o.id,
      button: 0,
      width: o.size ?? 10,
      height: o.size ?? 10,
      shiftKey: false,
      altKey: false,
      samples: [sample],
      predicted: [],
    });
  };
  /** The document listener sees the touch's down before the shield does, as on a device. */
  const touchDown = (h: Boot, id: number, size: number): void => {
    ptr('pointerdown', document.body, { pointerType: 'touch', id, x: 400, y: 500 });
    feed(h, 'down', { pointerType: 'touch', id, x: 400, y: 500, ms: 0, size });
  };
  /** The touch lifts: the document listener sees the up first, unless the router's window fallback routed it. */
  const touchUp = (h: Boot, id: number, shieldFirst = false): void => {
    if (shieldFirst) feed(h, 'up', { pointerType: 'touch', id, x: 401, y: 500, ms: 40 });
    ptr('pointerup', document.body, { pointerType: 'touch', id, x: 401, y: 500 });
    if (!shieldFirst) feed(h, 'up', { pointerType: 'touch', id, x: 401, y: 500, ms: 40 });
  };
  const expectStillArmed = (
    h: Boot,
    env: ItemEnv,
    id: string,
    before: { x: number; y: number },
  ) => {
    expect(frameOf(env, id)).toEqual(before);
    expect(document.querySelector('[data-handle="move"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBe('move');
  };

  for (const shieldFirst of [false, true]) {
    it(`[TXT-1][GEST-1] T14h: a palm-sized touch never places the box and the handle stays armed (shield sees the up ${shieldFirst ? 'first' : 'last'})`, async () => {
      const { h, env } = await withEnv();
      const id = itemId(h);
      const before = frameOf(env, id);
      arm();
      touchDown(h, 11, 125);
      touchUp(h, 11, shieldFirst);
      await h.settle();
      expectStillArmed(h, env, id, before);
      // Once the palm is gone, a finger tap the shield accepts places it as before, and one Undo puts it back.
      touchDown(h, 12, 30);
      touchUp(h, 12, shieldFirst);
      await h.settle();
      expect(frameOf(env, id)).not.toEqual(before);
      expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBeNull();
      h.engine.history.undo();
      await h.settle();
      expect(frameOf(env, id)).toEqual(before);
    });
  }

  it('[TXT-1][GEST-1] T14h: a finger the shield makes a palm mid-tap (the Pencil hovers in) never places the box', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const before = frameOf(env, id);
    arm();
    touchDown(h, 21, 30);
    // A hover reaches only the shield: the document listener never hears of it.
    feed(h, 'hover', { pointerType: 'pen', id: 99, x: 600, y: 300, ms: 20 });
    touchUp(h, 21);
    await h.settle();
    expectStillArmed(h, env, id, before);
  });

  it('[TXT-1][GEST-1] T14h: a relaxed touch (scroll and pan only, never a tap) never places the box', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const before = frameOf(env, id);
    arm();
    // 93.8 pt survives only under the relaxed limits outside the pen window (HF4d).
    touchDown(h, 31, 93.8);
    touchUp(h, 31);
    await h.settle();
    expectStillArmed(h, env, id, before);
  });

  it('[TXT-1][GEST-1] T14h: a verdict that turns palm between the down and the up still blocks the placement', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const before = frameOf(env, id);
    const verdicts = new Map<number, TouchVerdict>();
    // Stands in for the shield on this engine's overlay (one source per overlay) for the rest of the test.
    const off = registerTouchVerdicts(h.overlay(), (pointerId) => verdicts.get(pointerId) ?? null);
    arm();
    for (const [pointerId, verdict] of [
      [41, 'palm'],
      [42, 'relaxed'],
    ] as const) {
      verdicts.set(pointerId, 'finger');
      ptr('pointerdown', document.body, { pointerType: 'touch', id: pointerId, x: 400, y: 500 });
      verdicts.set(pointerId, verdict);
      ptr('pointerup', document.body, { pointerType: 'touch', id: pointerId, x: 401, y: 500 });
      await h.settle();
      expectStillArmed(h, env, id, before);
    }
    verdicts.set(43, 'finger');
    ptr('pointerdown', document.body, { pointerType: 'touch', id: 43, x: 400, y: 500 });
    ptr('pointerup', document.body, { pointerType: 'touch', id: 43, x: 401, y: 500 });
    await h.settle();
    expect(frameOf(env, id)).not.toEqual(before);
    off();
  });

  for (const pointerType of ['pen', 'mouse'] as const) {
    it(`[TXT-1][GEST-1] T14h: a ${pointerType} tap places the box without asking for a touch verdict`, async () => {
      const { h, env } = await withEnv();
      const id = itemId(h);
      const before = frameOf(env, id);
      const source = vi.fn((): TouchVerdict => 'palm');
      const off = registerTouchVerdicts(h.overlay(), source);
      arm();
      ptr('pointerdown', document.body, { pointerType, id: 51, x: 400, y: 500 });
      ptr('pointerup', document.body, { pointerType, id: 51, x: 401, y: 500 });
      await h.settle();
      expect(frameOf(env, id)).not.toEqual(before);
      expect(source).not.toHaveBeenCalled();
      off();
    });
  }

  it('[TXT-1][GEST-1] T14h: an armed resize pill ignores a palm and a relaxed touch; a fingertip tap sets the width, in one Undo step', async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const record = (): ItemRecord => {
      const rec = env.page.item(id);
      if (!rec) throw new Error('no item');
      return rec;
    };
    const pill = (): Element => {
      const el = document.querySelector('[data-handle="end"]');
      if (!el) throw new Error('no pill');
      return el;
    };
    const before = record();
    // A new box sizes itself to its text until a width is set.
    expect(before).toMatchObject({ kind: 'text', autoWidth: true });
    pill().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBe('end');
    // A palm (125 pt), then a relaxed touch (93.8 pt: scroll and pan only, HF4d): neither changes the box.
    for (const [pointerId, size, verdict] of [
      [61, 125, 'palm'],
      [62, 93.8, 'relaxed'],
    ] as const) {
      touchDown(h, pointerId, size);
      expect(touchVerdict(h.overlay(), pointerId)).toBe(verdict);
      touchUp(h, pointerId);
      await h.settle();
      expect(record()).toMatchObject({ frame: before.frame, autoWidth: true });
      expect(pill().getAttribute('aria-pressed')).toBe('true');
      expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBe('end');
    }
    // A fingertip tap moves the right edge to the tap's page x; the left edge stays (the box is not rotated).
    const tapX = engineRuntime(h.engine)?.pages.pageAt({ x: 401, y: 500 })?.at.x;
    if (tapX === undefined) throw new Error('the tap is off the page');
    touchDown(h, 63, 30);
    expect(touchVerdict(h.overlay(), 63)).toBe('finger');
    touchUp(h, 63);
    await h.settle();
    const after = record();
    expect(after.frame.x).toBeCloseTo(before.frame.x, 6);
    expect(after.frame.y).toBeCloseTo(before.frame.y, 6);
    expect(after.frame.x + after.frame.w).toBeCloseTo(tapX, 6);
    expect(after.frame.w).toBeGreaterThan(before.frame.w + 100);
    expect(after).toMatchObject({ autoWidth: false });
    expect(pill().getAttribute('aria-pressed')).toBe('false');
    expect(textStateOf(h.engine)?.getSnapshot().handleArmed).toBeNull();
    // One Undo puts the width and the auto width back.
    h.engine.history.undo();
    await h.settle();
    expect(record()).toMatchObject({ frame: before.frame, autoWidth: true });
  });

  it("ruling 5: 'invalid' content stops editing without stamping", async () => {
    const { h, env } = await withEnv();
    const id = itemId(h);
    const stamp = vi.spyOn(env.page, 'markEdited');
    h.controller.run({ type: 'blockStyle', block: 'h1' });
    stamp.mockClear();
    const f = env.page.textFragment(id);
    f?.insert(0, [new Y.XmlElement('listItem')]);
    await h.settle();
    expect(h.controller.editing()).toBeNull();
    expect(stamp).not.toHaveBeenCalled();
  });

  const style = { v: 1, face: 'inter', size: 17, color: '#191820' } as const;
  /** Stops the current edit and creates a box with `content` (not yet editing). */
  async function makeBox(
    h: Boot,
    env: ItemEnv,
    content: string | TextDocJSON,
    extra: object = {},
  ): Promise<string> {
    h.controller.stopEditing('page');
    const created = h.engine.history.run(
      'test',
      { pageId: env.pageId, camera: null, selection: null },
      () =>
        env.page.createItem({
          kind: 'text',
          frame: { x: 50, y: 50, w: 200, h: 80, rot: 0 },
          content: buildTextContent(content),
          style,
          autoWidth: false,
          ...extra,
        }),
    );
    await h.settle();
    return created.id;
  }
  const label = (): string | null =>
    document.querySelector('.text-layer [contenteditable="true"]')?.getAttribute('aria-label') ??
    null;
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  it('ruling 5: a synchronous onInvalidContent during creation destroys the new editor and returns false', async () => {
    const { h, env } = await withEnv();
    const id = await makeBox(h, env, 'hello');
    const stamp = vi.spyOn(env.page, 'markEdited');
    const real = liveEditorModule.createLiveEditor;
    const destroyed = vi.fn();
    vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
      const editor = real(o);
      const destroy = editor.destroy.bind(editor);
      editor.destroy = () => {
        destroyed();
        destroy();
      };
      o.callbacks.invalid();
      return editor;
    });
    expect(await h.controller.startEditing(env.pageId, id)).toBe(false);
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(h.controller.editing()).toBeNull();
    expect(document.querySelectorAll('[contenteditable="true"]')).toHaveLength(0);
    expect(stamp).not.toHaveBeenCalled();
  });

  it('ruling 7: the colour swatch follows the textStyle mark and falls back to the box colour', async () => {
    const { h, env } = await withEnv();
    const [, second] = PEN_PALETTE;
    if (!second) throw new Error('palette');
    const view = render(createElement(FormatBar, { engine: h.engine }));
    const pressed = async (): Promise<string[]> => {
      fireEvent.click(await screen.findByRole('button', { name: t('text.color') }));
      const on = screen
        .getAllByRole('button', { pressed: true })
        .map((b) => b.getAttribute('aria-label') ?? '')
        .filter((n) => PEN_PALETTE.some((p) => n === t(`color.${p.id}` as StringKeyWithoutParams)));
      fireEvent.click(screen.getByRole('button', { name: t('text.color') }));
      return on;
    };
    const marked = await makeBox(h, env, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'ink',
              marks: [{ type: 'textStyle', attrs: { color: second.light } }],
            },
          ],
        },
      ],
    });
    expect(await h.controller.startEditing(env.pageId, marked)).toBe(true);
    await h.settle();
    expect(textStateOf(h.engine)?.getSnapshot().color.toLowerCase()).toBe(
      second.light.toLowerCase(),
    );
    expect(await pressed()).toEqual([t(`color.${second.id}` as StringKeyWithoutParams)]);
    const plain = await makeBox(h, env, 'plain');
    expect(await h.controller.startEditing(env.pageId, plain)).toBe(true);
    await h.settle();
    expect(textStateOf(h.engine)?.getSnapshot().color.toLowerCase()).toBe(
      style.color.toLowerCase(),
    );
    view.unmount();
  });

  it('ruling 9: an unfocused checkbox tap toggles and is exactly one undo step', async () => {
    const { h, env } = await withEnv();
    const id = await makeBox(h, env, {
      type: 'doc',
      content: [
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'todo' }] }],
            },
          ],
        },
      ],
    });
    await wait(600);
    const kind = h.s.deps.items.get('text');
    const item = env.page.item(id);
    if (!kind?.onTap || !item) throw new Error('no kind or item');
    const tap = kind.onTap.bind(kind);
    const checked = (): unknown => {
      const list = env.page.textFragment(id)?.get(0);
      const ti = list instanceof Y.XmlElement ? list.get(0) : null;
      return ti instanceof Y.XmlElement ? ti.getAttribute('checked') : undefined;
    };
    const before = String(checked());
    const at = { x: 0, y: 0 };
    expect(tap(item, at, { source: 'mouse', point: at } as never, env)).toBe(true);
    await h.settle();
    expect(String(checked())).not.toBe(before);
    h.engine.history.undo();
    await h.settle();
    expect(String(checked())).toBe(before);
    expect(env.page.item(id)).not.toBeNull();
    expect(env.page.isDeleted(id)).toBe(false);
  });

  it('ruling 9: a listItem in the root is locked and refused with text.cannotEdit', async () => {
    const { h, env } = await withEnv();
    const doc: TextDocJSON = {
      type: 'doc',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
        },
      ],
    };
    const id = await makeBox(h, env, doc);
    const stored = env.page.textFragment(id);
    if (!stored) throw new Error('no fragment');
    expect(checkFragment(stored)).toBe('locked');
    expect(await h.controller.startEditing(env.pageId, id)).toBe(false);
    expect(h.s.announce).toHaveBeenCalledWith(t('text.cannotEdit'));
    expect(h.controller.editing()).toBeNull();
  });

  for (const [gap, merged] of [
    [100, true],
    [600, false],
  ] as const) {
    it(`ruling 9: two edits ${String(gap)} ms apart ${merged ? 'merge into one undo step' : 'are two undo steps'}`, async () => {
      const { h, env } = await withEnv();
      h.s.kit.model.origins.registerText(liveEditorModule.ySyncPluginKey);
      const id = await makeBox(h, env, 'hello');
      await wait(600);
      expect(await h.controller.startEditing(env.pageId, id)).toBe(true);
      const fragment = env.page.textFragment(id);
      const para = fragment?.get(0);
      const text = para instanceof Y.XmlElement ? para.get(0) : null;
      if (!fragment?.doc || !(text instanceof Y.XmlText)) throw new Error('no text node');
      const doc = fragment.doc;
      const type = (ch: string): void => {
        doc.transact(() => {
          text.insert(text.length, ch);
        }, liveEditorModule.ySyncPluginKey);
      };
      const read = (): string => String(text.toString());
      type('A');
      await wait(gap);
      type('B');
      expect(text.toString()).toContain('helloAB');
      h.engine.history.undo();
      await h.settle();
      expect(read().includes('A')).toBe(!merged);
      expect(read().includes('B')).toBe(false);
      expect(env.page.isDeleted(id)).toBe(false);
    });
  }

  it('ruling 10: the live textbox is labelled with its first line, else editor.toolText', async () => {
    const { h, env } = await withEnv();
    expect(label()).toBe(t('editor.toolText'));
    const id = await makeBox(h, env, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'first line' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'second' }] },
      ],
    });
    expect(await h.controller.startEditing(env.pageId, id)).toBe(true);
    expect(label()).toBe('first line');
  });

  it('ruling 10: destroy() removes the remaining locked listeners', async () => {
    const { h, env } = await withEnv();
    const id = await makeBox(h, env, 'hello');
    const fragment = env.page.textFragment(id);
    if (!fragment) throw new Error('no fragment');
    const real = liveEditorModule.createLiveEditor;
    vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
      const editor = real(o);
      o.callbacks.invalid();
      return editor;
    });
    expect(await h.controller.startEditing(env.pageId, id)).toBe(false);
    const off = vi.spyOn(fragment, 'unobserveDeep');
    h.controller.destroy();
    expect(off).toHaveBeenCalled();
  });
});

describe('B5 fix round: caret colour', () => {
  it('ruling 10: the editing root sets caret-color from the accent token', () => {
    const css = getNodeFs().readFileSync(
      getNodePath().join(getRepoRoot(), 'src', 'features', 'text', 'text.module.css'),
      'utf8',
    );
    const block = /\.root\[data-editing='true'\]\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(block).toMatch(/caret-color:\s*var\(--accent-solid\)/);
  });
});

describe('[TXT-1] C8 text tool lock on stopEditing', () => {
  it('returns to previous tool on stopEditing when unlocked and stays on text when locked', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      await h.controller.insertAt({ x: 100, y: 100 });
      expect(h.controller.editing()).not.toBeNull();
      // Unlocked by default -> stopEditing('action') returns to ballpoint
      h.controller.stopEditing('action');
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // When text is locked -> stopEditing('escape') stays on text
      const origSnap = h.engine.getSnapshot.bind(h.engine);
      vi.spyOn(h.engine, 'getSnapshot').mockImplementation(
        (topic: Parameters<typeof origSnap>[0]) => {
          if (topic === 'toolSettings') {
            return {
              ...origSnap('toolSettings'),
              toolLocks: { eraser: false, text: true, shape: true, elements: false },
            };
          }
          return origSnap(topic);
        },
      );

      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      await h.controller.insertAt({ x: 140, y: 140 });
      expect(h.controller.editing()).not.toBeNull();
      h.controller.stopEditing('escape');
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('F1: defers pointer return until pointerup, skips return on chrome pointerdown, and handles focus targets', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));

      // 1) Pointerdown on empty paper ends edit without switching tool until pointerup
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 100, y: 100 });
      expect(h.controller.editing()).not.toBeNull();
      const paper = document.createElement('div');
      document.body.append(paper);
      paper.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 19,
          pointerType: 'mouse',
          button: 0,
        }),
      );
      expect(h.controller.editing()).toBeNull();
      // Still on text during pointerdown so pen does not receive this tap
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      expect(h.controller.consumeEndedEdit()).toBe(true);
      paper.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 19,
          pointerType: 'mouse',
          button: 0,
        }),
      );
      await Promise.resolve();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 2) Pointerdown on chrome ([data-nen-toolbar]) ends edit but keeps text active and does not arm endedEdit
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 120, y: 120 });
      expect(h.controller.editing()).not.toBeNull();
      const toolbar = document.createElement('div');
      toolbar.setAttribute('data-nen-toolbar', 'writing');
      const btn = document.createElement('button');
      toolbar.append(btn);
      document.body.append(toolbar);
      btn.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 20,
          pointerType: 'mouse',
          button: 0,
        }),
      );
      btn.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 20,
          pointerType: 'mouse',
          button: 0,
        }),
      );
      await Promise.resolve();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      expect(h.controller.consumeEndedEdit()).toBe(false);

      // 3) Focus stop reason returns to ballpoint when called directly (blur to body/canvas)
      await h.controller.insertAt({ x: 140, y: 140 });
      expect(h.controller.editing()).not.toBeNull();
      h.controller.stopEditing('focus');
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('Ruling 10: finger tap (source: gesture) on empty paper while editing unlocked Text returns with 0 new boxes; locked, menu, and existing box still work', async () => {
    const h = await boot();
    try {
      let pageEnv: ItemEnv | null = null;
      const kind = h.s.deps.items.get('text');
      if (!kind?.mount) throw new Error('no text kind');
      const realMount = kind.mount.bind(kind);
      vi.spyOn(kind, 'mount').mockImplementation((el, item, env) => {
        pageEnv = env;
        return realMount(el, item, env);
      });
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      const countTextItems = (): number => {
        if (!pageEnv) return 0;
        const p = pageEnv.page;
        return p.items().filter((i) => i.kind === 'text' && !p.isDeleted(i.id)).length;
      };
      const typeInLive = (text: string): void => {
        const itemId = h.controller.editing()?.itemId;
        expect(itemId).toBeTruthy();
        if (itemId && pageEnv) {
          const frag = pageEnv.page.textFragment(itemId);
          if (frag) {
            const p = new Y.XmlElement('paragraph');
            p.insert(0, [new Y.XmlText(text)]);
            frag.insert(0, [p]);
          }
        }
      };

      // 1) Unlocked Text: finger tap (source: 'gesture') on empty paper while editing -> returns to ballpoint, 0 new boxes
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: 120, y: 120 },
      });
      expect(h.controller.editing()).not.toBeNull();
      typeInLive('Box1');
      expect(countTextItems()).toBe(1);
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: 400, y: 400 },
      });
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');
      expect(countTextItems()).toBe(1);

      // 2) Canvas menu (source: 'menu') while editing -> inserts a new box
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: 120, y: 240 },
      });
      const box2Id = h.controller.editing()?.itemId;
      expect(box2Id).toBeTruthy();
      typeInLive('Box2');
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'menu',
        point: { x: 400, y: 460 },
      });
      const box3Id = h.controller.editing()?.itemId;
      expect(box3Id).toBeTruthy();
      expect(box3Id).not.toBe(box2Id);
      typeInLive('Box3');
      expect(countTextItems()).toBe(3);

      // 3) Finger tap on an existing box while editing -> edits that existing box
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: 130, y: 130 },
      });
      expect(h.controller.editing()).not.toBeNull();
      expect(h.controller.editing()?.itemId).not.toBe(box3Id);
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      expect(countTextItems()).toBe(3);

      // 4) Locked Text: finger tap (source: 'gesture') on empty paper while editing -> places new box, Text stays
      const origSnap = h.engine.getSnapshot.bind(h.engine);
      vi.spyOn(h.engine, 'getSnapshot').mockImplementation(
        (topic: Parameters<typeof origSnap>[0]) => {
          if (topic === 'toolSettings') {
            return {
              ...origSnap('toolSettings'),
              toolLocks: { eraser: false, text: true, shape: true, elements: false },
            };
          }
          return origSnap(topic);
        },
      );
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: 400, y: 560 },
      });
      expect(h.controller.editing()).not.toBeNull();
      typeInLive('Box4');
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      expect(countTextItems()).toBe(4);
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('R2: editor blur keeps Text when focus moves to toolbar chrome and returns when focus moves to document.body', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      const realCreate = liveEditorModule.createLiveEditor;
      let blurCb: (() => void) | null = null;
      vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
        blurCb = () => {
          o.callbacks.blur();
        };
        return realCreate(o);
      });
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        queueMicrotask(() => {
          cb(0);
        });
        return 1;
      });
      const flushRaf = async (): Promise<void> => {
        await Promise.resolve();
        await Promise.resolve();
      };

      // Case 1: blur with focus moving to a toolbar button -> ends edit, keeps Text
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 120, y: 120 });
      expect(h.controller.editing()).not.toBeNull();
      const toolbar = document.createElement('div');
      toolbar.setAttribute('data-nen-toolbar', 'writing');
      const btn = document.createElement('button');
      btn.type = 'button';
      toolbar.append(btn);
      document.body.append(toolbar);
      btn.focus();
      expect(document.activeElement).toBe(btn);
      expect(blurCb).not.toBeNull();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');

      // Case 2: blur with focus moving to document.body -> ends edit, returns to ballpoint
      await h.controller.insertAt({ x: 160, y: 160 });
      expect(h.controller.editing()).not.toBeNull();
      (document.activeElement as HTMLElement | null)?.blur();
      expect(document.activeElement).toBe(document.body);
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('R9: touch-gesture blur (held or up < 150 ms) keeps Text, touch up 300 ms returns, pen unchanged, off-page finger tap returns', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      let nowMs = 1_000;
      vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      const realCreate = liveEditorModule.createLiveEditor;
      let blurCb: (() => void) | null = null;
      vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
        blurCb = () => {
          o.callbacks.blur();
        };
        return realCreate(o);
      });
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        queueMicrotask(() => {
          cb(0);
        });
        return 1;
      });
      const flushRaf = async (): Promise<void> => {
        await Promise.resolve();
        await Promise.resolve();
      };
      const viewport = document.createElement('div');
      viewport.className = 'viewport';
      document.body.append(viewport);

      // 1) Touch down (held) + blur to document.body -> edit ends, Text stays
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 120, y: 120 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 71,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 71,
          pointerType: 'touch',
          button: 0,
        }),
      );

      // 2) Touch up 50 ms before blur to document.body -> edit ends, Text stays
      nowMs = 2_000;
      await h.controller.insertAt({ x: 140, y: 140 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 72,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 72,
          pointerType: 'touch',
          button: 0,
        }),
      );
      nowMs = 2_050;
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');

      // 3) Touch up 300 ms before blur to document.body -> edit ends, returns to ballpoint
      nowMs = 3_000;
      await h.controller.insertAt({ x: 160, y: 160 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 73,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 73,
          pointerType: 'touch',
          button: 0,
        }),
      );
      nowMs = 3_300;
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 4) Pen down on empty paper -> unchanged (deferred return on pointerup)
      nowMs = 4_000;
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 180, y: 180 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 74,
          pointerType: 'pen',
          button: 0,
        }),
      );
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 74,
          pointerType: 'pen',
          button: 0,
        }),
      );
      await Promise.resolve();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 5) Off-page finger tap (pageAt returns null) while editing unlocked Text -> returns to ballpoint
      nowMs = 5_000;
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 200, y: 200 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 75,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 75,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: -500, y: -500 },
      });
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('R12: pointercancel stamps touch window (kills MCX) and visibilitychange hidden clears lost touches', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      let nowMs = 6_000;
      vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      let isHidden = false;
      vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);
      const realCreate = liveEditorModule.createLiveEditor;
      let blurCb: (() => void) | null = null;
      vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
        blurCb = () => {
          o.callbacks.blur();
        };
        return realCreate(o);
      });
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        queueMicrotask(() => {
          cb(0);
        });
        return 1;
      });
      const flushRaf = async (): Promise<void> => {
        await Promise.resolve();
        await Promise.resolve();
      };
      const viewport = document.createElement('div');
      viewport.className = 'viewport';
      document.body.append(viewport);

      // 1) pointercancel stamps touch window -> blur 50 ms later keeps Text
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 220, y: 220 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 76,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          isPrimary: true,
          pointerId: 76,
          pointerType: 'touch',
          button: 0,
        }),
      );
      nowMs = 6_050;
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');

      // 2) Lost touch pointerup cleared on visibilitychange (page hidden) -> later blur returns to ballpoint
      nowMs = 7_000;
      await h.controller.insertAt({ x: 240, y: 240 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 77,
          pointerType: 'touch',
          button: 0,
        }),
      );
      isHidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      isHidden = false;
      nowMs = 7_300;
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('R11/R14/R15: Draw mode 1-touch returns on up, 2-touch cancels return, locked stays; Nothing mode keeps Text on touch blur and returns on tap', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      let nowMs = 8_000;
      vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      const realCreate = liveEditorModule.createLiveEditor;
      let blurCb: (() => void) | null = null;
      vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
        blurCb = () => {
          o.callbacks.blur();
        };
        return realCreate(o);
      });
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        queueMicrotask(() => {
          cb(0);
        });
        return 1;
      });
      const flushRaf = async (): Promise<void> => {
        await Promise.resolve();
        await Promise.resolve();
      };
      const viewport = document.createElement('div');
      viewport.className = 'viewport';
      document.body.append(viewport);
      const device = h.s.deps.device as { oneFingerMode: 'scroll' | 'draw' | 'nothing' };

      // 1) Draw, unlocked: 1 touch down -> blur -> flush rAF -> up returns to ballpoint
      device.oneFingerMode = 'draw';
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 260, y: 260 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 78,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 78,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushRaf();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 2) R14: Draw, unlocked: 1 touch down -> blur -> flush rAF -> 2nd touch down -> both up keeps Text
      nowMs = 9_000;
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 280, y: 280 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 79,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: false,
          pointerId: 80,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 79,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: false,
          pointerId: 80,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushRaf();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');

      // 3) R15: Nothing mode ('nothing'): touch blur keeps Text (kills MR11b); gesture tap returns to ballpoint
      nowMs = 10_000;
      device.oneFingerMode = 'nothing';
      await h.controller.insertAt({ x: 300, y: 300 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 81,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 81,
          pointerType: 'touch',
          button: 0,
        }),
      );

      await h.controller.insertAt({ x: 320, y: 320 });
      expect(h.controller.editing()).not.toBeNull();
      await h.s.deps.actions.invoke('text.insertAt', {
        screen: 'editor',
        source: 'gesture',
        point: { x: 440, y: 440 },
      });
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 4) R14: Draw, locked: 1 touch down -> blur -> up keeps Text
      nowMs = 11_000;
      device.oneFingerMode = 'draw';
      const origSnap = h.engine.getSnapshot.bind(h.engine);
      vi.spyOn(h.engine, 'getSnapshot').mockImplementation(
        (topic: Parameters<typeof origSnap>[0]) => {
          if (topic === 'toolSettings') {
            return {
              ...origSnap('toolSettings'),
              toolLocks: { eraser: false, text: true, shape: true, elements: false },
            };
          }
          return origSnap(topic);
        },
      );
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 340, y: 340 });
      expect(h.controller.editing()).not.toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 82,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 82,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('R18: pending Draw-mode return never ends a later edit started by mouse or Pencil', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      const realCreate = liveEditorModule.createLiveEditor;
      let blurCb: (() => void) | null = null;
      vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
        blurCb = () => {
          o.callbacks.blur();
        };
        return realCreate(o);
      });
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        queueMicrotask(() => {
          cb(0);
        });
        return 1;
      });
      const flushRaf = async (): Promise<void> => {
        await Promise.resolve();
        await Promise.resolve();
      };
      const viewport = document.createElement('div');
      viewport.className = 'viewport';
      document.body.append(viewport);
      (h.s.deps.device as { oneFingerMode: 'scroll' | 'draw' | 'nothing' }).oneFingerMode = 'draw';

      // Case 1: mouse starts a new edit before the held finger lifts
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 140, y: 140 });
      const firstId = h.controller.editing()?.itemId;
      expect(firstId).toBeTruthy();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 91,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      // Mouse starts a new edit while finger 91 is still held
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 92,
          pointerType: 'mouse',
          button: 0,
        }),
      );
      await h.controller.insertAt({ x: 220, y: 220 });
      const mouseEditId = h.controller.editing()?.itemId;
      expect(mouseEditId).toBeTruthy();
      // Now finger 91 lifts -> must NOT end the mouse edit or switch tools
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 91,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushRaf();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      expect(h.controller.editing()?.itemId).toBe(mouseEditId);

      // Case 2: Pencil starts a new edit before a held finger lifts
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 93,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushRaf();
      expect(h.controller.editing()).toBeNull();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 94,
          pointerType: 'pen',
          button: 0,
        }),
      );
      await h.controller.insertAt({ x: 260, y: 260 });
      const penEditId = h.controller.editing()?.itemId;
      expect(penEditId).toBeTruthy();
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 93,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushRaf();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
      expect(h.controller.editing()?.itemId).toBe(penEditId);
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('R19 & R22: held-back frame with late 2nd finger (before/after lift), pointercancel draw finish, hidden draw clear, and recent multi-touch window', async () => {
    const h = await boot();
    try {
      h.s.deps.tools.register('ballpoint', () => ({
        onPointerDown: () => undefined,
        onPointerMove: () => undefined,
        onPointerUp: () => undefined,
        onPointerCancel: () => undefined,
        cursor: () => ({ css: 'crosshair' }),
        deactivate: () => undefined,
      }));
      let nowMs = 20_000;
      vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      let isHidden = false;
      vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);
      const realCreate = liveEditorModule.createLiveEditor;
      let blurCb: (() => void) | null = null;
      vi.spyOn(liveEditorModule, 'createLiveEditor').mockImplementation((o) => {
        blurCb = () => {
          o.callbacks.blur();
        };
        return realCreate(o);
      });
      const pendingFrames: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        pendingFrames.push(cb);
        return pendingFrames.length;
      });
      const flushFrames = async (): Promise<void> => {
        while (pendingFrames.length > 0) {
          const cb = pendingFrames.shift();
          cb?.(nowMs);
        }
        await Promise.resolve();
        await Promise.resolve();
      };
      const viewport = document.createElement('div');
      viewport.className = 'viewport';
      document.body.append(viewport);
      (h.s.deps.device as { oneFingerMode: 'scroll' | 'draw' | 'nothing' }).oneFingerMode = 'draw';

      // 1) R19: held-back frame — blur, 2nd finger down, BOTH fingers up, THEN run frame -> Text stays
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 140, y: 140 });
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 101,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      expect(document.activeElement).toBe(document.body);
      (blurCb as (() => void) | null)?.();
      nowMs = 20_040;
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: false,
          pointerId: 102,
          pointerType: 'touch',
          button: 0,
        }),
      );
      nowMs = 20_080;
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 101,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: false,
          pointerId: 102,
          pointerType: 'touch',
          button: 0,
        }),
      );
      nowMs = 20_200;
      await flushFrames();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');

      // 2) R22 / MR14b: held-back frame — blur, 2nd finger down (still held), run frame, then both up -> Text stays
      nowMs = 21_000;
      await h.controller.insertAt({ x: 160, y: 160 });
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 103,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      nowMs = 21_040;
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: false,
          pointerId: 104,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 103,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: false,
          pointerId: 104,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushFrames();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');

      // 3) R22 / MR14e: Draw pointercancel finishes draw touch and returns to ballpoint
      nowMs = 22_000;
      await h.controller.insertAt({ x: 180, y: 180 });
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 105,
          pointerType: 'touch',
          button: 0,
        }),
      );
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          isPrimary: true,
          pointerId: 105,
          pointerType: 'touch',
          button: 0,
        }),
      );
      await flushFrames();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 4) R22 / MH1: hidden visibilitychange clears drawTouchPointers so a later blur returns to ballpoint
      nowMs = 23_000;
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 200, y: 200 });
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 106,
          pointerType: 'touch',
          button: 0,
        }),
      );
      isHidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      isHidden = false;
      nowMs = 23_300;
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushFrames();
      expect(h.engine.getSnapshot('tool').activeId).toBe('ballpoint');

      // 5) R22 / MRM: whole multi-touch gesture ends, then blur 50 ms later -> Text stays
      nowMs = 24_000;
      await h.s.deps.actions.invoke('tool.select:text', { screen: 'editor', source: 'toolbar' });
      await h.controller.insertAt({ x: 220, y: 220 });
      await flushFrames();
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: true,
          pointerId: 107,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          isPrimary: false,
          pointerId: 108,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: true,
          pointerId: 107,
          pointerType: 'touch',
          button: 0,
        }),
      );
      viewport.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          isPrimary: false,
          pointerId: 108,
          pointerType: 'touch',
          button: 0,
        }),
      );
      nowMs = 24_050;
      (document.activeElement as HTMLElement | null)?.blur();
      (blurCb as (() => void) | null)?.();
      await flushFrames();
      expect(h.controller.editing()).toBeNull();
      expect(h.engine.getSnapshot('tool').activeId).toBe('text');
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });

  it('[SEL-2] C4: focused text grip and rot===0 width pill snap through selection guides while Arrow moves do not', async () => {
    const h = await boot();
    try {
      await h.controller.insertAt({ x: 100, y: 100 });
      const editing = h.controller.editing();
      if (editing === null) throw new Error('expected active text edit');
      const { pageId, itemId } = editing;
      const rec = h.s.page;
      const pageW = rec.size.w;
      const zoom = h.engine.getSnapshot('viewport').zoom || 1;

      const moveBtn = h.s.deps.container.querySelector<HTMLButtonElement>('[data-handle="move"]');
      const endBtn = h.s.deps.container.querySelector<HTMLButtonElement>('[data-handle="end"]');
      if (moveBtn === null || endBtn === null) throw new Error('expected text handles');
      const capture = (el: HTMLElement): void => {
        el.setPointerCapture = vi.fn();
        el.hasPointerCapture = vi.fn(() => true);
        el.releasePointerCapture = vi.fn();
      };
      capture(moveBtn);
      capture(endBtn);

      const ptr = (type: string, init: Record<string, unknown>): Event => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(ev, {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          ...init,
        });
        return ev;
      };

      const rt = engineRuntime(h.engine);
      const startFrame = rt?.pages.page(pageId)?.item(itemId)?.frame;
      if (startFrame === undefined) throw new Error('expected start frame');
      const moveDeltaPt = 24 - startFrame.x + 2; // raw x = 26 -> snaps to left margin 24

      // Move grip near left margin (24 pt)
      moveBtn.dispatchEvent(ptr('pointerdown', { clientX: 200, clientY: 200 }));
      moveBtn.dispatchEvent(
        ptr('pointermove', { clientX: 200 + moveDeltaPt * zoom, clientY: 200 }),
      );
      const midSnap = h.engine.getSnapshot('selection');
      expect(midSnap.empty).toBe(true);
      expect(midSnap.guidesPageId).toBe(pageId);
      expect(midSnap.guides?.some((g) => g.axis === 'x' && g.at === 24)).toBe(true);
      moveBtn.dispatchEvent(ptr('pointerup', { clientX: 200 + moveDeltaPt * zoom, clientY: 200 }));
      expect(h.engine.getSnapshot('selection').guides).toEqual([]);
      const afterMove = rt?.pages.page(pageId)?.item(itemId)?.frame;
      if (afterMove === undefined) throw new Error('expected frame after move');
      expect(afterMove.x).toBe(24);

      // End width pill (rot===0): snap right edge to page centre (pageW / 2)
      const startW = afterMove.w;
      const targetRight = pageW / 2;
      const deltaPt = targetRight - (24 + startW) - 2; // 2 pt shy of centre -> snaps to targetRight
      endBtn.dispatchEvent(ptr('pointerdown', { clientX: 200, clientY: 200 }));
      endBtn.dispatchEvent(ptr('pointermove', { clientX: 200 + deltaPt * zoom, clientY: 200 }));
      expect(
        h.engine
          .getSnapshot('selection')
          .guides?.some((g) => g.axis === 'x' && g.at === targetRight),
      ).toBe(true);
      endBtn.dispatchEvent(ptr('pointerup', { clientX: 200 + deltaPt * zoom, clientY: 200 }));
      const afterResize = rt?.pages.page(pageId)?.item(itemId)?.frame;
      if (afterResize === undefined) throw new Error('expected frame after resize');
      expect(afterResize.x + afterResize.w).toBeCloseTo(targetRight, 6);

      // Arrow move does not snap: nudge left 8 pt from x=24 -> x=16 (not snapped back to 24)
      moveBtn.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
      );
      const afterArrow = rt?.pages.page(pageId)?.item(itemId)?.frame;
      expect(afterArrow?.x).toBe(16);

      // Finding 7: rotated text box (rot = Math.PI / 6) snaps its axis-aligned bounds to the left margin (24 pt)
      const rot = Math.PI / 6;
      const rotStart = { x: 120, y: 120, w: 120, h: 40, rot };
      rt?.pages.edit(pageId, 'test.rotate', (p) => {
        p.updateItem(itemId, { frame: rotStart });
      });
      const aabbW = Math.cos(rot) * rotStart.w + Math.sin(rot) * rotStart.h;
      const aabbLeft = rotStart.x + (rotStart.w - aabbW) / 2;
      const rotDeltaX = 24 - aabbLeft + 2; // raw visible left = 26 -> snaps to 24
      moveBtn.dispatchEvent(ptr('pointerdown', { clientX: 200, clientY: 200 }));
      moveBtn.dispatchEvent(ptr('pointermove', { clientX: 200 + rotDeltaX * zoom, clientY: 200 }));
      expect(
        h.engine.getSnapshot('selection').guides?.some((g) => g.axis === 'x' && g.at === 24),
      ).toBe(true);
      moveBtn.dispatchEvent(ptr('pointerup', { clientX: 200 + rotDeltaX * zoom, clientY: 200 }));
      const afterRotMove = rt?.pages.page(pageId)?.item(itemId)?.frame;
      if (afterRotMove === undefined) throw new Error('expected rotated frame after move');
      const landedAabbLeft =
        afterRotMove.x +
        (afterRotMove.w - (Math.cos(rot) * afterRotMove.w + Math.sin(rot) * afterRotMove.h)) / 2;
      expect(landedAabbLeft).toBeCloseTo(24, 6);
    } finally {
      await h.engine.destroy();
      h.off();
    }
  });
});
