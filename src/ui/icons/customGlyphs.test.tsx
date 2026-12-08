import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CalligraphyNibGlyph,
  FocusModeGlyph,
  FountainPenGlyph,
  PartialEraserGlyph,
  PencilOnlyGlyph,
  StrokeEraserGlyph,
  StudyTapeGlyph,
  ZoomWindowGlyph,
  type CustomGlyphProps,
} from './customGlyphs';

// eslint-disable-next-line nen/import-boundaries -- G1 parity test reads docs/design/brand/glyphs/*.svg masters (outside src/, no @/ alias)
const MASTER_SVGS = import.meta.glob<string>('/docs/design/brand/glyphs/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function readMasterSvg(name: string): string {
  const raw = MASTER_SVGS[`/docs/design/brand/glyphs/${name}.svg`];
  if (raw === undefined) {
    throw new Error(`Missing SVG master for "${name}"`);
  }
  return raw;
}

interface GlyphSpec {
  readonly file: string;
  readonly Component: ComponentType<CustomGlyphProps>;
}

const GLYPHS: readonly GlyphSpec[] = [
  { file: 'fountain-pen', Component: FountainPenGlyph },
  { file: 'calligraphy-nib', Component: CalligraphyNibGlyph },
  { file: 'study-tape', Component: StudyTapeGlyph },
  { file: 'zoom-window', Component: ZoomWindowGlyph },
  { file: 'pencil-only', Component: PencilOnlyGlyph },
  { file: 'stroke-eraser', Component: StrokeEraserGlyph },
  { file: 'partial-eraser', Component: PartialEraserGlyph },
  { file: 'focus-mode', Component: FocusModeGlyph },
];

const FORBIDDEN_ELEMENTS = new Set([
  'text',
  'mask',
  'filter',
  'clipPath',
  'defs',
  'g',
  'use',
  'image',
  'style',
  'foreignObject',
  'title',
  'desc',
]);

const FORBIDDEN_CHILD_ATTRS = new Set([
  'stroke-dasharray',
  'fill',
  'transform',
  'stroke-width',
  'style',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'vector-effect',
]);

const FORBIDDEN_ROOT_ATTRS = new Set([
  'stroke-dasharray',
  'transform',
  'style',
  'opacity',
  'vector-effect',
]);

interface ParsedNode {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly text: string;
  readonly children: readonly ParsedNode[];
}

function elementToNode(el: Element): ParsedNode {
  const attrs: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    attrs[attr.name] = attr.value.trim().replace(/\s+/g, ' ');
  }

  const children: ParsedNode[] = [];
  let text = '';
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 1) {
      children.push(elementToNode(child as Element));
    } else if (child.nodeType === 3) {
      const trimmed = (child.textContent ?? '').trim().replace(/\s+/g, ' ');
      if (trimmed) {
        text = text ? `${text} ${trimmed}` : trimmed;
      }
    }
  }

  return { tag: el.tagName, attrs, text, children };
}

function parseSvgTree(markup: string): ParsedNode {
  const parser = new DOMParser();
  const doc = parser.parseFromString(markup.trim(), 'image/svg+xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error(`Invalid SVG XML: ${parseError.textContent ?? 'parsererror'}`);
  }
  const root = doc.documentElement;
  if (root.tagName !== 'svg') {
    throw new Error(`Expected <svg> root element, got <${root.tagName}>`);
  }
  return elementToNode(root);
}

function serializeTree(node: ParsedNode, omitAttrs: ReadonlySet<string> = new Set()): string {
  const sorted = Object.entries(node.attrs)
    .filter(([k]) => !omitAttrs.has(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ');
  const open = `<${node.tag}${sorted ? ` ${sorted}` : ''}`;
  if (node.children.length === 0 && node.text === '') {
    return `${open}/>`;
  }
  const inner = [node.text, ...node.children.map((c) => serializeTree(c))].filter(Boolean).join('');
  return `${open}>${inner}</${node.tag}>`;
}

function walkDescendants(node: ParsedNode): readonly ParsedNode[] {
  const out: ParsedNode[] = [];
  for (const child of node.children) {
    out.push(child, ...walkDescendants(child));
  }
  return out;
}

function hasAtMostTwoDecimals(token: string): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token) && !/\.\d{3,}$/.test(token);
}

function isOnHalfGrid(n: number): boolean {
  return Math.abs(n * 2 - Math.round(n * 2)) < 1e-6;
}

function inLiveArea(n: number): boolean {
  return n >= 2 - 1e-6 && n <= 22 + 1e-6;
}

/**
 * Samples points along an SVG elliptical arc (W3C SVG 1.1 Appendix F.6.5/F.6.6)
 * to verify the true rendered curve stays within [2, 22].
 */
function sampleSvgArc(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  largeArc: number,
  sweep: number,
  x2: number,
  y2: number,
): readonly [number, number][] {
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-9 || rxIn === 0 || ryIn === 0) {
    return [[x2, y2]];
  }
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }

  const num = Math.max(0, rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p);
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(den === 0 ? 0 : num / den);
  const cxp = (factor * rx * y1p) / ry;
  const cyp = (-factor * ry * x1p) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = Math.max(-1, Math.min(1, len === 0 ? 1 : dot / len));
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    return sign * Math.acos(ratio);
  };

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = angle(1, 0, ux, uy);
  let dTheta = angle(ux, uy, vx, vy);
  if (sweep === 0 && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep === 1 && dTheta < 0) dTheta += 2 * Math.PI;

  const pts: [number, number][] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = theta1 + (dTheta * i) / steps;
    const x = cx + cosPhi * rx * Math.cos(t) - sinPhi * ry * Math.sin(t);
    const y = cy + sinPhi * rx * Math.cos(t) + cosPhi * ry * Math.sin(t);
    pts.push([x, y]);
  }
  return pts;
}

function validatePathData(d: string, label: string): void {
  const tokenRe = /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+))/g;
  const tokens: string[] = [];
  for (const m of d.matchAll(tokenRe)) {
    tokens.push(m[0]);
  }

  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const readNum = (): number => {
    const tok = tokens[idx++];
    if (tok === undefined) {
      throw new Error(`${label}: unexpected end of path data`);
    }
    expect(hasAtMostTwoDecimals(tok), `${label}: "${tok}" has > 2 decimals`).toBe(true);
    return Number(tok);
  };

  const checkPoint = (x: number, y: number): void => {
    expect(inLiveArea(x), `${label}: x=${String(x)} out of [2, 22]`).toBe(true);
    expect(inLiveArea(y), `${label}: y=${String(y)} out of [2, 22]`).toBe(true);
  };

  while (idx < tokens.length) {
    const peek = tokens[idx];
    if (peek !== undefined && /^[MmLlHhVvCcSsQqTtAaZz]$/.test(peek)) {
      cmd = peek;
      idx++;
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        const x = readNum();
        const y = readNum();
        cx = cmd === 'M' ? x : cx + x;
        cy = cmd === 'M' ? y : cy + y;
        sx = cx;
        sy = cy;
        checkPoint(cx, cy);
        cmd = cmd === 'M' ? 'L' : 'l';
        break;
      }
      case 'L':
      case 'l': {
        const prevX = cx;
        const prevY = cy;
        const x = readNum();
        const y = readNum();
        cx = cmd === 'L' ? x : cx + x;
        cy = cmd === 'L' ? y : cy + y;
        checkPoint(cx, cy);
        if (Math.abs(cx - prevX) < 1e-6) {
          expect(isOnHalfGrid(cx), `${label}: vertical edge x=${String(cx)} off 0.5 grid`).toBe(
            true,
          );
          expect(isOnHalfGrid(cy), `${label}: vertical endpoint y=${String(cy)} off 0.5 grid`).toBe(
            true,
          );
        }
        if (Math.abs(cy - prevY) < 1e-6) {
          expect(isOnHalfGrid(cy), `${label}: horizontal edge y=${String(cy)} off 0.5 grid`).toBe(
            true,
          );
          expect(
            isOnHalfGrid(cx),
            `${label}: horizontal endpoint x=${String(cx)} off 0.5 grid`,
          ).toBe(true);
        }
        break;
      }
      case 'H':
      case 'h': {
        const x = readNum();
        cx = cmd === 'H' ? x : cx + x;
        checkPoint(cx, cy);
        expect(isOnHalfGrid(cx), `${label}: H endpoint x=${String(cx)} off 0.5 grid`).toBe(true);
        expect(isOnHalfGrid(cy), `${label}: H edge y=${String(cy)} off 0.5 grid`).toBe(true);
        break;
      }
      case 'V':
      case 'v': {
        const y = readNum();
        cy = cmd === 'V' ? y : cy + y;
        checkPoint(cx, cy);
        expect(isOnHalfGrid(cx), `${label}: V edge x=${String(cx)} off 0.5 grid`).toBe(true);
        expect(isOnHalfGrid(cy), `${label}: V endpoint y=${String(cy)} off 0.5 grid`).toBe(true);
        break;
      }
      case 'C':
      case 'c': {
        const x1 = readNum();
        const y1 = readNum();
        const x2 = readNum();
        const y2 = readNum();
        const x = readNum();
        const y = readNum();
        const ax1 = cmd === 'C' ? x1 : cx + x1;
        const ay1 = cmd === 'C' ? y1 : cy + y1;
        const ax2 = cmd === 'C' ? x2 : cx + x2;
        const ay2 = cmd === 'C' ? y2 : cy + y2;
        cx = cmd === 'C' ? x : cx + x;
        cy = cmd === 'C' ? y : cy + y;
        checkPoint(ax1, ay1);
        checkPoint(ax2, ay2);
        checkPoint(cx, cy);
        break;
      }
      case 'S':
      case 's':
      case 'Q':
      case 'q': {
        const x1 = readNum();
        const y1 = readNum();
        const x = readNum();
        const y = readNum();
        const ax1 = cmd === 'S' || cmd === 'Q' ? x1 : cx + x1;
        const ay1 = cmd === 'S' || cmd === 'Q' ? y1 : cy + y1;
        cx = cmd === 'S' || cmd === 'Q' ? x : cx + x;
        cy = cmd === 'S' || cmd === 'Q' ? y : cy + y;
        checkPoint(ax1, ay1);
        checkPoint(cx, cy);
        break;
      }
      case 'T':
      case 't': {
        const x = readNum();
        const y = readNum();
        cx = cmd === 'T' ? x : cx + x;
        cy = cmd === 'T' ? y : cy + y;
        checkPoint(cx, cy);
        break;
      }
      case 'A':
      case 'a': {
        const rx = readNum();
        const ry = readNum();
        const rot = readNum();
        const largeArc = readNum();
        const sweep = readNum();
        const x = readNum();
        const y = readNum();
        const nx = cmd === 'A' ? x : cx + x;
        const ny = cmd === 'A' ? y : cy + y;
        const samples = sampleSvgArc(cx, cy, rx, ry, rot, largeArc, sweep, nx, ny);
        for (const [px, py] of samples) {
          checkPoint(px, py);
        }
        cx = nx;
        cy = ny;
        break;
      }
      case 'Z':
      case 'z': {
        cx = sx;
        cy = sy;
        break;
      }
      default:
        throw new Error(`${label}: unsupported path command "${cmd}"`);
    }
  }
}

describe('src/ui/icons/customGlyphs (G1 identity & Lucide geometry rules)', () => {
  it('matches every TSX component to its SVG master recursively and obeys root baseProps', () => {
    for (const { file, Component } of GLYPHS) {
      const masterTree = parseSvgTree(readMasterSvg(file));
      const renderedMarkup = renderToStaticMarkup(
        createElement(Component, { size: 24, strokeWidth: 1.75, 'aria-hidden': 'true' }),
      );
      const renderedTree = parseSvgTree(renderedMarkup);

      // Verify root baseProps on TSX output
      expect(renderedTree.attrs).toEqual({
        xmlns: 'http://www.w3.org/2000/svg',
        width: '24',
        height: '24',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.75',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        focusable: 'false',
        'aria-hidden': 'true',
      });

      // Verify entire normalized SVG tree (tags, attributes, text, children) matches master
      expect(serializeTree(renderedTree, new Set(['focusable']))).toBe(serializeTree(masterTree));
    }
  });

  it('forbids disallowed elements and child attributes anywhere in the SVG tree', () => {
    for (const { file, Component } of GLYPHS) {
      const rendered = parseSvgTree(
        renderToStaticMarkup(createElement(Component, { size: 24, strokeWidth: 1.75 })),
      );

      for (const attr of Object.keys(rendered.attrs)) {
        expect(FORBIDDEN_ROOT_ATTRS.has(attr), `${file}: forbidden root attr "${attr}"`).toBe(
          false,
        );
      }
      expect(rendered.attrs.fill).toBe('none');
      expect(rendered.text).toBe('');

      const descendants = walkDescendants(rendered);
      expect(descendants.length).toBeGreaterThan(0);

      for (const node of descendants) {
        expect(FORBIDDEN_ELEMENTS.has(node.tag), `${file}: forbidden element <${node.tag}>`).toBe(
          false,
        );
        expect(node.text, `${file}: unexpected text content in <${node.tag}>`).toBe('');
        for (const attr of Object.keys(node.attrs)) {
          expect(
            FORBIDDEN_CHILD_ATTRS.has(attr),
            `${file}: forbidden attr "${attr}" on <${node.tag}>`,
          ).toBe(false);
        }
      }
    }
  });

  it('keeps all coordinates, arcs, circles, and rects inside [2, 22], on 0.5 grid for axis-aligned edges, with <= 2 decimals', () => {
    for (const { file } of GLYPHS) {
      const tree = parseSvgTree(readMasterSvg(file));

      for (const child of walkDescendants(tree)) {
        if (child.tag === 'path') {
          expect(child.attrs.d).toBeTruthy();
          validatePathData(child.attrs.d ?? '', file);
        } else if (child.tag === 'circle') {
          for (const key of ['cx', 'cy', 'r'] as const) {
            const raw = child.attrs[key] ?? '';
            expect(hasAtMostTwoDecimals(raw), `${file}: circle ${key}="${raw}"`).toBe(true);
          }
          const cx = Number(child.attrs.cx);
          const cy = Number(child.attrs.cy);
          const r = Number(child.attrs.r);
          expect(inLiveArea(cx - r), `${file}: circle left out of [2, 22]`).toBe(true);
          expect(inLiveArea(cx + r), `${file}: circle right out of [2, 22]`).toBe(true);
          expect(inLiveArea(cy - r), `${file}: circle top out of [2, 22]`).toBe(true);
          expect(inLiveArea(cy + r), `${file}: circle bottom out of [2, 22]`).toBe(true);
        } else if (child.tag === 'rect') {
          for (const key of ['x', 'y', 'width', 'height', 'rx', 'ry'] as const) {
            const raw = child.attrs[key];
            if (raw !== undefined) {
              expect(hasAtMostTwoDecimals(raw), `${file}: rect ${key}="${raw}"`).toBe(true);
            }
          }
          const x = Number(child.attrs.x);
          const y = Number(child.attrs.y);
          const w = Number(child.attrs.width);
          const h = Number(child.attrs.height);
          expect(inLiveArea(x), `${file}: rect x out of [2, 22]`).toBe(true);
          expect(inLiveArea(y), `${file}: rect y out of [2, 22]`).toBe(true);
          expect(inLiveArea(x + w), `${file}: rect right out of [2, 22]`).toBe(true);
          expect(inLiveArea(y + h), `${file}: rect bottom out of [2, 22]`).toBe(true);
          expect(isOnHalfGrid(x), `${file}: rect x off 0.5 grid`).toBe(true);
          expect(isOnHalfGrid(y), `${file}: rect y off 0.5 grid`).toBe(true);
          expect(isOnHalfGrid(w), `${file}: rect width off 0.5 grid`).toBe(true);
          expect(isOnHalfGrid(h), `${file}: rect height off 0.5 grid`).toBe(true);

          // Lucide corner-radius rule: rx=2 for shapes >= 8 px, rx=1 below 8 px
          if (child.attrs.rx !== undefined) {
            const expectedRx = Math.min(w, h) >= 8 ? 2 : 1;
            expect(Number(child.attrs.rx), `${file}: rect rx violates Lucide rule`).toBe(
              expectedRx,
            );
          }
        }
      }
    }
  });

  it('renders distinct markup for every custom glyph', () => {
    const rendered = GLYPHS.map(({ Component }) =>
      renderToStaticMarkup(createElement(Component, { size: 24, strokeWidth: 1.75 })),
    );
    expect(new Set(rendered).size).toBe(GLYPHS.length);
  });
});
