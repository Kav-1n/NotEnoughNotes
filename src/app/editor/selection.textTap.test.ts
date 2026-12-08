// @vitest-environment jsdom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createEmitter } from '@/lib/emitter';
import { createScheduler } from '@/lib/scheduler';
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
import { createEngine, engineRuntime } from '@/engine/core/engine';
import { buildTextContent, install, textControllerOf } from '@/features/text';

import { selectionExtension } from '@/engine/selection';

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
    prefs: prefsOf(await docs.open('prefs'), kit.model),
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
      previousTool: 'Switch back to previous tool',
      toggleEraser: 'Toggle eraser',
      widthDecrease: 'Decrease stroke width',
      widthIncrease: 'Increase stroke width',
      nextPreset: 'Next preset or color',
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
  s.deps.extensions.register('b3s.selection', selectionExtension);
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

describe('selection.selectAt on a text box (B5 kind registered)', () => {
  it('a gesture tap on the checkbox of an unfocused text box toggles it and is exactly one undo step', async () => {
    const { s, engine, controller, settle } = await boot();
    const kind = s.deps.items.get('text');
    if (!kind?.mount) throw new Error('no text kind');
    const realMount = kind.mount.bind(kind);
    let env: ItemEnv | null = null;
    Object.assign(kind, {
      mount: (el: HTMLElement, item: Parameters<typeof realMount>[1], e: ItemEnv) => {
        env = e;
        return realMount(el, item, e);
      },
    });
    await controller.insertAt({ x: 100, y: 120 });
    await settle();
    const itemEnv = env as ItemEnv | null;
    if (!itemEnv) throw new Error('not mounted');
    controller.stopEditing('page');
    const created = engine.history.run(
      'test',
      { pageId: itemEnv.pageId, camera: null, selection: null },
      () =>
        itemEnv.page.createItem({
          kind: 'text',
          frame: { x: 50, y: 50, w: 200, h: 80, rot: 0 },
          content: buildTextContent({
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
          }),
          style: { v: 1, face: 'inter', size: 17, color: '#191820' },
          autoWidth: false,
        }),
    );
    await settle();
    const toClient = engineRuntime(engine)?.camera.toClient('test-page', { x: 60, y: 60 });
    if (!toClient) throw new Error('page not laid out');
    const client = toClient;
    // jsdom has no layout: give every checkbox label a rect around the tap point.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName !== 'LABEL') return rect;
      const r = {
        left: client.x - 8,
        top: client.y - 8,
        right: client.x + 8,
        bottom: client.y + 8,
      };
      return { ...rect, ...r, width: 16, height: 16, x: r.left, y: r.top };
    });
    const checked = (): string => {
      const xml = itemEnv.page.textFragment(created.id)?.toJSON() ?? '';
      return /checked="(true|false)"/.exec(xml)?.[1] ?? 'none';
    };
    const before = checked();
    expect(before).not.toBe('none');
    expect(
      await s.deps.actions.invoke('selection.selectAt', {
        screen: 'editor',
        source: 'gesture',
        point: client,
      }),
    ).toBe(true);
    await settle();
    expect(checked()).not.toBe(before);
    expect(controller.editing()).toBeNull();
    engine.history.undo();
    await settle();
    expect(checked()).toBe(before);
    expect(itemEnv.page.isDeleted(created.id)).toBe(false);
  });
});
