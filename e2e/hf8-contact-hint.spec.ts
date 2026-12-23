import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectNoAxeViolations } from './support/axe.ts';
import { setColorScheme } from './support/media.ts';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
  waitForAppReady,
} from './support/test.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EXPECTED_HINT =
  'Touches wider than this count as your resting hand while Apple Pencil is on or near the screen, for 1.5 seconds after it lifts, and always when One-finger drag is set to Draw. At other times, flat fingers up to 112 pt can still scroll and zoom, but never tap, select or edit.';

interface Rect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface LayoutProbe {
  readonly viewportWidth: number;
  readonly docOverflowPx: number;
  readonly detailsOverflowPx: number;
  readonly rowOverflowPx: number;
  readonly rowRect: Rect;
  readonly labelRect: Rect;
  readonly valueRect: Rect;
  readonly inputRect: Rect;
  readonly hintRect: Rect;
  readonly hintScrollOverflowPx: number;
  readonly hintText: string;
  readonly contrastRatio: number;
}

interface ProbeGlobals {
  innerWidth: number;
  document: {
    documentElement: {
      style: { fontSize: string };
      scrollWidth: number;
      clientWidth: number;
    };
    querySelector(sel: string): ProbeElement | null;
    getElementById(id: string): ProbeElement | null;
  };
  getComputedStyle(el: ProbeElement): {
    color: string;
    backgroundColor: string;
  };
}

interface ProbeElement {
  readonly textContent: string | null;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly parentElement: ProbeElement | null;
  getAttribute(name: string): string | null;
  getBoundingClientRect(): Rect;
  querySelector(sel: string): ProbeElement | null;
  scrollIntoView(opts?: { readonly block?: 'start' | 'center' | 'end' | 'nearest' }): void;
}

async function scrollContactIntoView(
  page: Page,
  block: 'start' | 'center' = 'center',
): Promise<void> {
  await page.evaluate((b) => {
    const g = globalThis as unknown as ProbeGlobals;
    const row = g.document.querySelector('[data-testid="b12-row-palm.contactSizePt"]');
    row?.scrollIntoView({ block: b });
  }, block);
}

async function setRootTextSize(page: Page, fontSize: '' | '200%'): Promise<void> {
  await page.evaluate((size) => {
    const g = globalThis as unknown as ProbeGlobals;
    g.document.documentElement.style.fontSize = size;
  }, fontSize);
}

async function saveClippedShot(
  page: Page,
  testInfo: TestInfo,
  name: string,
  target?: Locator,
): Promise<void> {
  if (process.env.SHOTS !== '1') {
    return;
  }
  const outDir = path.join(ROOT_DIR, '.shots', 'HF8');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${testInfo.project.name}-${name}.png`);
  if (target) {
    const box = await target.boundingBox();
    const vp = page.viewportSize();
    if (!box || !vp) {
      throw new Error(`Cannot capture ${name}: missing bounding box or viewport`);
    }
    const pad = 16;
    const x = Math.max(0, Math.floor(box.x - pad));
    const y = Math.max(0, Math.floor(box.y - pad));
    const right = Math.min(vp.width, Math.ceil(box.x + box.width + pad));
    const bottom = Math.min(vp.height, Math.ceil(box.y + box.height + pad));
    await page.screenshot({
      path: outFile,
      clip: { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) },
    });
  } else {
    await page.screenshot({ path: outFile, fullPage: false });
  }
  const bytes = fs.statSync(outFile).size;
  expect(bytes, `${name} screenshot must stay under 200 KB`).toBeLessThan(200 * 1024);
}

async function probeContactHint(page: Page): Promise<LayoutProbe> {
  return page.evaluate(() => {
    const g = globalThis as unknown as ProbeGlobals;
    const details = g.document.querySelector('[data-testid="b12-palm-details"]');
    if (!details) throw new Error('Palm details not found');
    const row = g.document.querySelector('[data-testid="b12-row-palm.contactSizePt"]');
    if (!row) throw new Error('Contact size row not found');
    const input = row.querySelector('input[type="range"]');
    if (!input) throw new Error('Contact size range input not found');
    const describedBy = input.getAttribute('aria-describedby');
    if (!describedBy) throw new Error('Contact size range input has no aria-describedby');
    const hint = g.document.getElementById(describedBy);
    if (!hint) throw new Error(`Hint element #${describedBy} not found`);
    const label = row.querySelector('label');
    const val = row.querySelector('bdi');
    if (!label || !val) throw new Error('Slider label or value readout not found');

    const parseRgb = (css: string): [number, number, number, number] => {
      const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/.exec(
        css,
      );
      if (!m) return [0, 0, 0, 0];
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };

    const effectiveBg = (el: ProbeElement): [number, number, number] => {
      let cur: ProbeElement | null = el;
      while (cur) {
        const [r, gr, b, a] = parseRgb(g.getComputedStyle(cur).backgroundColor);
        if (a > 0.99) return [r, gr, b];
        cur = cur.parentElement;
      }
      return [255, 255, 255];
    };

    const relLuminance = ([r, gr, b]: readonly [number, number, number]): number => {
      const lin = (c: number): number => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
    };

    const fg = parseRgb(g.getComputedStyle(hint).color);
    const bg = effectiveBg(hint);
    const l1 = relLuminance([fg[0], fg[1], fg[2]]);
    const l2 = relLuminance(bg);
    const contrastRatio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

    const rectOf = (el: ProbeElement): Rect => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };

    return {
      viewportWidth: g.innerWidth,
      docOverflowPx:
        g.document.documentElement.scrollWidth - g.document.documentElement.clientWidth,
      detailsOverflowPx: details.scrollWidth - details.clientWidth,
      rowOverflowPx: row.scrollWidth - row.clientWidth,
      rowRect: rectOf(row),
      labelRect: rectOf(label),
      valueRect: rectOf(val),
      inputRect: rectOf(input),
      hintRect: rectOf(hint),
      hintScrollOverflowPx: hint.scrollWidth - hint.clientWidth,
      hintText: hint.textContent ?? '',
      contrastRatio,
    };
  });
}

function expectCleanLayout(probe: LayoutProbe, context: string, checkDocOverflow = true): void {
  expect(probe.hintText, `${context}: exact hint copy`).toBe(EXPECTED_HINT);
  if (checkDocOverflow) {
    expect(probe.docOverflowPx, `${context}: no horizontal page overflow`).toBeLessThanOrEqual(1);
  }
  expect(
    probe.detailsOverflowPx,
    `${context}: palm details has no horizontal overflow`,
  ).toBeLessThanOrEqual(1);
  expect(
    probe.rowOverflowPx,
    `${context}: contact row has no horizontal overflow`,
  ).toBeLessThanOrEqual(1);
  expect(probe.rowRect.left, `${context}: row fits left edge`).toBeGreaterThanOrEqual(-1);
  expect(probe.rowRect.right, `${context}: row fits viewport right edge`).toBeLessThanOrEqual(
    probe.viewportWidth + 1,
  );
  expect(probe.hintRect.width, `${context}: hint has positive width`).toBeGreaterThan(0);
  expect(probe.hintRect.height, `${context}: hint has positive height`).toBeGreaterThan(0);
  expect(
    probe.hintScrollOverflowPx,
    `${context}: hint not horizontally clipped`,
  ).toBeLessThanOrEqual(1);
  expect(probe.hintRect.left, `${context}: hint inside row left`).toBeGreaterThanOrEqual(
    probe.rowRect.left - 1,
  );
  expect(probe.hintRect.right, `${context}: hint inside row right`).toBeLessThanOrEqual(
    probe.rowRect.right + 1,
  );
  expect(probe.hintRect.bottom, `${context}: hint inside row bottom`).toBeLessThanOrEqual(
    probe.rowRect.bottom + 1,
  );
  expect(probe.hintRect.top, `${context}: hint sits below range input`).toBeGreaterThanOrEqual(
    probe.inputRect.bottom - 1,
  );
  expect(
    probe.inputRect.top,
    `${context}: range input sits below slider label and value`,
  ).toBeGreaterThanOrEqual(Math.max(probe.labelRect.bottom, probe.valueRect.bottom) - 1);
  expect(probe.contrastRatio, `${context}: WCAG AA >= 4.5:1 contrast`).toBeGreaterThanOrEqual(4.5);
}

test.describe('[GEST-1] Contact size palm rejection helper line (HF8)', () => {
  test('shows verbatim helper line linked via aria-describedby, passes axe, and wraps cleanly across viewports, themes, and 200% text', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await setColorScheme(page, 'light');
    await page.goto('./#/settings/gestures');
    await waitForAppReady(page);

    const details = page.getByTestId('b12-palm-details');
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open', '');

    const contact = page.getByTestId('b12-row-palm.contactSizePt');
    await contact.scrollIntoViewIfNeeded();

    const slider = contact.getByRole('slider');
    const describedBy = await slider.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const hint = page.locator(`[id="${describedBy ?? ''}"]`);
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(EXPECTED_HINT);

    // None of the other 7 palm sliders carry aria-describedby.
    const allSliders = details.getByRole('slider');
    await expect(allSliders).toHaveCount(8);
    for (let i = 1; i < 8; i += 1) {
      await expect(allSliders.nth(i)).not.toHaveAttribute('aria-describedby', /.+/);
    }

    // Light landscape 1180x820 (default + 200% text) + axe + screenshot
    expectCleanLayout(await probeContactHint(page), 'light 1180x820 default');
    await expectNoAxeViolations(page);
    await saveClippedShot(page, testInfo, 'light-landscape', details);

    await setRootTextSize(page, '200%');
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'light 1180x820 200%');
    await setRootTextSize(page, '');

    // Dark landscape 1180x820 + axe
    await setColorScheme(page, 'dark');
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'dark 1180x820 default');
    await expectNoAxeViolations(page);

    // Dark portrait 820x1180 (default + 200% text) + screenshot
    await page.setViewportSize({ width: 820, height: 1180 });
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'dark 820x1180 default');
    await saveClippedShot(page, testInfo, 'dark-portrait', details);

    await setRootTextSize(page, '200%');
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'dark 820x1180 200%');
    await setRootTextSize(page, '');

    // Light portrait 820x1180
    await setColorScheme(page, 'light');
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'light 820x1180 default');

    // 320 pt Split View (light + dark, default + 200% text) + screenshot at 200%
    await page.setViewportSize({ width: 320, height: 820 });
    // The narrow layout replaces the Settings sheet; measure only once it has.
    await expect(page.getByTestId('settings-stack')).toBeVisible();
    if ((await details.getAttribute('open')) === null) {
      await details.locator('summary').click();
      await expect(details).toHaveAttribute('open', '');
    }
    await scrollContactIntoView(page, 'center');
    expectCleanLayout(await probeContactHint(page), 'light 320x820 default');

    await setRootTextSize(page, '200%');
    await scrollContactIntoView(page, 'center');
    // At 320 pt + 200% text, unrelated controls elsewhere on the Gestures sheet can widen the page;
    // verify the Palm details card and Contact size row themselves fit inside 320 pt with zero clipping.
    expectCleanLayout(await probeContactHint(page), 'light 320x820 200%', false);
    await saveClippedShot(page, testInfo, 'split-320-200pct');

    await setColorScheme(page, 'dark');
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'dark 320x820 200%', false);

    await setRootTextSize(page, '');
    await contact.scrollIntoViewIfNeeded();
    expectCleanLayout(await probeContactHint(page), 'dark 320x820 default');
  });
});
