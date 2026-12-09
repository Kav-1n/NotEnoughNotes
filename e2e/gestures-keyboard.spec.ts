import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { insertBoxAt, selectTextTool } from './support/text.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';

// B12 keyboard and Pencil E2E (GEST-4, GEST-2, HIST-1, TXT-1): the keymap (PRD §6.3 shortcuts, the editable and
// native-undo rules, the Escape chain, Space-held panning), the `Gestures & shortcuts` overlay, the Library chords,
// and Apple Pencil double-tap and squeeze through the e2e bridge emitters. The command key is read from the
// keymap at run time: ⌘ where the browser reports an Apple platform, Ctrl elsewhere.

type ModKey = 'Meta' | 'Control';

interface Point {
  readonly x: number;
  readonly y: number;
}

interface ActionCtx {
  readonly source: string;
  readonly point?: Point;
}

interface Invocation {
  readonly id: string;
  readonly source: string;
  readonly point: Point | null;
}

interface KeyRecord {
  readonly key: string;
  readonly prevented: boolean;
}

/** One message the live region spoke, with its `performance.now()` time. */
interface LiveEntry {
  readonly text: string;
  readonly t: number;
}

interface PencilEventInit {
  readonly preferredAction: string;
  readonly hoverPose?: {
    readonly x: number;
    readonly y: number;
    readonly altitude: number;
    readonly azimuth: number;
    readonly roll: number;
    readonly zOffset: number;
  };
}

interface NenHooks {
  readonly services: {
    readonly services: {
      readonly actions: {
        invoke: (id: string, ctx: ActionCtx, args?: unknown) => Promise<boolean>;
      };
      readonly prefs: {
        readonly accessor: { set: (key: string, value: unknown) => void };
      };
      readonly device: {
        get: (key: string) => unknown;
        set: (key: string, value: unknown) => Promise<void>;
      };
      readonly keymap: {
        readonly platform: 'apple' | 'other';
        whenLoaded: () => Promise<unknown>;
      };
    };
  };
  readonly bridge: {
    emitPencilTap: (event: PencilEventInit) => void;
    emitPencilSqueeze: (event: PencilEventInit & { readonly phase: string }) => void;
    setEdgeDeferral: (edges: string) => void;
  };
  readonly editor: {
    snapshot: (topic: string) => unknown;
  };
}

interface SpyWindow {
  readonly __nen: NenHooks;
  __b12Invoked?: Invocation[];
  __b12Keys?: KeyRecord[];
  __b12Edges?: string[];
  __t11cLive?: LiveEntry[];
  __t11cLastInput?: number;
  addEventListener: (
    type: 'keydown',
    listener: (event: { readonly key: string; readonly defaultPrevented: boolean }) => void,
  ) => void;
}

interface ScratchInput {
  readonly style: { position: string; top: string; left: string };
  setAttribute: (name: string, value: string) => void;
  remove: () => void;
}

interface ScratchDocument {
  createElement: (tag: 'input') => ScratchInput;
  querySelector: (selector: string) => ScratchInput | null;
  readonly body: { append: (node: ScratchInput) => void };
}

/** The full touch projects; `@layout` bodies run only on the layout matrix (B5 convention). */
const FULL = ['webkit-landscape', 'webkit-portrait', 'chromium-landscape'];

/** The Pencil's hover pose angles; only `x` and `y` (client px) reach the action context. */
const HOVER = { altitude: 0.9, azimuth: 0.4, roll: 0, zOffset: 0.6 } as const;

/** B13's shortcuts tip (`onboarding.tipShortcuts`), queued by the session's first hardware keypress. */
const SHORTCUTS_TIP = 'Tip: Press ⌘/ anytime for keyboard shortcuts';

/**
 * Mirrors `TIP_QUIET_MS` in `src/app/onboarding/tips.ts` (T11c): a tip shows only once the live region has been quiet
 * this long. Specs cannot import `tips.ts`: its `@/ui/a11y` import pulls in CSS.
 */
const TIP_QUIET_MS = 1_500;

/**
 * How much less than `TIP_QUIET_MS` the logged gap before the tip may be. The wait starts when `announce()` runs, but
 * the log stamps a message when React commits it to the region, a render later; without the wait the tip lands tens
 * of milliseconds after the action's message.
 */
const TIP_GAP_TOLERANCE_MS = 250;

function canvas(page: Page): Locator {
  return page.locator('.viewport');
}

function overlay(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Gestures & shortcuts' });
}

/** Loads the lazy keymap and returns the platform's command key. */
async function keymapMod(page: Page): Promise<ModKey> {
  return page.evaluate(async () => {
    const keymap = (globalThis as unknown as SpyWindow).__nen.services.services.keymap;
    await keymap.whenLoaded();
    return keymap.platform === 'apple' ? 'Meta' : 'Control';
  });
}

/** Logs every keydown's key and final `defaultPrevented` from a bubble-phase window listener (it runs last). */
async function logKeys(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as SpyWindow;
    const log: KeyRecord[] = [];
    g.__b12Keys = log;
    g.addEventListener('keydown', (event) => {
      log.push({ key: event.key, prevented: event.defaultPrevented });
    });
  });
}

async function lastKey(page: Page): Promise<KeyRecord | null> {
  return page.evaluate(() => (globalThis as unknown as SpyWindow).__b12Keys?.at(-1) ?? null);
}

/** Logs every `actions.invoke` (id, source, client point) from here on; `invocations` reads the log. */
async function spyActions(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = globalThis as unknown as SpyWindow;
    const actions = g.__nen.services.services.actions;
    const log: Invocation[] = [];
    g.__b12Invoked = log;
    const invoke = actions.invoke;
    actions.invoke = (id, ctx, args) => {
      log.push({ id, source: ctx.source, point: ctx.point ?? null });
      return invoke.call(actions, id, ctx, args);
    };
  });
}

async function invocations(page: Page): Promise<Invocation[]> {
  return page.evaluate(() => [...((globalThis as unknown as SpyWindow).__b12Invoked ?? [])]);
}

async function invokedIds(page: Page): Promise<string[]> {
  return (await invocations(page)).map((c) => c.id);
}

async function clearInvocations(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as unknown as SpyWindow).__b12Invoked?.splice(0);
  });
}

async function setDevice(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    async ([k, v]) => {
      await (globalThis as unknown as SpyWindow).__nen.services.services.device.set(k, v);
    },
    [key, value] as const,
  );
}

async function setPencilPrefs(page: Page, doubleTap: string, squeeze: string): Promise<void> {
  await page.evaluate(
    ([d, s]) => {
      (globalThis as unknown as SpyWindow).__nen.services.services.prefs.accessor.set('pencil', {
        doubleTap: d,
        squeeze: s,
      });
    },
    [doubleTap, squeeze] as const,
  );
}

async function topPt(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (
        (globalThis as unknown as SpyWindow).__nen.editor.snapshot('viewport') as {
          readonly topPt: number;
        }
      ).topPt,
  );
}

/** A horizontal pen line at `y` (relative to the canvas), drawn in real time over about 64 ms. */
async function penLine(page: Page, y: number, x0 = 200, x1 = 420): Promise<void> {
  const points: PenStrokePoint[] = [];
  for (let i = 0; i <= 8; i++) points.push({ x: x0 + ((x1 - x0) * i) / 8, y, delayMs: i ? 8 : 0 });
  await drawPenStroke(page, canvas(page), points);
}

/**
 * From here on, logs every message the app's live region speaks with its time (the text changes even when a message
 * repeats; B10's `recordAnnouncements` pattern), and the time of the last key or pointer input.
 */
async function recordLive(page: Page): Promise<void> {
  await page.evaluate(() => {
    interface TextNode {
      readonly textContent: string | null;
    }
    interface Dom {
      readonly document: { querySelector(selector: string): TextNode | null };
      readonly MutationObserver: new (callback: () => void) => {
        observe(target: TextNode, options: object): void;
      };
      readonly performance: { now(): number };
      addEventListener(type: string, listener: () => void, options: object): void;
    }
    const g = globalThis as unknown as Dom & SpyWindow;
    const region = g.document.querySelector('[data-testid="nen-live-region"]');
    if (!region) throw new Error('No live region');
    const log: LiveEntry[] = [];
    g.__t11cLive = log;
    g.__t11cLastInput = g.performance.now();
    let last = region.textContent ?? '';
    new g.MutationObserver(() => {
      const raw = region.textContent ?? '';
      if (raw === last) return;
      last = raw;
      const text = raw.replace(/\u200B/g, '').trim();
      if (text.length > 0) log.push({ text, t: g.performance.now() });
    }).observe(region, { childList: true, characterData: true, subtree: true });
    const onInput = (): void => {
      g.__t11cLastInput = g.performance.now();
    };
    for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup']) {
      g.addEventListener(type, onInput, { capture: true, passive: true });
    }
  });
}

async function liveLog(page: Page): Promise<LiveEntry[]> {
  return page.evaluate(() => [...((globalThis as unknown as SpyWindow).__t11cLive ?? [])]);
}

async function liveTexts(page: Page): Promise<string[]> {
  return (await liveLog(page)).map((entry) => entry.text);
}

async function tipsShown(page: Page): Promise<unknown> {
  return page.evaluate(() =>
    (globalThis as unknown as SpyWindow).__nen.services.services.device.get('tips.shown'),
  );
}

/**
 * Waits until the live region and the input have both been quiet for `TIP_QUIET_MS` plus a second (room for the idle
 * gate and a save), then checks that the shortcuts tip never spoke and is not on screen (T11c: opening the overlay
 * counts as learning it).
 */
async function expectNoShortcutsTip(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const g = globalThis as unknown as SpyWindow & {
            readonly performance: { now(): number };
          };
          const lastMessage = g.__t11cLive?.at(-1)?.t ?? 0;
          return g.performance.now() - Math.max(lastMessage, g.__t11cLastInput ?? 0);
        }),
      { intervals: [250] },
    )
    .toBeGreaterThan(TIP_QUIET_MS + 1_000);
  expect(await liveTexts(page)).not.toContain(SHORTCUTS_TIP);
  expect(await page.getByTestId('nen-toast-pill').filter({ hasText: SHORTCUTS_TIP }).count()).toBe(
    0,
  );
  expect(await tipsShown(page)).toContain('tipShortcuts');
}

test('[GEST-4][HIST-1] ⌘Z undoes and ⇧⌘Z redoes on the canvas; a native text field keeps its own undo', async ({
  page,
}) => {
  await openEditor(page);
  const mod = await keymapMod(page);
  await logKeys(page);
  await spyActions(page);
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
  // Tips stay on (T11c). This ⌘Z is the first hardware keypress, so it queues B13's shortcuts tip, whose toast speaks
  // through the same single live region as Undo. The log records every message, so a later one cannot hide an earlier.
  await recordLive(page);

  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => strokeCount(page)).toBe(0);
  await expect.poll(() => liveTexts(page)).toContain('Undid stroke');
  expect(await lastKey(page)).toEqual({ key: 'z', prevented: true });

  await page.keyboard.press(`${mod}+Shift+z`);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await expect.poll(() => liveTexts(page)).toContain('Redid stroke');
  expect((await lastKey(page))?.prevented).toBe(true);
  const history = (await invocations(page)).filter((c) => c.id.startsWith('history.'));
  expect(history.map((c) => [c.id, c.source])).toEqual([
    ['history.undo', 'keyboard'],
    ['history.redo', 'keyboard'],
  ]);

  // The tip waits for the region to be quiet for TIP_QUIET_MS: Undo speaks first, and the tip never lands right on
  // top of the message before it.
  await expect.poll(() => liveTexts(page)).toContain(SHORTCUTS_TIP);
  const live = await liveLog(page);
  const texts = live.map((entry) => entry.text);
  expect(texts[0]).toBe('Undid stroke');
  expect(texts.filter((text) => text === SHORTCUTS_TIP)).toHaveLength(1);
  const tipIndex = texts.indexOf(SHORTCUTS_TIP);
  const tip = live[tipIndex];
  const before = live[tipIndex - 1];
  if (!tip || !before) throw new Error(`No message before the tip: ${JSON.stringify(texts)}`);
  const gap = tip.t - before.t;
  test.info().annotations.push({
    type: 'T11c tip gap',
    description: `${String(Math.round(gap))} ms after "${before.text}" (${JSON.stringify(texts)})`,
  });
  expect(gap).toBeGreaterThanOrEqual(TIP_QUIET_MS - TIP_GAP_TOLERANCE_MS);

  // A native text field keeps ⌘Z: the keymap neither runs canvas Undo nor cancels the key (rule 4).
  await page.evaluate(() => {
    const doc = (globalThis as unknown as { document: ScratchDocument }).document;
    const input = doc.createElement('input');
    input.setAttribute('aria-label', 'Scratch field');
    input.setAttribute('data-b12-scratch', '');
    input.style.position = 'fixed';
    input.style.top = '8px';
    input.style.left = '8px';
    doc.body.append(input);
  });
  const field = page.getByRole('textbox', { name: 'Scratch field' });
  await field.focus();
  await page.keyboard.type('abc');
  await clearInvocations(page);
  await page.keyboard.press(`${mod}+z`);
  await page.waitForTimeout(300);
  expect(await lastKey(page)).toEqual({ key: 'z', prevented: false });
  expect(await strokeCount(page)).toBe(1);
  expect(await invokedIds(page)).not.toContain('history.undo');
  await page.evaluate(() => {
    (globalThis as unknown as { document: ScratchDocument }).document
      .querySelector('[data-b12-scratch]')
      ?.remove();
  });
});

test('[GEST-4] ⌘/ opens Gestures & shortcuts on the Keyboard tab; it filters, shows the Touch & Pencil tab live, and Escape closes it back to the invoker', async ({
  page,
}) => {
  await openEditor(page);
  const mod = await keymapMod(page);
  await logKeys(page);
  const back = page.getByRole('button', { name: 'Back to Library', exact: true });
  await back.focus();

  await page.keyboard.press(`${mod}+Slash`);
  const dialog = overlay(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  const keyboardTab = dialog.getByRole('tab', { name: 'Keyboard' });
  await expect(keyboardTab).toHaveAttribute('aria-selected', 'true');
  await expect(keyboardTab).toBeFocused();
  await expect(dialog.locator('li[data-shortcut-id="history.undo"]')).toContainText(
    mod === 'Meta' ? '⌘Z' : 'Ctrl+Z',
  );
  await expect(dialog.locator('li[data-shortcut-id="help.shortcuts"]')).toContainText(
    mod === 'Meta' ? '⌘/' : 'Ctrl+/',
  );

  const filter = dialog.getByRole('searchbox', { name: 'Filter keyboard shortcuts' });
  await filter.fill('redo');
  await expect(dialog.locator('li[data-shortcut-id="history.redo"]')).toBeVisible();
  await expect(dialog.locator('li[data-shortcut-id="desc.clipboard"]')).toHaveCount(0);
  await filter.fill('zzzz');
  await expect(
    dialog.getByText('No shortcuts match “zzzz”', { exact: true }).first(),
  ).toBeVisible();
  await expect(dialog.getByTestId('shortcut-grid')).toHaveCount(0);
  await filter.fill('');
  await expect(dialog.getByTestId('shortcut-grid')).toBeVisible();

  await dialog.getByRole('tab', { name: 'Touch & Pencil' }).click();
  await expect(dialog.getByRole('tab', { name: 'Touch & Pencil' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog.getByTestId('gesture-grid')).toBeVisible();
  await expect(dialog.locator('li[data-gesture-id="touch.tap2"]')).toContainText('Undo');
  const drag1 = dialog.locator('li[data-gesture-id="touch.drag1"]');
  await expect(drag1).not.toHaveAttribute('data-off', 'true');
  // Rows follow the settings live while the overlay is open.
  await setDevice(page, 'oneFingerMode', 'nothing');
  await expect(drag1).toHaveAttribute('data-off', 'true');
  await setDevice(page, 'oneFingerMode', 'scroll');
  await expect(drag1).not.toHaveAttribute('data-off', 'true');

  // Escape closes the overlay first (and is cancelled), then focus returns to the invoker.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await lastKey(page)).toEqual({ key: 'Escape', prevented: true });
  await expect(back).toBeFocused();
  // With nothing left to close, Escape is left to the page.
  await page.keyboard.press('Escape');
  expect(await lastKey(page)).toEqual({ key: 'Escape', prevented: false });

  // ⌘/ toggles: a second press closes it, and Done closes it too.
  await page.keyboard.press(`${mod}+Slash`);
  await expect(dialog).toBeVisible();
  await page.keyboard.press(`${mod}+Slash`);
  await expect(dialog).toHaveCount(0);
  await expect(back).toBeFocused();
  await page.keyboard.press(`${mod}+Slash`);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
});

test('[GEST-4][TXT-1] Escape ends text editing before anything else, then is left to the page', async ({
  page,
}) => {
  await openEditor(page);
  await keymapMod(page);
  await selectTextTool(page);
  await insertBoxAt(page, 160, 200);
  await page.keyboard.type('Escape me');
  await logKeys(page);
  await spyActions(page);

  await page.keyboard.press('Escape');
  await expect(page.locator('.text-layer [contenteditable="true"]')).toHaveCount(0);
  await expect(page.locator('.text-layer [data-item-id]')).toHaveCount(1);
  expect(await lastKey(page)).toEqual({ key: 'Escape', prevented: true });
  expect((await invocations(page)).map((c) => [c.id, c.source])).toEqual([
    ['text.stopEditing', 'keyboard'],
  ]);

  await clearInvocations(page);
  await page.keyboard.press('Escape');
  expect(await lastKey(page)).toEqual({ key: 'Escape', prevented: false });
  expect(await invokedIds(page)).toEqual([]);
});

test('[GEST-4] holding Space pans with the pen and mouse instead of drawing', async ({ page }) => {
  await openEditor(page, 3);
  await keymapMod(page);
  await spyActions(page);
  await page.getByRole('main', { name: 'Notebook canvas' }).focus();
  const top0 = await topPt(page);

  await page.keyboard.down('Space');
  const drag: PenStrokePoint[] = [];
  for (let i = 0; i <= 8; i++) drag.push({ x: 500, y: 600 - (300 * i) / 8, delayMs: i ? 8 : 0 });
  await drawPenStroke(page, canvas(page), drag);
  await expect.poll(() => topPt(page)).toBeGreaterThan(top0 + 50);
  await page.keyboard.up('Space');
  expect(await strokeCount(page)).toBe(0);
  const pan = (await invocations(page)).filter((c) => c.id === 'view.panHold');
  expect(pan.map((c) => c.source)).toEqual(['keyboard', 'keyboard']);

  // Released, the pen draws again.
  await penLine(page, 300);
  await expect.poll(() => strokeCount(page)).toBe(1);
});

test('[GEST-4] in the Library ⌘F focuses search, ⌘\\ toggles the sidebar and ⌘N starts a note, but not while typing', async ({
  page,
}) => {
  await page.goto('./');
  await waitForAppReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const mod = await keymapMod(page);

  await page.keyboard.press(`${mod}+f`);
  const search = page.getByRole('searchbox', { name: 'Search notebooks' });
  await expect(search).toBeFocused();
  // ⌘N is not an editable-safe chord: typing in search keeps it.
  await page.keyboard.press(`${mod}+n`);
  await page.waitForTimeout(300);
  await expect(page.locator('.viewport')).toHaveCount(0);
  expect(page.url()).not.toContain('#/n/');
  await search.blur();

  const close = page.getByRole('button', { name: 'Close sidebar' });
  if (await close.isVisible()) {
    // Pinned sidebar: ⌘\ collapses and restores it.
    await page.keyboard.press(`${mod}+Backslash`);
    await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible();
    await page.keyboard.press(`${mod}+Backslash`);
    await expect(close).toBeVisible();
  } else {
    // Overlay sidebar: ⌘\ opens and closes the navigation drawer.
    const drawer = page.getByRole('dialog', { name: 'Library navigation' });
    await page.keyboard.press(`${mod}+Backslash`);
    await expect(drawer).toBeVisible();
    await page.keyboard.press(`${mod}+Backslash`);
    await expect(drawer).toHaveCount(0);
  }

  await page.keyboard.press(`${mod}+n`);
  await expect(page.locator('.viewport')).toBeVisible();
  expect(page.url()).toContain('#/n/');
});

test('[GEST-2] Pencil double-tap and squeeze run the system or chosen action at the hover point', async ({
  page,
}) => {
  await openEditor(page);
  await spyActions(page);
  const tap = async (preferredAction: string): Promise<void> => {
    await page.evaluate(
      ([action, pose]) => {
        (globalThis as unknown as SpyWindow).__nen.bridge.emitPencilTap({
          preferredAction: action,
          hoverPose: pose,
        });
      },
      [preferredAction, { x: 400, y: 300, ...HOVER }] as const,
    );
  };
  const squeeze = async (preferredAction: string, phase: string): Promise<void> => {
    await page.evaluate(
      ([action, p, pose]) => {
        (globalThis as unknown as SpyWindow).__nen.bridge.emitPencilSqueeze({
          preferredAction: action,
          phase: p,
          hoverPose: pose,
        });
      },
      [preferredAction, phase, { x: 420, y: 320, ...HOVER }] as const,
    );
  };

  // 'system' (the default) follows the preferred action the system reports.
  await tap('switchEraser');
  await expect
    .poll(() => invocations(page))
    .toEqual([{ id: 'tool.toggleEraser', source: 'pencil', point: { x: 400, y: 300 } }]);
  await clearInvocations(page);
  await squeeze('showContextualPalette', 'began');
  await squeeze('showContextualPalette', 'changed');
  await squeeze('showContextualPalette', 'ended');
  await expect
    .poll(() => invocations(page))
    .toEqual([{ id: 'palette.radial', source: 'pencil', point: { x: 420, y: 320 } }]);

  // A chosen action overrides the system one.
  await setPencilPrefs(page, 'colorPalette', 'previousTool');
  await clearInvocations(page);
  await tap('switchEraser');
  await squeeze('showContextualPalette', 'began');
  await expect.poll(() => invokedIds(page)).toEqual(['palette.colors', 'tool.previous']);

  // Off runs nothing.
  await setPencilPrefs(page, 'off', 'off');
  await clearInvocations(page);
  await tap('switchEraser');
  await squeeze('showContextualPalette', 'began');
  await page.waitForTimeout(200);
  expect(await invocations(page)).toEqual([]);
});

test('[GEST-2] the edge-protection setting reaches the bridge as edge deferral', async ({
  page,
}) => {
  await openEditor(page);
  await page.evaluate(() => {
    const g = globalThis as unknown as SpyWindow;
    const bridge = g.__nen.bridge;
    const log: string[] = [];
    g.__b12Edges = log;
    const inner = bridge.setEdgeDeferral;
    bridge.setEdgeDeferral = (edges) => {
      log.push(edges);
      inner.call(bridge, edges);
    };
  });
  const edges = (): Promise<string[]> =>
    page.evaluate(() => [...((globalThis as unknown as SpyWindow).__b12Edges ?? [])]);

  await setDevice(page, 'edgeProtection', 'all');
  await expect.poll(edges).toContain('all');
  await setDevice(page, 'edgeProtection', 'none');
  await expect.poll(async () => (await edges()).at(-1)).toBe('none');
  await setDevice(page, 'edgeProtection', 'bottom');
  await expect.poll(async () => (await edges()).at(-1)).toBe('bottom');
});

test('[GEST-4] the shortcut overlay passes axe on both tabs in light and dark', async ({
  page,
}, testInfo) => {
  await openEditor(page);
  // Tips stay on (T11c): this ⌘/ is the first hardware keypress, and opening the overlay counts as learning the
  // shortcuts tip, so its toast (outside any landmark, axe `region`) never shows over the overlay it advertises.
  const mod = await keymapMod(page);
  await recordLive(page);
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    await settleTransitions(page);
    await page.keyboard.press(`${mod}+Slash`);
    const dialog = overlay(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('tab', { name: 'Keyboard' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, `shortcuts-keyboard-${scheme}`);

    await dialog.getByRole('tab', { name: 'Touch & Pencil' }).click();
    await expect(dialog.getByTestId('gesture-grid')).toBeVisible();
    await settleTransitions(page);
    await expectNoAxeViolations(page);
    await shot(page, testInfo, `shortcuts-touch-${scheme}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await expectNoShortcutsTip(page);
});

// The layout projects (@layout) run only tagged specs: same checks, once per layout project.
test('[GEST-4] @layout the shortcut overlay fits the layout matrix and passes R10 and axe', async ({
  page,
}, testInfo) => {
  test.skip(FULL.includes(testInfo.project.name), 'full projects run the untagged spec');
  await openEditor(page);
  // As in the untagged test, tips stay on: opening the overlay with ⌘/ counts as learning the shortcuts tip (T11c).
  const mod = await keymapMod(page);
  await recordLive(page);
  await page.keyboard.press(`${mod}+Slash`);
  const dialog = overlay(page);
  await expect(dialog).toBeVisible();
  await settleTransitions(page);
  const size = page.viewportSize();
  const box = await dialog.boundingBox();
  if (!size || !box) throw new Error('no dialog box');
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 0.5);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'shortcuts-keyboard');

  await dialog.getByRole('tab', { name: 'Touch & Pencil' }).click();
  await expect(dialog.getByTestId('gesture-grid')).toBeVisible();
  await settleTransitions(page);
  await expectGeometryPass(page);
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'shortcuts-touch');

  // The panel takes keyboard focus; where it overflows (the 320 pt slim layout) PageDown scrolls it.
  interface ScrollBox {
    readonly scrollHeight: number;
    readonly clientHeight: number;
    readonly scrollTop: number;
  }
  const panel = dialog.getByRole('tabpanel');
  await panel.focus();
  await expect(panel).toBeFocused();
  const overflows = await panel.evaluate((el: unknown): boolean => {
    const box = el as ScrollBox;
    return box.scrollHeight > box.clientHeight + 1;
  });
  if (size.width <= 320) expect(overflows).toBe(true);
  if (overflows) {
    await page.keyboard.press('PageDown');
    await expect
      .poll(() => panel.evaluate((el: unknown): number => (el as ScrollBox).scrollTop))
      .toBeGreaterThan(0);
  }
  await expectNoShortcutsTip(page);
});
