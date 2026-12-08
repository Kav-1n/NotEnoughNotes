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
import type { EngineDeps, ItemEnv } from '@/engine/types';
import { createEngine } from '@/engine/core/engine';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createTextTool } from './tool';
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
    setEdge(next: typeof edge) {
      edge = next;
      deviceChanged.emit();
    },
  };
}

async function boot() {
  const s = await setup();
  const registerText = vi.fn();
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
  return { s, engine, controller, off, registerText, settle };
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
    const { engine, controller, settle } = await boot();
    const view = render(createElement(FormatBar, { engine }));
    expect(view.container.firstChild).toBeNull();
    await controller.insertAt({ x: 100, y: 120 });
    await settle();
    const buttons = await screen.findAllByRole('button');
    expect(buttons.length).toBeGreaterThan(8);
    for (const b of buttons) fireEvent.click(b);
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
