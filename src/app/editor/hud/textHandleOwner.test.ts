// @vitest-environment jsdom
/**
 * B5's armed text-box handle owns the next one-finger tap and the next Escape (B5-fix ruling 3,
 * `textHandleOwner.ts`). A real engine with the editor's own registrations (`installEditor`: B3's pens, B3s's
 * selection, B5's text boxes and B12's owners) runs on a scratch notebook and is driven with DOM pointer and key events.
 * B5's document listeners place the box on the tap's up; the router, palm shield and recogniser must give that tap
 * nothing else. Escape goes through the app keymap as `compose()` builds it, whose chain must leave an armed handle to
 * B5. No module mocks.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { createKeyHandler } from '@/app/keyboard/keymap';
import { createLazyKeymap, type KeymapPlatform } from '@/app/keyboard/lazyKeymap';
import {
  createEngine,
  type ActionContext,
  type ActionRegistry,
  type Engine,
  type EngineExtensionContext,
  type GestureEvent,
} from '@/engine';
import { subscribeGestureEvents } from '@/engine/gestures/events';
import { createScratchNotebook, type ScratchNotebook } from '@/engine/gestures/scratchNotebook';
import { loadTextEditor, textControllerOf, textStateOf } from '@/features/text';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { closeTopOverlay } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { createEngineDeviceSettings } from '../deviceSettingsAdapter';
import { engineStrings } from '../engineStrings';
import { installEditor } from '../installs';
import { TEXT_ESCAPE_OWNER_ID, TEXT_TAP_OWNER_ID } from './textHandleOwner';

/** A `Path2D` stand-in (jsdom has none): the renderer only traces outlines into it. */
class FakePath2D {
  readonly moveTo = vi.fn();
  readonly lineTo = vi.fn();
  readonly quadraticCurveTo = vi.fn();
  readonly bezierCurveTo = vi.fn();
  readonly arc = vi.fn();
  readonly rect = vi.fn();
  readonly closePath = vi.fn();
}

// jsdom lacks these, and B5's editor reads them; stubbed for this file only, as in B5's integration test.
const rangeRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
const docRecord = document as unknown as Record<string, unknown>;
const savedDocument = {
  had: { e: 'elementFromPoint' in document, es: 'elementsFromPoint' in document },
  e: docRecord.elementFromPoint,
  es: docRecord.elementsFromPoint,
};
const rangeProto = Range.prototype as unknown as Record<string, unknown>;
const savedRange = { rect: rangeProto.getBoundingClientRect, rects: rangeProto.getClientRects };

beforeAll(async () => {
  Object.assign(document, { elementFromPoint: () => null, elementsFromPoint: () => [] });
  Range.prototype.getBoundingClientRect = () => ({ ...rangeRect, toJSON: () => rangeRect });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  // B5 loads its editor on first use; loading it once here keeps every test's timing about the gesture.
  await loadTextEditor();
}, 30_000);

afterAll(() => {
  if (savedDocument.had.e) docRecord.elementFromPoint = savedDocument.e;
  else Reflect.deleteProperty(docRecord, 'elementFromPoint');
  if (savedDocument.had.es) docRecord.elementsFromPoint = savedDocument.es;
  else Reflect.deleteProperty(docRecord, 'elementsFromPoint');
  rangeProto.getBoundingClientRect = savedRange.rect;
  rangeProto.getClientRects = savedRange.rects;
});

const VIEW = { left: 0, top: 0, width: 800, height: 1000 };
const TAP_AT = { x: 400, y: 500 };

interface Rig {
  readonly engine: Engine;
  readonly ctx: EngineExtensionContext;
  readonly host: HTMLElement;
  readonly events: GestureEvent[];
  /** `services.actions.invoke`, spied: the recogniser invokes B3s's real `selection.selectAt` through it. */
  readonly invoke: MockInstance<ActionRegistry['invoke']>;
  readonly contextMenu: ReturnType<typeof vi.fn<(ctx: ActionContext) => void>>;
  readonly customTap2: ReturnType<typeof vi.fn<(ctx: ActionContext) => void>>;
  /** The edited box's page and item (B5 starts editing the box it inserts). */
  readonly pageId: string;
  readonly itemId: string;
}

let handle: TestServicesHandle;
let errors: ReturnType<typeof vi.spyOn>;
let cleanups: (() => void)[] = [];
let engine: Engine | null = null;
let scratch: ScratchNotebook | null = null;
let base = 0;

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    createRecordingContext() as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...VIEW,
    x: VIEW.left,
    y: VIEW.top,
    right: VIEW.left + VIEW.width,
    bottom: VIEW.top + VIEW.height,
    toJSON: () => VIEW,
  });
  vi.stubGlobal('Path2D', FakePath2D);
  errors = vi.spyOn(console, 'error');
  handle = await createTestServices();
});

afterEach(async () => {
  if (engine !== null) await settle(engine.destroy());
  engine = null;
  for (const cleanup of cleanups.reverse()) cleanup();
  cleanups = [];
  scratch?.destroy();
  scratch = null;
  document.body.replaceChildren();
  await handle.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Lets engine frames, B5's editor and store notifications run until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !done(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    handle.frames.step();
  }
  expect(done()).toBe(true);
}

async function settle<T>(work: Promise<T>): Promise<T> {
  let settled = false;
  const tracked = work.finally(() => {
    settled = true;
  });
  tracked.catch(() => undefined);
  await until(() => settled);
  return tracked;
}

/**
 * Runs pending engine frames and microtasks, then two real animation frames: B5 handles a blur in one (its `blur`
 * callback defers to `requestAnimationFrame`), so a blur that ends the edit has shown by the time this returns.
 */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    handle.frames.step();
  }
  for (let i = 0; i < 2; i += 1) {
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(undefined);
      });
    });
  }
}

function spyAction(id: string): ReturnType<typeof vi.fn<(ctx: ActionContext) => void>> {
  const run = vi.fn<(ctx: ActionContext) => void>();
  cleanups.push(
    handle.services.actions.register({
      id,
      title: id,
      group: 'edit',
      enabled: () => true,
      run,
    }),
  );
  return run;
}

/**
 * The editor as `mountEngine` builds it (`installEditor` on the app services), on a scratch notebook, with one B5
 * text box inserted near the top left and being edited.
 */
async function boot(): Promise<Rig> {
  const { services } = handle;
  // B3s's `CanvasContextMenu` registers `menu.context` when it renders, and this test renders no React: a spy stands
  // in. `selection.selectAt` is B3s's real action, which `installEditor` brings in.
  const contextMenu = spyAction('menu.context');
  const customTap2 = spyAction('test.tap2');
  cleanups.push(installEditor(services));
  let captured: EngineExtensionContext | null = null;
  cleanups.push(
    services.extensions.register('test.capture', (c) => {
      captured = c;
      return { destroy: () => undefined };
    }),
  );
  scratch = createScratchNotebook(services.model, { notebookId: 'nb-b12-tap', pageId: 'pg-1' });
  const host = document.createElement('div');
  document.body.append(host);
  engine = createEngine({
    notebookId: scratch.notebookId,
    container: host,
    docs: scratch.docs,
    tools: services.tools,
    backgrounds: services.backgrounds,
    items: services.items,
    strokeFilters: services.strokeFilters,
    extensions: services.extensions,
    actions: services.actions,
    bridge: services.bridge,
    prefs: services.prefs.accessor,
    device: createEngineDeviceSettings(services.device),
    scheduler: services.scheduler,
    strings: engineStrings(t),
    clock: services.clock,
    ids: services.ids,
    hlc: services.hlc,
    model: services.model,
    announce: vi.fn(),
  });
  const live = engine;
  const events: GestureEvent[] = [];
  cleanups.push(subscribeGestureEvents(live, (event) => events.push(event)));
  await settle(live.mount());
  const ctx = captured as EngineExtensionContext | null;
  if (ctx === null) throw new Error('no extension context');

  const controller = textControllerOf(live);
  if (controller === null) throw new Error('no text controller');
  await settle(controller.insertAt({ x: 100, y: 120 }));
  await until(() => document.querySelector('[data-handle="move"]') !== null);
  // TipTap focuses the editor in an animation frame off iOS (on iPad it focuses at once): wait for it.
  await until(textBoxFocused);
  const editing = controller.editing();
  if (editing === null) throw new Error('not editing');
  base = handle.clock.monotonic();
  const invoke = vi.spyOn(services.actions, 'invoke');
  return { engine: live, ctx, host, events, invoke, contextMenu, customTap2, ...editing };
}

/** Arms B5's Move handle from the keyboard (Enter on the grip), as B5's own tests do. */
function arm(): void {
  moveGrip().dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
}

function moveGrip(): HTMLElement {
  const grip = document.querySelector<HTMLElement>('[data-handle="move"]');
  if (grip === null) throw new Error('no move grip');
  return grip;
}

function armed(rig: Rig): string | null {
  return textStateOf(rig.engine)?.getSnapshot().handleArmed ?? null;
}

function frameOf(rig: Rig): { x: number; y: number } {
  const frame = rig.ctx.pages.page(rig.pageId)?.item(rig.itemId)?.frame;
  if (frame === undefined) throw new Error('no text box');
  return { x: frame.x, y: frame.y };
}

function strokes(rig: Rig): number {
  return rig.ctx.pages.page(rig.pageId)?.strokeIds().length ?? 0;
}

function kinds(rig: Rig): string[] {
  return rig.events.map((event) => event.kind);
}

/** Whether focus is in a canvas text box, as the recogniser's `textEditing()` reads it. */
function textBoxFocused(): boolean {
  const active = document.activeElement;
  return (
    active?.getAttribute('contenteditable') === 'true' && active.closest('.text-layer') !== null
  );
}

/** Moves the services clock (the router's, shield's and recogniser's time base) to `ms` after `boot` returned. */
function at(ms: number): void {
  const target = base + ms;
  const now = handle.clock.monotonic();
  if (target > now) handle.clock.advance(target - now);
}

interface Contact {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

type PointerType = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';

/** A touch pointer event on the engine's viewport, stamped with the services clock (router and B5 read it). */
function fire(rig: Rig, type: PointerType, c: Contact): void {
  const viewport = rig.host.querySelector<HTMLElement>('.viewport');
  if (viewport === null) throw new Error('no viewport');
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
  const lifted = type === 'pointerup' || type === 'pointercancel';
  const props: Record<string, unknown> = {
    pointerId: c.id,
    pointerType: 'touch',
    isPrimary: c.id === 1,
    clientX: c.x,
    clientY: c.y,
    button: type === 'pointermove' ? -1 : 0,
    buttons: lifted ? 0 : 1,
    pressure: lifted ? 0 : 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    width: 10,
    height: 10,
    shiftKey: false,
    altKey: false,
    timeStamp: handle.clock.monotonic(),
  };
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(event, key, { value, configurable: true });
  viewport.dispatchEvent(event);
}

/** One finger down at `TAP_AT` at `start`, lifted `holdMs` later without moving. */
function tap(rig: Rig, start: number, holdMs: number): void {
  at(start);
  fire(rig, 'pointerdown', { id: 1, ...TAP_AT });
  at(start + holdMs);
  fire(rig, 'pointerup', { id: 1, ...TAP_AT });
}

describe('[GEST-1][TXT-1] an armed B5 handle owns the next one-finger tap (real engine, installEditor)', () => {
  it('installEditor registers the tap and Escape owners beside B5', async () => {
    await boot();
    expect(handle.services.extensions.ids()).toEqual(
      expect.arrayContaining(['text', TEXT_TAP_OWNER_ID, TEXT_ESCAPE_OWNER_ID]),
    );
    expect(errors).not.toHaveBeenCalled();
  });

  it.each([
    ['inside the grazing buffer (lifted after 30 ms)', 30],
    ['after the buffered release (lifted after 120 ms)', 120],
  ])('a quick tap %s places the box and selects nothing', async (_label, holdMs) => {
    const rig = await boot();
    const before = frameOf(rig);
    arm();
    expect(armed(rig)).toBe('move');
    tap(rig, 1_000, holdMs);
    at(3_000);
    await flush();
    expect(frameOf(rig)).not.toEqual(before);
    expect(armed(rig)).toBeNull();
    expect(kinds(rig)).not.toContain('tap1');
    expect(invokedIds(rig.invoke)).not.toContain('selection.selectAt');
    expect(errors).not.toHaveBeenCalled();
  });

  it('a long press neither opens the context menu nor places the box, and the handle stays armed', async () => {
    const rig = await boot();
    const before = frameOf(rig);
    arm();
    tap(rig, 1_000, 700);
    at(3_000);
    await flush();
    expect(kinds(rig)).not.toContain('longPress1');
    expect(rig.contextMenu).not.toHaveBeenCalled();
    expect(armed(rig)).toBe('move');
    expect(frameOf(rig)).toEqual(before);
    expect(errors).not.toHaveBeenCalled();
  });

  it('a 2-finger tap still runs its action; B5 cancels the placement and keeps the handle armed', async () => {
    const rig = await boot();
    // Not the default undo, which would take back the box itself.
    handle.services.prefs.accessor.setGesture('touch.tap2', 'test.tap2');
    const before = frameOf(rig);
    arm();
    at(1_000);
    fire(rig, 'pointerdown', { id: 1, ...TAP_AT });
    at(1_020);
    fire(rig, 'pointerdown', { id: 2, x: 480, y: 500 });
    at(1_100);
    fire(rig, 'pointerup', { id: 1, ...TAP_AT });
    at(1_120);
    fire(rig, 'pointerup', { id: 2, x: 480, y: 500 });
    at(3_000);
    await flush();
    expect(rig.customTap2).toHaveBeenCalledTimes(1);
    expect(rig.customTap2.mock.calls[0]?.[0]).toMatchObject({
      source: 'gesture',
      screen: 'editor',
    });
    expect(kinds(rig)).toContain('undo2');
    expect(armed(rig)).toBe('move');
    expect(frameOf(rig)).toEqual(before);
    expect(errors).not.toHaveBeenCalled();
  });

  it('a 1-finger drag scrolls, keeps the text box focused and the handle armed', async () => {
    const rig = await boot();
    const before = frameOf(rig);
    arm();
    // B5's editor holds focus while the handle is armed, so a blur from the scroll would show here.
    expect(textBoxFocused()).toBe(true);
    const focused = document.activeElement;
    at(1_000);
    fire(rig, 'pointerdown', { id: 1, ...TAP_AT });
    for (let step = 1; step <= 4; step += 1) {
      at(1_000 + step * 16);
      fire(rig, 'pointermove', { id: 1, x: TAP_AT.x, y: TAP_AT.y + step * 15 });
    }
    at(1_080);
    fire(rig, 'pointerup', { id: 1, x: TAP_AT.x, y: TAP_AT.y + 60 });
    at(3_000);
    await flush();
    expect(kinds(rig)).toContain('scroll1');
    expect(document.activeElement).toBe(focused);
    expect(armed(rig)).toBe('move');
    expect(frameOf(rig)).toEqual(before);
    expect(errors).not.toHaveBeenCalled();
  });

  it('in Draw mode the armed tap draws nothing and places the box; the next finger draws again', async () => {
    const rig = await boot();
    await handle.services.device.set('oneFingerMode', 'draw');
    const before = frameOf(rig);
    const ink = strokes(rig);
    arm();
    tap(rig, 1_000, 40);
    at(3_000);
    await flush();
    expect(frameOf(rig)).not.toEqual(before);
    expect(armed(rig)).toBeNull();
    expect(strokes(rig)).toBe(ink);
    // Disarmed: a finger drag is a ballpoint stroke again.
    at(4_000);
    fire(rig, 'pointerdown', { id: 1, x: 300, y: 600 });
    for (let step = 1; step <= 8; step += 1) {
      at(4_000 + step * 16);
      fire(rig, 'pointermove', { id: 1, x: 300 + step * 10, y: 600 });
    }
    at(4_200);
    fire(rig, 'pointerup', { id: 1, x: 380, y: 600 });
    await until(() => strokes(rig) === ink + 1);
    expect(errors).not.toHaveBeenCalled();
  });

  it('without an armed handle the same tap blurs the box and selects, and the same long press opens the context menu', async () => {
    const rig = await boot();
    expect(textBoxFocused()).toBe(true);
    tap(rig, 1_000, 30);
    at(1_500);
    await flush();
    expect(kinds(rig)).toContain('tap1');
    const selects = rig.invoke.mock.calls.filter(([id]) => id === 'selection.selectAt');
    expect(selects).toHaveLength(1);
    expect(selects[0]?.[1]).toMatchObject({ source: 'gesture', point: TAP_AT });
    // A touch outside blurs the box first (ADR-0006 §3); B5 then ends the edit and discards the empty box.
    expect(textBoxFocused()).toBe(false);
    expect(textControllerOf(rig.engine)?.editing()).toBeNull();
    expect(rig.ctx.pages.page(rig.pageId)?.item(rig.itemId)).toBeNull();
    tap(rig, 3_000, 700);
    at(4_000);
    await flush();
    expect(kinds(rig)).toContain('longPress1');
    expect(rig.contextMenu).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
  });
});

/**
 * The app keymap as `compose()` builds it (the entry's capture-phase window listeners and the matcher over the live
 * actions, without the app actions), standing in for `services.keymap`: the test services' keymap hands the Escape
 * owners `installEditor` registers on to it.
 */
async function appKeymap(): Promise<void> {
  const keymap = createLazyKeymap({
    target: window,
    doc: document,
    platform: 'apple',
    idle: () => () => undefined,
    load: () =>
      Promise.resolve((platform: KeymapPlatform) =>
        createKeyHandler({
          doc: document,
          actions: handle.services.actions,
          closeTopOverlay,
          screen: () => 'editor',
          platform,
          reportConflicts: false,
        }),
      ),
  });
  cleanups.push(() => {
    keymap.dispose();
  });
  vi.spyOn(handle.services.keymap, 'registerEscapeOwner').mockImplementation((owns) =>
    keymap.registerEscapeOwner(owns),
  );
  await keymap.whenLoaded();
}

/** Presses Escape on `target`; the keymap's window capture listener sees it first, as in the browser. */
function escapeOn(target: Element | null): void {
  if (target === null) throw new Error('no Escape target');
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
}

function editingBox(rig: Rig): boolean {
  return (textControllerOf(rig.engine)?.editing() ?? null) !== null;
}

function invokedIds(invoke: {
  readonly mock: { readonly calls: readonly unknown[][] };
}): unknown[] {
  return invoke.mock.calls.map(([id]) => id);
}

describe('[GEST-4][TXT-1] an armed B5 handle owns Escape (real engine, installEditor, app keymap)', () => {
  it('each engine registers one Escape owner that follows the armed handle, removed with the engine', async () => {
    const release = vi.fn();
    const register = vi
      .spyOn(handle.services.keymap, 'registerEscapeOwner')
      .mockImplementation(() => release);
    const rig = await boot();
    expect(register).toHaveBeenCalledTimes(1);
    const owns = register.mock.calls[0]?.[0];
    expect(owns?.()).toBe(false);
    arm();
    expect(owns?.()).toBe(true);
    await settle(rig.engine.destroy());
    engine = null;
    expect(release).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it('Escape on the armed grip disarms it and keeps the edit; the next Escape walks the chain and ends it', async () => {
    await appKeymap();
    const rig = await boot();
    const { invoke } = rig;
    const grip = moveGrip();
    grip.focus();
    arm();
    expect(armed(rig)).toBe('move');
    escapeOn(grip);
    await flush();
    expect(armed(rig)).toBeNull();
    expect(editingBox(rig)).toBe(true);
    expect(invokedIds(invoke)).not.toContain('text.stopEditing');

    escapeOn(grip);
    await flush();
    expect(invokedIds(invoke)).toContain('text.stopEditing');
    expect(editingBox(rig)).toBe(false);
    expect(errors).not.toHaveBeenCalled();
  });

  it('Escape in the box while the handle is armed disarms it through B5’s editor and keeps the box focused', async () => {
    await appKeymap();
    const rig = await boot();
    const { invoke } = rig;
    arm();
    expect(armed(rig)).toBe('move');
    expect(textBoxFocused()).toBe(true);
    escapeOn(document.activeElement);
    await flush();
    expect(armed(rig)).toBeNull();
    expect(textBoxFocused()).toBe(true);
    expect(editingBox(rig)).toBe(true);
    expect(invokedIds(invoke)).not.toContain('text.stopEditing');
    expect(errors).not.toHaveBeenCalled();
  });
});
