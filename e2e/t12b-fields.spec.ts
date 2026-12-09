import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { en } from '../src/ui/strings/en.ts';
import { createFolder, settleAnimations } from './support/library.ts';
import { setColorScheme, settleTransitions } from './support/media.ts';
import { expect, test, waitForAppReady, type Locator, type Page } from './support/test.ts';

/**
 * T12b (2026-12-09), Library sheet and field polish, on a real boot:
 * 1. the New notebook sheet opens with the default template chip checked;
 * 2. a focused text field shows one ring, the field box's, and never a second, square one on the input, in light and
 *    dark, standard and high contrast (`prefers-contrast: more` and `data-contrast='more'`) and forced colours;
 * 3. a search hint too long for its field ends with an ellipsis, and a long typed query still scrolls to the caret;
 *    and the search hint fits every search field with no cut, at six iPad sizes (the engines clip a focused field's
 *    hint instead of drawing its ellipsis, so a hint must fit its narrowest field);
 * 4. a folder holding one notebook reads "1 notebook".
 *
 * `T12B_SHOTS=<label>` (letters, digits, '-' or '_') turns on the shots test, which writes `.shots/T12b/<label>/` and
 * asserts nothing about the fixes, so the same file also captures the before shots against an older build. With it
 * set, the focus test also writes its measurements there (`focus-<project>.json`) before it asserts.
 */

const SPEC_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SPEC_DIR, '..');

const SEARCH_LABEL = 'Search notebooks';
/** The catalogue's hint. The fields are found by their label, never by this text. */
const SEARCH_HINT = en['library.searchPlaceholder'];
/** Wider than every search field from 320 to 1366 px, so it always overflows. */
const LONG_QUERY =
  'Organic chemistry lecture notes from the second week of the fall semester, with reaction ' +
  'mechanisms, stereochemistry, worked examples and the problem set due before the midterm review';
/** WCAG 2.2 SC 1.4.11: a focus indicator needs 3:1 against the colours next to it. */
const MIN_RING_CONTRAST = 3;
/** The six iPad sizes the hint's room was measured at: the pinned sidebar's field, then the drawer's. */
const HINT_SIZES = [
  { width: 1180, height: 820 },
  { width: 1024, height: 768 },
  { width: 1366, height: 1024 },
  { width: 820, height: 1180 },
  { width: 507, height: 1180 },
  { width: 320, height: 800 },
] as const;

type Rgb = readonly [number, number, number];
type Scheme = 'light' | 'dark';
type ContrastMode = 'standard' | 'data-contrast' | 'prefers-contrast';

interface SeedHooks {
  readonly __nen: {
    readonly services: {
      readonly services: {
        readonly docStore: { flush(): Promise<void> };
        readonly library: {
          readonly doc: { transact(fn: () => void, origin: string): void };
          readonly accessor: {
            readonly notebooks: { create(input: object, origin: string): { readonly id: string } };
          };
        };
      };
    };
  };
}

interface RootLike {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** Computed focus styles of a focused field: the input, its `.fieldBox`, and the colours around the ring. */
interface FocusProbe {
  readonly focusVisible: boolean;
  readonly inputOutlineStyle: string;
  readonly inputOutlineWidth: number;
  readonly inputBoxShadow: string;
  readonly boxBorderColor: Rgb;
  readonly boxBorderWidth: number;
  readonly boxOutlineStyle: string;
  readonly boxOutlineWidth: number;
  readonly boxOutlineColor: Rgb;
  readonly boxBoxShadow: string;
  readonly focusRing: Rgb;
  readonly focusRingHc: Rgb;
  readonly glassHcBorder: Rgb;
  /** The box's own fill, composited over what is behind it. */
  readonly inside: Rgb;
  /** What sits around the box: every ancestor background from the root down, composited. */
  readonly outside: Rgb;
  /** The box-shadow halo composited over `outside`, or null when the box has no box-shadow. */
  readonly halo: Rgb | null;
}

interface HintProbe {
  readonly placeholder: string;
  readonly textOverflow: string;
  readonly placeholderTextOverflow: string;
  /** Width of the hint in the input's font, and the width the input gives its text. */
  readonly hintWidth: number;
  readonly textBoxWidth: number;
}

/** The search hint in the input's own font against the room the field gives its text. */
interface HintFit {
  readonly placeholder: string;
  readonly font: string;
  readonly focused: boolean;
  readonly clientWidth: number;
  readonly padding: number;
  /** What the field keeps beside its text: the native search button's reserved space. */
  readonly searchButton: number;
  /** The client width less the padding and the search button: the width the hint is drawn in. */
  readonly textRoom: number;
  readonly hintWidth: number;
  /** The engine's own check: laid out as the field's value, the hint is wider than the field. */
  readonly overflowsAsValue: boolean;
}

function shotLabel(): string | null {
  const raw = process.env.T12B_SHOTS?.trim();
  if (!raw) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) {
    throw new Error(`Invalid T12B_SHOTS="${raw}": use only letters, digits, '-' or '_'.`);
  }
  return raw;
}

function shotDir(label: string): string {
  const dir = path.join(ROOT_DIR, '.shots', 'T12b', label);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function luminance(rgb: Rgb): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function sameColour(a: Rgb, b: Rgb): boolean {
  return a.every((channel, i) => Math.abs(channel - (b[i] ?? -99)) <= 1);
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto('./#/');
  await waitForAppReady(page);
  await settleTransitions(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function openNewNotebookSheet(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New notebook' }).click();
  const sheet = page.getByRole('dialog', { name: 'New notebook' });
  await expect(sheet).toBeVisible();
  await settleAnimations(page);
  return sheet;
}

/** The search field outside the drawer: the pinned sidebar's at wide widths, the main column's otherwise. */
function visibleSearch(page: Page): Locator {
  return page.getByRole('searchbox', { name: SEARCH_LABEL }).filter({ visible: true }).first();
}

function folderCardCount(page: Page, name: string): Locator {
  return page
    .getByRole('main')
    .locator('a')
    .filter({ has: page.locator('strong', { hasText: name }) })
    .locator('small');
}

async function seedNotebooks(
  page: Page,
  entries: readonly {
    readonly title: string;
    readonly folder: string | null;
    readonly cover?: string;
  }[],
): Promise<void> {
  await page.evaluate(async (list) => {
    const { services } = (globalThis as unknown as SeedHooks).__nen.services;
    services.library.doc.transact(() => {
      for (const entry of list) {
        services.library.accessor.notebooks.create(
          {
            title: entry.title,
            folder: entry.folder,
            starred: false,
            pageCount: 1,
            tags: [],
            cover:
              entry.cover === undefined ? { kind: 'page1' } : { kind: 'palette', id: entry.cover },
          },
          'local',
        );
      }
    }, 'local');
    await services.docStore.flush();
  }, entries);
}

async function setContrastMode(page: Page, mode: ContrastMode): Promise<void> {
  await page.emulateMedia({ contrast: mode === 'prefers-contrast' ? 'more' : 'no-preference' });
  await page.evaluate((on) => {
    const root = (globalThis as unknown as { document: { documentElement: RootLike } }).document
      .documentElement;
    if (on) {
      root.setAttribute('data-contrast', 'more');
    } else {
      root.removeAttribute('data-contrast');
    }
  }, mode === 'data-contrast');
  await settleTransitions(page);
}

async function probeFocus(page: Page, input: Locator): Promise<FocusProbe> {
  await input.focus();
  await settleTransitions(page);
  return input.evaluate((el) => {
    interface StyleLike {
      getPropertyValue(name: string): string;
    }
    interface ElLike {
      readonly parentElement: ElLike | null;
      matches(selector: string): boolean;
    }
    interface CtxLike {
      fillStyle: string;
      clearRect(x: number, y: number, w: number, h: number): void;
      fillRect(x: number, y: number, w: number, h: number): void;
      getImageData(
        x: number,
        y: number,
        w: number,
        h: number,
      ): { readonly data: ArrayLike<number> };
    }
    const g = globalThis as unknown as {
      readonly document: {
        createElement(tag: 'canvas'): {
          width: number;
          height: number;
          getContext(kind: '2d', options: { willReadFrequently: boolean }): CtxLike | null;
        };
      };
      getComputedStyle(target: ElLike): StyleLike;
    };
    const field = el as unknown as ElLike;
    const box = field.parentElement;
    if (box === null) {
      throw new Error('The input has no field box.');
    }
    const canvas = g.document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx === null) {
      throw new Error('No 2D canvas context.');
    }
    // Paints the layers bottom-up on one pixel: the canvas parses any colour syntax the engine does and composites.
    const paint = (layers: readonly string[]): [number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 1, 1);
      for (const layer of layers) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0)';
        ctx.fillStyle = layer;
        ctx.fillRect(0, 0, 1, 1);
      }
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
    };
    const ancestors: ElLike[] = [];
    for (let node = box.parentElement; node !== null; node = node.parentElement) {
      ancestors.unshift(node);
    }
    const outsideLayers = ancestors.map((node) =>
      g.getComputedStyle(node).getPropertyValue('background-color'),
    );
    const inputStyle = g.getComputedStyle(field);
    const boxStyle = g.getComputedStyle(box);
    const boxShadow = boxStyle.getPropertyValue('box-shadow');
    const haloColour = /(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/i.exec(boxShadow)?.[1];
    return {
      focusVisible: field.matches(':focus-visible'),
      inputOutlineStyle: inputStyle.getPropertyValue('outline-style'),
      inputOutlineWidth: Number.parseFloat(inputStyle.getPropertyValue('outline-width')) || 0,
      inputBoxShadow: inputStyle.getPropertyValue('box-shadow'),
      boxBorderColor: paint([boxStyle.getPropertyValue('border-top-color')]),
      boxBorderWidth: Number.parseFloat(boxStyle.getPropertyValue('border-top-width')) || 0,
      boxOutlineStyle: boxStyle.getPropertyValue('outline-style'),
      boxOutlineWidth: Number.parseFloat(boxStyle.getPropertyValue('outline-width')) || 0,
      boxOutlineColor: paint([boxStyle.getPropertyValue('outline-color')]),
      boxBoxShadow: boxShadow,
      focusRing: paint([boxStyle.getPropertyValue('--focus-ring').trim()]),
      focusRingHc: paint([boxStyle.getPropertyValue('--focus-ring-hc').trim()]),
      glassHcBorder: paint([boxStyle.getPropertyValue('--glass-hc-border').trim()]),
      inside: paint([...outsideLayers, boxStyle.getPropertyValue('background-color')]),
      outside: paint(outsideLayers),
      halo:
        boxShadow === 'none' || haloColour === undefined
          ? null
          : paint([...outsideLayers, haloColour]),
    };
  });
}

async function probeHint(input: Locator): Promise<HintProbe> {
  return input.evaluate((el) => {
    interface StyleLike {
      getPropertyValue(name: string): string;
    }
    interface InputLike {
      readonly placeholder: string;
      readonly clientWidth: number;
    }
    const g = globalThis as unknown as {
      readonly document: {
        createElement(tag: 'canvas'): {
          getContext(
            kind: '2d',
          ): { font: string; measureText(text: string): { width: number } } | null;
        };
      };
      getComputedStyle(target: InputLike, pseudo?: string): StyleLike;
    };
    const field = el as unknown as InputLike;
    const style = g.getComputedStyle(field);
    const ctx = g.document.createElement('canvas').getContext('2d');
    if (ctx === null) {
      throw new Error('No 2D canvas context.');
    }
    ctx.font = [
      style.getPropertyValue('font-style'),
      style.getPropertyValue('font-weight'),
      style.getPropertyValue('font-size'),
      style.getPropertyValue('font-family'),
    ].join(' ');
    const padding =
      (Number.parseFloat(style.getPropertyValue('padding-left')) || 0) +
      (Number.parseFloat(style.getPropertyValue('padding-right')) || 0);
    return {
      placeholder: field.placeholder,
      textOverflow: style.getPropertyValue('text-overflow'),
      placeholderTextOverflow: g
        .getComputedStyle(field, '::placeholder')
        .getPropertyValue('text-overflow'),
      hintWidth: ctx.measureText(field.placeholder).width,
      textBoxWidth: field.clientWidth - padding,
    };
  });
}

async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const g = globalThis as unknown as { document: { fonts?: { ready: Promise<unknown> } } };
    if (g.document.fonts) {
      await g.document.fonts.ready;
    }
  });
}

/**
 * Measures the hint in the input's computed font against the field's text room: the client width less the padding
 * and the native search button's reserved space. A long value shows that space, because an engine reports a text
 * field's `scrollWidth` as its text's width plus everything the field keeps beside the text. Values are set through
 * the native setter, so React sees no change, and the field's own value is restored before the probe returns.
 */
async function probeHintFit(input: Locator, focused: boolean): Promise<HintFit> {
  if (focused) {
    await input.focus();
  } else {
    await input.blur();
  }
  return input.evaluate((el, long) => {
    interface StyleLike {
      getPropertyValue(name: string): string;
    }
    interface InputLike {
      readonly placeholder: string;
      readonly value: string;
      readonly clientWidth: number;
      readonly scrollWidth: number;
    }
    const g = globalThis as unknown as {
      readonly document: {
        readonly activeElement: unknown;
        createElement(tag: 'canvas'): {
          getContext(
            kind: '2d',
          ): { font: string; measureText(text: string): { width: number } } | null;
        };
      };
      readonly HTMLInputElement: { readonly prototype: object };
      getComputedStyle(target: InputLike): StyleLike;
    };
    const field = el as unknown as InputLike;
    const style = g.getComputedStyle(field);
    const ctx = g.document.createElement('canvas').getContext('2d');
    if (ctx === null) {
      throw new Error('No 2D canvas context.');
    }
    ctx.font = [
      style.getPropertyValue('font-style'),
      style.getPropertyValue('font-weight'),
      style.getPropertyValue('font-size'),
      style.getPropertyValue('font-family'),
    ].join(' ');
    const padding =
      (Number.parseFloat(style.getPropertyValue('padding-left')) || 0) +
      (Number.parseFloat(style.getPropertyValue('padding-right')) || 0);
    const value = Object.getOwnPropertyDescriptor(g.HTMLInputElement.prototype, 'value');
    if (value?.set === undefined) {
      throw new Error('No value setter on HTMLInputElement.');
    }
    const original = field.value;
    value.set.call(field, long);
    const searchButton = field.scrollWidth - padding - ctx.measureText(long).width;
    value.set.call(field, field.placeholder);
    const overflowsAsValue = field.scrollWidth > field.clientWidth;
    value.set.call(field, original);
    return {
      placeholder: field.placeholder,
      font: ctx.font,
      focused: g.document.activeElement === el,
      clientWidth: field.clientWidth,
      padding,
      searchButton,
      textRoom: field.clientWidth - padding - searchButton,
      hintWidth: ctx.measureText(field.placeholder).width,
      overflowsAsValue,
    };
  }, LONG_QUERY);
}

/** Asserts one ring per field and the ring's contrast, softly, so a run records every mode before it fails. */
function checkFocus(probe: FocusProbe, where: string, mode: ContrastMode): Record<string, unknown> {
  expect.soft(probe.focusVisible, `${where}: the input matches :focus-visible`).toBe(true);
  expect
    .soft(
      probe.inputOutlineStyle === 'none' || probe.inputOutlineWidth === 0,
      `${where}: no outline on the input (${probe.inputOutlineStyle} ${String(probe.inputOutlineWidth)}px)`,
    )
    .toBe(true);
  expect.soft(probe.inputBoxShadow, `${where}: no halo on the input`).toBe('none');

  const row: Record<string, unknown> = {
    where,
    inputOutline: `${probe.inputOutlineStyle} ${String(probe.inputOutlineWidth)}px`,
    inputBoxShadow: probe.inputBoxShadow,
    boxBorder: `${String(probe.boxBorderWidth)}px rgb(${probe.boxBorderColor.join(', ')})`,
    boxOutline: `${probe.boxOutlineStyle} ${String(probe.boxOutlineWidth)}px rgb(${probe.boxOutlineColor.join(', ')})`,
    boxBoxShadow: probe.boxBoxShadow,
    inside: `rgb(${probe.inside.join(', ')})`,
    outside: `rgb(${probe.outside.join(', ')})`,
  };

  if (mode === 'standard') {
    // The ring is the focus-coloured border with its halo outside it.
    expect
      .soft(
        sameColour(probe.boxBorderColor, probe.focusRing),
        `${where}: box border is --focus-ring`,
      )
      .toBe(true);
    expect
      .soft(
        probe.boxOutlineStyle === 'none' || probe.boxOutlineWidth === 0,
        `${where}: no outline on the box`,
      )
      .toBe(true);
    expect.soft(probe.halo, `${where}: the box keeps its halo`).not.toBeNull();
    const vsInside = contrast(probe.boxBorderColor, probe.inside);
    const vsHalo = probe.halo === null ? 0 : contrast(probe.boxBorderColor, probe.halo);
    expect.soft(vsInside, `${where}: ring vs field fill`).toBeGreaterThanOrEqual(MIN_RING_CONTRAST);
    expect.soft(vsHalo, `${where}: ring vs halo`).toBeGreaterThanOrEqual(MIN_RING_CONTRAST);
    row.ringVsInside = Number(vsInside.toFixed(2));
    row.ringVsHalo = Number(vsHalo.toFixed(2));
  } else {
    // High contrast: the box keeps its border, and the D2f R7 ring (3px --focus-ring-hc outline, 2px off) goes
    // around it, with no halo.
    expect
      .soft(
        sameColour(probe.boxBorderColor, probe.glassHcBorder),
        `${where}: the box keeps its high-contrast border`,
      )
      .toBe(true);
    expect.soft(probe.boxOutlineStyle, `${where}: the box has a solid outline`).toBe('solid');
    expect.soft(probe.boxOutlineWidth, `${where}: the box outline is 3px`).toBe(3);
    expect
      .soft(
        sameColour(probe.boxOutlineColor, probe.focusRingHc),
        `${where}: the box outline is --focus-ring-hc`,
      )
      .toBe(true);
    expect.soft(probe.boxBoxShadow, `${where}: no halo in high contrast`).toBe('none');
    const vsOutside = contrast(probe.boxOutlineColor, probe.outside);
    expect
      .soft(vsOutside, `${where}: ring vs what is around it`)
      .toBeGreaterThanOrEqual(MIN_RING_CONTRAST);
    row.ringVsOutside = Number(vsOutside.toFixed(2));
    row.borderVsInside = Number(contrast(probe.boxBorderColor, probe.inside).toFixed(2));
  }
  return row;
}

test.describe('T12b, Library sheet and field polish', () => {
  test('[LIB-2] the New notebook sheet opens with the default template chip checked', async ({
    page,
  }) => {
    await openLibrary(page);
    const sheet = await openNewNotebookSheet(page);
    const radios = sheet.getByRole('radiogroup', { name: 'Template' }).getByRole('radio');
    await expect(sheet.getByRole('radio', { name: 'Lined' })).toBeChecked();
    // Exactly one chip is checked, and the preview shows its template.
    await expect(radios.and(page.locator(':checked'))).toHaveCount(1);
    await expect(sheet.locator('[data-template]').first()).toHaveAttribute(
      'data-template',
      'lined',
    );
  });

  test('[LIB-1] [LIB-2] [LIB-3] a focused text field shows one ring in every theme and contrast mode', async ({
    page,
  }, testInfo) => {
    const rows: Record<string, unknown>[] = [];
    await openLibrary(page);

    const drawer = page.getByRole('dialog', { name: 'Library navigation' });
    const newNotebook = page.getByRole('dialog', { name: 'New notebook' });
    const newFolder = page.getByRole('dialog', { name: 'New folder' });
    const shortcuts = page.getByRole('dialog', { name: 'Gestures & shortcuts' });
    const closeWithEscape = async (dialog: Locator): Promise<void> => {
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await settleAnimations(page);
    };
    // Every SearchField and TextField host reachable from the Library. `open` returns null where the host does not
    // exist at this size (the drawer only opens without a pinned sidebar).
    const fields: readonly {
      readonly name: string;
      readonly open: () => Promise<Locator | null>;
      readonly close: () => Promise<void>;
    }[] = [
      {
        name: 'search',
        open: () => Promise.resolve(visibleSearch(page)),
        close: () => Promise.resolve(),
      },
      {
        name: 'drawer search',
        open: async () => {
          const openSidebar = page.getByRole('button', { name: 'Open sidebar' });
          if (!(await openSidebar.isVisible())) {
            return null;
          }
          await openSidebar.click();
          await expect(drawer).toBeVisible();
          await settleAnimations(page);
          return drawer.getByRole('searchbox', { name: SEARCH_LABEL });
        },
        close: () => closeWithEscape(drawer),
      },
      {
        name: 'New notebook title',
        open: async () =>
          (await openNewNotebookSheet(page)).getByRole('textbox', { name: 'Title' }),
        close: () => closeWithEscape(newNotebook),
      },
      {
        name: 'New folder name',
        open: async () => {
          await page.getByRole('button', { name: 'New', exact: true }).click();
          await page.getByRole('menuitem', { name: 'New folder' }).click();
          await expect(newFolder).toBeVisible();
          await settleAnimations(page);
          return newFolder.getByRole('textbox', { name: 'Folder name' });
        },
        close: () => closeWithEscape(newFolder),
      },
      {
        name: 'shortcuts search',
        open: async () => {
          const mod = await page.evaluate(async () => {
            const { keymap } = (
              globalThis as unknown as {
                readonly __nen: {
                  readonly services: {
                    readonly services: {
                      readonly keymap: { whenLoaded(): Promise<void>; readonly platform: string };
                    };
                  };
                };
              }
            ).__nen.services.services;
            await keymap.whenLoaded();
            return keymap.platform === 'apple' ? 'Meta' : 'Control';
          });
          await page.keyboard.press(`${mod}+Slash`);
          await expect(shortcuts).toBeVisible();
          await settleAnimations(page);
          return shortcuts.getByRole('searchbox');
        },
        close: () => closeWithEscape(shortcuts),
      },
    ];
    for (const field of fields) {
      const input = await field.open();
      if (input === null) {
        continue;
      }
      for (const scheme of ['light', 'dark'] as const satisfies readonly Scheme[]) {
        await setColorScheme(page, scheme);
        for (const mode of [
          'standard',
          'data-contrast',
          'prefers-contrast',
        ] as const satisfies readonly ContrastMode[]) {
          await setContrastMode(page, mode);
          const probe = await probeFocus(page, input);
          rows.push(checkFocus(probe, `${field.name}, ${scheme}, ${mode}`, mode));
        }
      }
      await setContrastMode(page, 'standard');
      await field.close();
    }

    const label = shotLabel();
    if (label !== null) {
      fs.writeFileSync(
        path.join(shotDir(label), `focus-${testInfo.project.name}.json`),
        `${JSON.stringify(rows, null, 2)}\n`,
      );
    }
  });

  test('[LIB-3] in forced colours the focused field box keeps a visible outline', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium emulates forced colours.');
    await page.emulateMedia({ forcedColors: 'active' });
    await openLibrary(page);
    const probe = await probeFocus(page, visibleSearch(page));
    expect(probe.focusVisible).toBe(true);
    expect(probe.inputOutlineStyle === 'none' || probe.inputOutlineWidth === 0).toBe(true);
    expect(probe.boxOutlineStyle).toBe('solid');
    expect(probe.boxOutlineWidth).toBeGreaterThanOrEqual(2);
  });

  test('[LIB-3] a search hint or query too long for its field ends with an ellipsis, and a long query scrolls @layout', async ({
    page,
  }, testInfo) => {
    await openLibrary(page);
    const hints: Record<string, HintProbe> = {};
    const checkHint = async (where: string, input: Locator): Promise<void> => {
      await expect(input).toBeVisible();
      const hint = await probeHint(input);
      hints[where] = hint;
      // The field shows the catalogue's hint, and a hint or value too wide for the field ends with an ellipsis.
      expect(hint.placeholder).toBe(SEARCH_HINT);
      expect(hint.textOverflow).toBe('ellipsis');
      // Unfocused, the hint takes the input's ellipsis. (Focused, the engines clip it: see the fit test.)
      expect(hint.placeholderTextOverflow).toBe('ellipsis');
      expect(hint.textBoxWidth).toBeGreaterThan(0);
    };

    const search = visibleSearch(page);
    await checkHint('search', search);

    const openSidebar = page.getByRole('button', { name: 'Open sidebar' });
    if (await openSidebar.isVisible()) {
      await openSidebar.click();
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toBeVisible();
      await settleAnimations(page);
      await checkHint('drawer search', drawer.getByRole('searchbox', { name: SEARCH_LABEL }));
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
    }

    const label = shotLabel();
    if (label !== null) {
      fs.writeFileSync(
        path.join(shotDir(label), `hint-${testInfo.project.name}.json`),
        `${JSON.stringify(hints, null, 2)}\n`,
      );
    }

    // A long query still scrolls inside the focused field, with the caret at its end.
    await search.fill(LONG_QUERY);
    await search.press('End');
    const typed = await search.evaluate((el) => {
      const input = el as unknown as {
        readonly value: string;
        readonly scrollLeft: number;
        readonly scrollWidth: number;
        readonly clientWidth: number;
        readonly selectionStart: number | null;
        readonly selectionEnd: number | null;
      };
      return {
        length: input.value.length,
        scrollLeft: input.scrollLeft,
        overflows: input.scrollWidth > input.clientWidth,
        selectionStart: input.selectionStart,
        selectionEnd: input.selectionEnd,
      };
    });
    expect(typed.length).toBe(LONG_QUERY.length);
    expect(typed.selectionStart).toBe(LONG_QUERY.length);
    expect(typed.selectionEnd).toBe(LONG_QUERY.length);
    expect(typed.overflows).toBe(true);
    expect(typed.scrollLeft).toBeGreaterThan(0);
  });

  test('[LIB-3] the search hint fits every search field with no cut, at six iPad sizes', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'chromium-landscape' &&
        testInfo.project.name !== 'webkit-landscape',
      'The test sets its own six sizes, so one project per engine runs it.',
    );
    const fits: (HintFit & { readonly where: string })[] = [];
    // Focused or not: an engine draws a focused field's hint clipped, never with an ellipsis, so it must fit.
    const checkFit = async (where: string, input: Locator): Promise<void> => {
      await expect(input).toBeVisible();
      for (const focused of [false, true]) {
        const fit = await probeHintFit(input, focused);
        const at = `${where}${focused ? ', focused' : ''}`;
        fits.push({ where: at, ...fit });
        expect.soft(fit.focused, `${at}: focus`).toBe(focused);
        expect.soft(fit.textRoom, `${at}: the field has room for text`).toBeGreaterThan(0);
        expect
          .soft(
            fit.hintWidth,
            `${at}: "${fit.placeholder}" (${fit.hintWidth.toFixed(1)}px) fits the field's ${fit.textRoom.toFixed(1)}px`,
          )
          .toBeLessThanOrEqual(fit.textRoom);
        expect
          .soft(fit.overflowsAsValue, `${at}: laid out in the field, the hint does not overflow it`)
          .toBe(false);
      }
    };

    await openLibrary(page);
    for (const size of HINT_SIZES) {
      await page.setViewportSize(size);
      await page.reload();
      await waitForAppReady(page);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await fontsReady(page);
      await settleTransitions(page);
      const at = `${String(size.width)}x${String(size.height)}`;
      await checkFit(`${at} search`, visibleSearch(page));
      const openSidebar = page.getByRole('button', { name: 'Open sidebar' });
      if (await openSidebar.isVisible()) {
        await openSidebar.click();
        const drawer = page.getByRole('dialog', { name: 'Library navigation' });
        await expect(drawer).toBeVisible();
        await settleAnimations(page);
        await checkFit(
          `${at} drawer search`,
          drawer.getByRole('searchbox', { name: SEARCH_LABEL }),
        );
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
      }
    }

    const body = `${JSON.stringify(fits, null, 2)}\n`;
    await testInfo.attach('hint-fit.json', { body, contentType: 'application/json' });
    const label = shotLabel();
    if (label !== null) {
      fs.writeFileSync(path.join(shotDir(label), `hint-fit-${testInfo.project.name}.json`), body);
    }
  });

  test('[LIB-1] a folder holding one notebook reads "1 notebook"', async ({ page }) => {
    await openLibrary(page);
    const fall = await createFolder(page, 'Fall 2026');
    await seedNotebooks(page, [{ title: 'Seminar Readings', folder: fall }]);
    const count = folderCardCount(page, 'Fall 2026');
    await expect(count).toHaveText('1 notebook');
    await seedNotebooks(page, [{ title: 'Field Notes', folder: fall }]);
    await expect(count).toHaveText('2 notebooks');
  });

  test('[LIB-1] [LIB-2] [LIB-3] T12b shots @layout', async ({ page, browserName }, testInfo) => {
    const label = shotLabel();
    test.skip(label === null, 'Set T12B_SHOTS=<label> to capture the T12b shots.');
    if (label === null) {
      return;
    }
    const outDir = shotDir(label);
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };
    const prefix = `${testInfo.project.name}-${String(viewport.width)}x${String(viewport.height)}`;
    const settle = async (): Promise<void> => {
      await fontsReady(page);
      await settleTransitions(page);
      await settleAnimations(page);
    };
    const save = async (name: string): Promise<void> => {
      await settle();
      await page.screenshot({ path: path.join(outDir, `${prefix}-${name}.png`) });
    };
    /** A close crop of one field, so the ring is easy to see. */
    const saveField = async (name: string, input: Locator): Promise<void> => {
      await settle();
      const box = await input.locator('xpath=..').boundingBox();
      if (box === null) {
        throw new Error(`No box for ${name}`);
      }
      const pad = 14;
      const x = Math.max(0, box.x - pad);
      const y = Math.max(0, box.y - pad);
      await page.screenshot({
        path: path.join(outDir, `${prefix}-${name}.png`),
        clip: {
          x,
          y,
          width: Math.min(viewport.width - x, box.width + pad * 2),
          height: Math.min(viewport.height - y, box.height + pad * 2),
        },
      });
    };

    await setColorScheme(page, 'light');
    await openLibrary(page);
    const fall = await createFolder(page, 'Fall 2026');
    await createFolder(page, 'Work & Projects');
    await seedNotebooks(page, [
      { title: 'Seminar Readings', folder: fall, cover: 'lavender' },
      { title: 'BIO 302 — Cellular Respiration', folder: null, cover: 'teal' },
      { title: 'Linear Algebra — Ch. 6', folder: null, cover: 'obsidian' },
      { title: 'Product Roadmap Q4', folder: null, cover: 'forest' },
    ]);
    await expect(folderCardCount(page, 'Fall 2026')).toBeVisible();

    // Library with "Fall 2026" holding one notebook, and the search unfocused, then focused.
    await save('library-light');
    const search = visibleSearch(page);
    await saveField('search-unfocused-light', search);
    await search.focus();
    await saveField('search-focused-light', search);
    await setColorScheme(page, 'dark');
    await search.blur();
    await saveField('search-unfocused-dark', search);
    await search.focus();
    await saveField('search-focused-dark', search);
    await setContrastMode(page, 'data-contrast');
    await saveField('search-focused-dark-hc', search);
    await setColorScheme(page, 'light');
    await saveField('search-focused-light-hc', search);
    await setContrastMode(page, 'standard');
    if (browserName === 'chromium') {
      await page.emulateMedia({ forcedColors: 'active' });
      await saveField('search-focused-forced-colors', search);
      await page.emulateMedia({ forcedColors: 'none' });
    }

    // A long query: focused it scrolls to the caret; unfocused it ends with an ellipsis.
    await search.fill(LONG_QUERY);
    await search.press('End');
    await saveField('search-long-query-focused-light', search);
    await search.blur();
    await saveField('search-long-query-unfocused-light', search);
    await search.focus();
    await search.press('Escape');
    await search.blur();

    // The drawer's search at widths without a pinned sidebar.
    const openSidebar = page.getByRole('button', { name: 'Open sidebar' });
    if (await openSidebar.isVisible()) {
      await openSidebar.click();
      const drawer = page.getByRole('dialog', { name: 'Library navigation' });
      await expect(drawer).toBeVisible();
      await save('drawer-light');
      const drawerSearch = drawer.getByRole('searchbox', { name: SEARCH_LABEL });
      await saveField('drawer-search-unfocused-light', drawerSearch);
      await drawerSearch.focus();
      await saveField('drawer-search-focused-light', drawerSearch);
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
    }

    // The New notebook sheet with its Title field focused, light and dark.
    const sheet = await openNewNotebookSheet(page);
    const title = sheet.getByRole('textbox', { name: 'Title' });
    await title.focus();
    await save('sheet-title-focused-light');
    await saveField('sheet-title-field-light', title);
    await setColorScheme(page, 'dark');
    await save('sheet-title-focused-dark');
    await saveField('sheet-title-field-dark', title);
  });
});
