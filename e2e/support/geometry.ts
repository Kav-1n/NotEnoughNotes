import { expect, type Page } from './test.ts';

// region Q2
export interface FocusNotObscuredOptions {
  /** Maximum Tab presses to walk the active screen before stopping (default 30). */
  readonly maxSteps?: number;
}

export interface ObscuredFocusRecord {
  readonly step: number;
  readonly label: string;
  readonly tag: string;
  readonly blocker: string;
}

/**
 * WCAG 2.4.11 Focus Not Obscured (Minimum): steps `Tab` across the active screen and asserts that
 * each focused element's bounding rect is visible inside the viewport and its center point is not
 * covered by an unrelated sticky toolbar, banner, action bar, or sheet.
 */
export async function expectFocusNotObscured(
  page: Page,
  options: FocusNotObscuredOptions = {},
): Promise<void> {
  const maxSteps = options.maxSteps ?? 30;
  const seen = new Set<string>();
  const obscured: ObscuredFocusRecord[] = [];

  for (let step = 1; step <= maxSteps; step++) {
    await page.keyboard.press('Tab');
    // Allow WebKit to finish scrolling the newly focused element into view before hit-testing.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          (
            globalThis as unknown as { requestAnimationFrame(cb: () => void): number }
          ).requestAnimationFrame(() => {
            resolve();
          });
        }),
    );
    const check = await page.evaluate(() => {
      interface RectLike {
        left: number;
        top: number;
        right: number;
        bottom: number;
        width: number;
        height: number;
      }
      interface ElLike {
        tagName: string;
        id: string;
        className: string;
        textContent: string | null;
        getAttribute(name: string): string | null;
        getBoundingClientRect(): RectLike;
        contains(other: ElLike | null): boolean;
        closest(selector: string): ElLike | null;
      }
      const g = globalThis as unknown as {
        innerWidth: number;
        innerHeight: number;
        document: {
          activeElement: ElLike | null;
          body: ElLike;
          documentElement: ElLike;
          elementFromPoint(x: number, y: number): ElLike | null;
        };
      };
      const el = g.document.activeElement;
      if (!el || el === g.document.body || el === g.document.documentElement) {
        return { kind: 'body' as const };
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        return { kind: 'hidden' as const };
      }
      const label = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 60);
      const key = `${el.tagName}|${el.id}|${label}|${String(Math.round(r.left))},${String(Math.round(r.top))}`;
      const cx = Math.max(0, Math.min(g.innerWidth - 1, r.left + r.width / 2));
      const cy = Math.max(0, Math.min(g.innerHeight - 1, r.top + r.height / 2));
      const offscreen =
        r.bottom <= 0 || r.top >= g.innerHeight || r.right <= 0 || r.left >= g.innerWidth;
      if (offscreen) {
        return {
          kind: 'obscured' as const,
          key,
          label,
          tag: el.tagName,
          blocker: `offscreen [${String(Math.round(r.left))},${String(Math.round(r.top))},${String(Math.round(r.right))},${String(Math.round(r.bottom))}] vs ${String(g.innerWidth)}x${String(g.innerHeight)}`,
        };
      }
      const hit = g.document.elementFromPoint(cx, cy);
      if (hit === null) {
        return { kind: 'ok' as const, key };
      }
      const enclosingLabel = el.closest('label');
      const allowed =
        hit === el ||
        el.contains(hit) ||
        (enclosingLabel !== null && (hit === enclosingLabel || enclosingLabel.contains(hit)));
      if (!allowed) {
        const blockerRole = hit.getAttribute('role') ?? '';
        const blockerLabel = (hit.getAttribute('aria-label') ?? '').slice(0, 40);
        return {
          kind: 'obscured' as const,
          key,
          label,
          tag: el.tagName,
          blocker: `${hit.tagName}${blockerRole ? `[role="${blockerRole}"]` : ''}${blockerLabel ? `("${blockerLabel}")` : ''}`,
        };
      }
      return { kind: 'ok' as const, key };
    });

    if (check.kind === 'body' || check.kind === 'hidden') continue;
    if (seen.has(check.key)) break;
    seen.add(check.key);
    if (check.kind === 'obscured') {
      obscured.push({
        step,
        label: check.label,
        tag: check.tag,
        blocker: check.blocker,
      });
    }
  }

  const formatted = obscured.map(
    (o) => `step ${String(o.step)} <${o.tag}> "${o.label}" obscured by ${o.blocker}`,
  );
  expect(formatted, `Focus obscured violations:\n${formatted.join('\n')}`).toEqual([]);
}
// endregion Q2

export const EDGE_BAND_PX = 20;
export const WIN_CTRL_W_PX = 72;
export const WIN_CTRL_H_PX = 44;
export const MIN_HIT_PX = 44;

export interface GeometryHitRecord {
  readonly label: string;
  readonly tag: string;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
  readonly clipped: boolean;
  readonly bottomFold: boolean;
  readonly isSkipLink: boolean;
}

export interface GeometryAuditResult {
  readonly vw: number;
  readonly vh: number;
  readonly overflow: number;
  readonly hits: readonly GeometryHitRecord[];
  readonly chromes: readonly (readonly [number, number, number, number])[];
  readonly errors: readonly string[];
  readonly canvasPct: number | null;
}

/**
 * Exact sweep-line union area of axis-aligned rectangles `[x1, y1, x2, y2]` (ported from `shoot_d2.py`).
 */
export function rectUnionArea(
  rects: readonly (readonly [number, number, number, number])[],
): number {
  if (rects.length === 0) return 0;
  const xSet = new Set<number>();
  for (const r of rects) {
    xSet.add(r[0]);
    xSet.add(r[2]);
  }
  const xs = [...xSet].sort((a, b) => a - b);
  let total = 0;

  for (let i = 0; i < xs.length - 1; i++) {
    const xA = xs[i];
    const xB = xs[i + 1];
    if (xA === undefined || xB === undefined) continue;
    const dx = xB - xA;
    if (dx <= 0) continue;

    const ys: [number, number][] = [];
    for (const r of rects) {
      if (r[0] <= xA && r[2] >= xB) {
        ys.push([r[1], r[3]]);
      }
    }
    if (ys.length === 0) continue;
    ys.sort((a, b) => a[0] - b[0]);

    let curS = ys[0]?.[0] ?? 0;
    let curE = ys[0]?.[1] ?? 0;
    let covered = 0;
    for (let j = 1; j < ys.length; j++) {
      const seg = ys[j];
      if (!seg) continue;
      if (seg[0] > curE) {
        covered += curE - curS;
        curS = seg[0];
        curE = seg[1];
      } else if (seg[1] > curE) {
        curE = seg[1];
      }
    }
    covered += curE - curS;
    total += dx * covered;
  }

  return total;
}

export interface GeometryGateOptions {
  /** Minimum honest canvas share percentage for resting editor writing states (e.g. 90, 95, 85). */
  readonly minCanvasPct?: number;
  /** Verify the focused skip link covers zero other visible interactive controls (D3 re-check n1). */
  readonly checkFocusedSkipLinkNoOverlap?: boolean;
}

/**
 * Honest R10 geometry gate (ported from `docs/design/tools/shoot_d2.py`).
 * Measures real rendered bounding boxes on EVERY visible interactive control (no `[data-hit]`
 * shortcuts) and computes honest union area of painted overlay chrome (no `[data-chrome]` self-tags).
 */
export async function auditPageGeometry(
  page: Page,
  options: GeometryGateOptions = {},
): Promise<GeometryAuditResult> {
  const raw = await page.evaluate(() => {
    interface DomRectLike {
      left: number;
      top: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
    }

    interface DomStyleLike {
      display: string;
      visibility: string;
      opacity: string;
      position: string;
      overflow: string;
      overflowY: string;
      backgroundColor: string;
      backdropFilter: string;
      boxShadow: string;
      borderTopWidth: string;
      borderRightWidth: string;
      borderBottomWidth: string;
      borderLeftWidth: string;
      borderColor: string;
    }

    interface DomElementLike {
      nodeType: number;
      tagName: string;
      textContent: string | null;
      parentElement: DomElementLike | null;
      classList: { contains: (cls: string) => boolean };
      getAttribute: (name: string) => string | null;
      getBoundingClientRect: () => DomRectLike;
      closest: (sel: string) => DomElementLike | null;
    }

    const g = globalThis as unknown as {
      innerWidth: number;
      innerHeight: number;
      document: {
        activeElement: DomElementLike | null;
        body: DomElementLike;
        documentElement: DomElementLike & { scrollWidth: number; scrollHeight: number };
        querySelectorAll: (sel: string) => Iterable<DomElementLike>;
      };
      getComputedStyle: (el: DomElementLike) => DomStyleLike;
    };

    const vw = g.innerWidth;
    const vh = g.innerHeight;
    const overflow = Math.max(0, g.document.documentElement.scrollWidth - vw);

    const isDisplayed = (el: DomElementLike): boolean => {
      let cur: DomElementLike | null = el;
      while (cur?.nodeType === 1) {
        const st = g.getComputedStyle(cur);
        if (
          st.display === 'none' ||
          st.visibility === 'hidden' ||
          Number.parseFloat(st.opacity) === 0
        ) {
          return false;
        }
        cur = cur.parentElement;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    const isClippedByScrollAncestor = (el: DomElementLike, rect: DomRectLike): boolean => {
      let isOverlay = false;
      let p = el.parentElement;
      while (p && p !== g.document.body && p !== g.document.documentElement) {
        const st = g.getComputedStyle(p);
        if (st.position === 'fixed' || st.position === 'sticky') isOverlay = true;
        if (
          st.overflowY === 'auto' ||
          st.overflowY === 'scroll' ||
          st.overflowY === 'hidden' ||
          st.overflow === 'auto' ||
          st.overflow === 'scroll' ||
          st.overflow === 'hidden'
        ) {
          const pr = p.getBoundingClientRect();
          if (
            rect.bottom > pr.bottom + 1 ||
            rect.top < pr.top - 1 ||
            rect.right > pr.right + 1 ||
            rect.left < pr.left - 1
          ) {
            return true;
          }
        }
        p = p.parentElement;
      }
      if (!isOverlay && rect.bottom > vh + 1 && rect.left >= 0 && rect.right <= vw) {
        return true;
      }
      return false;
    };

    const hasVisiblePaint = (el: DomElementLike): boolean => {
      const st = g.getComputedStyle(el);
      const bg = st.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return true;
      if (st.backdropFilter && st.backdropFilter !== 'none') return true;
      if (st.boxShadow && st.boxShadow !== 'none') return true;
      const bw =
        Number.parseFloat(st.borderTopWidth) +
        Number.parseFloat(st.borderRightWidth) +
        Number.parseFloat(st.borderBottomWidth) +
        Number.parseFloat(st.borderLeftWidth);
      if (bw > 0 && st.borderColor !== 'rgba(0, 0, 0, 0)' && st.borderColor !== 'transparent') {
        return true;
      }
      return false;
    };

    const INTERACTIVE_SEL = [
      'button',
      'a[href]',
      'input',
      'select',
      'textarea',
      'summary',
      "[role='button']",
      "[role='menuitem']",
      "[role='radio']",
      "[role='tab']",
      "[role='switch']",
      "[role='checkbox']",
      "[role='treeitem']",
      "[role='slider']",
      "[role='option']",
      "[role='link']",
      "[contenteditable]:not([contenteditable='false'])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(',');

    const hits: {
      label: string;
      tag: string;
      left: number;
      top: number;
      right: number;
      bottom: number;
      width: number;
      height: number;
      clipped: boolean;
      bottomFold: boolean;
      isSkipLink: boolean;
    }[] = [];

    for (const el of g.document.querySelectorAll(INTERACTIVE_SEL)) {
      if (!isDisplayed(el)) continue;
      const isSkipLink = el.classList.contains('nen-skip-link');
      if (isSkipLink && g.document.activeElement !== el) continue;

      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= vh) continue;

      const clipped = isClippedByScrollAncestor(el, r);
      let isOverlay = false;
      let cur: DomElementLike | null = el;
      while (cur && cur !== g.document.body) {
        const pos = g.getComputedStyle(cur).position;
        if (pos === 'fixed' || pos === 'sticky') {
          isOverlay = true;
          break;
        }
        cur = cur.parentElement;
      }
      const bottomFold =
        !isOverlay && g.document.documentElement.scrollHeight > vh + 1 && r.bottom > vh - 20;
      const label = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 48);

      hits.push({
        label,
        tag: el.tagName,
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        clipped,
        bottomFold,
        isSkipLink,
      });
    }

    // Honest chrome union: every visible painted element inside fixed/absolute/sticky outside main/paper/skip-link
    const chromes: [number, number, number, number][] = [];
    for (const el of g.document.querySelectorAll('body *')) {
      if (!isDisplayed(el)) continue;
      if (el.closest('main, [data-paper], .nen-skip-link')) continue;
      let isOverlay = false;
      let cur: DomElementLike | null = el;
      while (cur && cur !== g.document.body) {
        const pos = g.getComputedStyle(cur).position;
        if (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') {
          isOverlay = true;
          break;
        }
        cur = cur.parentElement;
      }
      if (!isOverlay) continue;
      if (!hasVisiblePaint(el)) continue;
      const r = el.getBoundingClientRect();
      const x1 = Math.max(0, Math.min(vw, r.left));
      const y1 = Math.max(0, Math.min(vh, r.top));
      const x2 = Math.max(0, Math.min(vw, r.right));
      const y2 = Math.max(0, Math.min(vh, r.bottom));
      if (x2 > x1 && y2 > y1) {
        chromes.push([x1, y1, x2, y2]);
      }
    }

    return { vw, vh, overflow, hits, chromes };
  });

  const errors: string[] = [];
  const eps = 0.5;

  if (raw.overflow > 0) {
    errors.push(`horizontal overflow=${String(raw.overflow)}px (vw=${String(raw.vw)})`);
  }

  for (const h of raw.hits) {
    if (h.width < MIN_HIT_PX - eps || h.height < MIN_HIT_PX - eps) {
      errors.push(
        `hit<44 "${h.label}" (${h.width.toFixed(1)}x${h.height.toFixed(1)}) @ ${String(raw.vw)}x${String(raw.vh)}`,
      );
    }
    if (!h.clipped) {
      const bottomBad = !h.bottomFold && h.bottom > raw.vh - EDGE_BAND_PX + eps;
      if (
        h.left < EDGE_BAND_PX - eps ||
        h.top < EDGE_BAND_PX - eps ||
        h.right > raw.vw - EDGE_BAND_PX + eps ||
        bottomBad
      ) {
        errors.push(
          `edge-band "${h.label}" [${h.left.toFixed(1)},${h.top.toFixed(1)},${h.right.toFixed(1)},${h.bottom.toFixed(1)}] vs [${String(EDGE_BAND_PX)},${String(EDGE_BAND_PX)},${String(raw.vw - EDGE_BAND_PX)},${String(raw.vh - EDGE_BAND_PX)}]`,
        );
      }
      if (h.left < WIN_CTRL_W_PX - eps && h.top < WIN_CTRL_H_PX - eps) {
        errors.push(
          `win-ctrl "${h.label}" [${h.left.toFixed(1)},${h.top.toFixed(1)}] overlaps 72x44`,
        );
      }
    }
  }

  if (options.checkFocusedSkipLinkNoOverlap) {
    const skip = raw.hits.find((h) => h.isSkipLink);
    if (!skip) {
      errors.push('focused skip link not visible in geometry audit');
    } else {
      for (const other of raw.hits) {
        if (other.isSkipLink) continue;
        const overlapsX = skip.left < other.right - 0.5 && skip.right > other.left + 0.5;
        const overlapsY = skip.top < other.bottom - 0.5 && skip.bottom > other.top + 0.5;
        if (overlapsX && overlapsY) {
          errors.push(`focused skip link overlaps "${other.label}"`);
        }
      }
    }
  }

  let canvasPct: number | null = null;
  if (options.minCanvasPct !== undefined) {
    const chromeArea = rectUnionArea(raw.chromes);
    canvasPct = (1 - chromeArea / (raw.vw * raw.vh)) * 100;
    if (canvasPct < options.minCanvasPct) {
      errors.push(
        `canvas=${canvasPct.toFixed(2)}% < ${String(options.minCanvasPct)}% @ ${String(raw.vw)}x${String(raw.vh)}`,
      );
    }
  }

  return {
    vw: raw.vw,
    vh: raw.vh,
    overflow: raw.overflow,
    hits: raw.hits,
    chromes: raw.chromes,
    errors,
    canvasPct,
  };
}

export async function expectGeometryPass(
  page: Page,
  options: GeometryGateOptions = {},
): Promise<GeometryAuditResult> {
  const result = await auditPageGeometry(page, options);
  expect(result.errors, result.errors.join('\n')).toEqual([]);
  return result;
}

// region V1
/**
 * The 15 viewport widths swept by the V1 PRD §10 Visual Craft gate (Deliverable 3 item 2).
 */
export const V1_SWEEP_WIDTHS = [
  320, 375, 414, 506, 507, 590, 744, 820, 834, 911, 912, 1024, 1112, 1180, 1366,
] as const;

export type V1CanvasShareMode = 'resting' | 'focus';

export interface V1CanvasShareReport {
  readonly vw: number;
  readonly vh: number;
  readonly mode: V1CanvasShareMode;
  readonly canvasPct: number;
  readonly minCanvasPct: number;
  readonly passed: boolean;
  readonly audit: GeometryAuditResult;
}

/**
 * PRD §10 / V1 R8 minimum canvas share: >= 95% in Focus Mode, >= 90% at 744–1366 pt resting,
 * and >= 85% below 744 pt resting.
 */
export function v1MinCanvasPctFor(vw: number, mode: V1CanvasShareMode = 'resting'): number {
  if (mode === 'focus') return 95;
  return vw >= 744 ? 90 : 85;
}

/**
 * Measures honest canvas share for V1 D3 item 1 by delegating to `auditPageGeometry`.
 * Computes the R8 threshold once from `audit.vw` so `passed` and `audit.errors` always agree.
 */
export async function measureCanvasShare(
  page: Page,
  mode: V1CanvasShareMode = 'resting',
): Promise<V1CanvasShareReport> {
  const rawAudit = await auditPageGeometry(page, { minCanvasPct: 0 });
  const minCanvasPct = v1MinCanvasPctFor(rawAudit.vw, mode);
  const canvasPct = rawAudit.canvasPct ?? 0;
  const passed = canvasPct >= minCanvasPct;
  const errors = passed
    ? rawAudit.errors
    : [
        ...rawAudit.errors,
        `canvas=${canvasPct.toFixed(2)}% < ${String(minCanvasPct)}% @ ${String(rawAudit.vw)}x${String(rawAudit.vh)}`,
      ];
  const audit: GeometryAuditResult = passed ? rawAudit : { ...rawAudit, errors };
  return {
    vw: audit.vw,
    vh: audit.vh,
    mode,
    canvasPct,
    minCanvasPct,
    passed,
    audit,
  };
}

export interface V1TruncationRecord {
  readonly label: string;
  readonly tag: string;
  readonly role: string | null;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly overflowPx: number;
}

/**
 * Finds visible non-ellipsis buttons, pills, tabs, segmented controls, menu items, switches,
 * options and links whose own box or inner overflowing label descendant clips horizontally
 * (`scrollWidth > clientWidth + 1`) for V1 D3 item 2.
 */
export async function findTruncatedControls(page: Page): Promise<readonly V1TruncationRecord[]> {
  return page.evaluate(() => {
    interface DomRectLike {
      width: number;
      height: number;
    }

    interface DomStyleLike {
      display: string;
      visibility: string;
      opacity: string;
      textOverflow: string;
      overflowX: string;
    }

    interface DomElementLike {
      nodeType: number;
      tagName: string;
      textContent: string | null;
      scrollWidth: number;
      clientWidth: number;
      parentElement: DomElementLike | null;
      getAttribute: (name: string) => string | null;
      getBoundingClientRect: () => DomRectLike;
      querySelectorAll: (sel: string) => Iterable<DomElementLike>;
    }

    const g = globalThis as unknown as {
      document: {
        querySelectorAll: (sel: string) => Iterable<DomElementLike>;
      };
      getComputedStyle: (el: DomElementLike) => DomStyleLike;
    };

    const isVisible = (el: DomElementLike): boolean => {
      let cur: DomElementLike | null = el;
      while (cur?.nodeType === 1) {
        const st = g.getComputedStyle(cur);
        if (
          st.display === 'none' ||
          st.visibility === 'hidden' ||
          Number.parseFloat(st.opacity) === 0
        ) {
          return false;
        }
        cur = cur.parentElement;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    const CONTROL_SEL = [
      'button',
      'a[href]',
      "[role='button']",
      "[role='tab']",
      "[role='radio']",
      "[role='menuitem']",
      "[role='menuitemradio']",
      "[role='menuitemcheckbox']",
      "[role='switch']",
      "[role='option']",
    ].join(',');
    const truncated: V1TruncationRecord[] = [];

    for (const el of g.document.querySelectorAll(CONTROL_SEL)) {
      if (!isVisible(el)) continue;
      const st = g.getComputedStyle(el);
      const label = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName)
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 64);

      if (
        st.textOverflow !== 'ellipsis' &&
        el.clientWidth > 0 &&
        el.scrollWidth > el.clientWidth + 1
      ) {
        truncated.push({
          label,
          tag: el.tagName,
          role: el.getAttribute('role'),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          overflowPx: el.scrollWidth - el.clientWidth,
        });
        continue;
      }

      // Check descendants whose computed overflow-x clips/scrolls (e.g. inner label spans).
      for (const child of el.querySelectorAll('*')) {
        if (!isVisible(child)) continue;
        const cst = g.getComputedStyle(child);
        if (cst.overflowX === 'visible') continue;
        if (cst.textOverflow === 'ellipsis') continue;
        if (child.clientWidth <= 0) continue;
        if (child.scrollWidth > child.clientWidth + 1) {
          truncated.push({
            label,
            tag: el.tagName,
            role: el.getAttribute('role'),
            scrollWidth: child.scrollWidth,
            clientWidth: child.clientWidth,
            overflowPx: child.scrollWidth - child.clientWidth,
          });
          break;
        }
      }
    }

    return truncated;
  });
}
// endregion V1
