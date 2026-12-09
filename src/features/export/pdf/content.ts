/**
 * Content-stream writing for the PDF exporter (B7 item 9): raw operators with 0.1 pt coordinates (ADR-0005 §3), a
 * small graphics-state cache so repeated colours and widths are written once, and the page-resource helpers. Worker
 * code: no DOM.
 */

/** Coordinates beyond this are clamped (no page comes near it; it keeps `String(n)` out of exponent form). */
const MAX_ABS = 1e6;

/** The scales of `num`'s fast path, 0 to 5 decimals. */
const POW10: readonly number[] = [1, 10, 100, 1000, 10000, 100000];

/**
 * `v` rounded to `digits` decimals, without a trailing `.0` or `-0`: the string `String(k / 10^digits)` for
 * `k = round(v · 10^digits)`. For 0 to 5 decimals it is put together from `k`'s integer part and its zero-padded
 * fraction, which is the same string (|k| ≤ 10^11 < 2^53, so both parts are exact, and the shortest decimal that
 * reads back as the double `k / 10^digits` is that decimal itself) without the shortest-round-trip search that
 * `String` runs on a fraction. The exporter writes every coordinate through here.
 */
export function num(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '0';
  const clamped = Math.max(-MAX_ABS, Math.min(MAX_ABS, v));
  const f = POW10[digits];
  if (f === undefined) {
    const scale = 10 ** digits;
    const r = Math.round(clamped * scale) / scale;
    return r === 0 ? '0' : String(r);
  }
  const k = Math.round(clamped * f);
  if (k === 0) return '0';
  const a = k < 0 ? -k : k;
  const whole = Math.floor(a / f);
  const frac = a - whole * f;
  let s = String(whole);
  if (frac !== 0) {
    let fs = String(frac);
    while (fs.length < digits) fs = `0${fs}`;
    let end = fs.length;
    while (fs.charCodeAt(end - 1) === 48) end--;
    s += `.${fs.slice(0, end)}`;
  }
  return k < 0 ? `-${s}` : s;
}

/** A 2-D affine matrix `[a b c d e f]` (x' = a·x + c·y + e, y' = b·x + d·y + f), PDF and canvas order. */
export type Mat = readonly [number, number, number, number, number, number];

export const IDENTITY_MAT: Mat = [1, 0, 0, 1, 0, 0];

/** `m` then `n` (row vectors: p · m · n). */
export function mulMat(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

export function applyMat(m: Mat, x: number, y: number): readonly [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Rotation by `rot` radians (clockwise on a y-down page) about the centre of `frame`. */
export function frameMat(frame: {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}): Mat {
  if (frame.rot === 0 || !Number.isFinite(frame.rot)) return IDENTITY_MAT;
  const cx = frame.x + frame.w / 2;
  const cy = frame.y + frame.h / 2;
  const cos = Math.cos(frame.rot);
  const sin = Math.sin(frame.rot);
  return mulMat(mulMat([1, 0, 0, 1, -cx, -cy], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, cx, cy]);
}

export function matOp(m: Mat): string {
  return `${num(m[0], 5)} ${num(m[1], 5)} ${num(m[2], 5)} ${num(m[3], 5)} ${num(m[4], 2)} ${num(m[5], 2)} cm`;
}

const HEX6 = /^#([0-9a-fA-F]{6})$/;

/** `#RRGGBB` → `r g b` in 0..1 with three decimals (black for anything else). */
export function rgbComponents(hex: string): string {
  const m = HEX6.exec(hex);
  if (m === null) return '0 0 0';
  const v = parseInt(m[1] ?? '000000', 16);
  return `${num(((v >> 16) & 255) / 255, 3)} ${num(((v >> 8) & 255) / 255, 3)} ${num((v & 255) / 255, 3)}`;
}

interface GraphicsState {
  fill: string;
  stroke: string;
  lineWidth: number;
  gs: string;
  dash: string;
  cap: number;
  join: number;
}

/** An operator list with a graphics-state cache; `save`/`restore` keep the cache in step with `q`/`Q`. */
export class ContentWriter {
  private readonly parts: string[] = [];
  private state: GraphicsState = {
    fill: '',
    stroke: '',
    lineWidth: 1,
    gs: '',
    dash: '',
    cap: 0,
    join: 0,
  };
  private readonly stack: GraphicsState[] = [];

  op(text: string): void {
    this.parts.push(text);
  }

  save(): void {
    this.parts.push('q');
    this.stack.push({ ...this.state });
  }

  restore(): void {
    this.parts.push('Q');
    this.state = this.stack.pop() ?? this.state;
  }

  fill(rgb: string): void {
    if (this.state.fill === rgb) return;
    this.state.fill = rgb;
    this.parts.push(`${rgbComponents(rgb)} rg`);
  }

  stroke(rgb: string): void {
    if (this.state.stroke === rgb) return;
    this.state.stroke = rgb;
    this.parts.push(`${rgbComponents(rgb)} RG`);
  }

  lineWidth(width: number): void {
    if (this.state.lineWidth === width) return;
    this.state.lineWidth = width;
    this.parts.push(`${num(width, 2)} w`);
  }

  /** An ExtGState by resource name ('' = none set since the last `save`). */
  gs(name: string): void {
    if (this.state.gs === name) return;
    this.state.gs = name;
    this.parts.push(`${name} gs`);
  }

  dash(pattern: string): void {
    if (this.state.dash === pattern) return;
    this.state.dash = pattern;
    this.parts.push(pattern === '' ? '[] 0 d' : `[${pattern}] 0 d`);
  }

  lineCap(cap: 0 | 1): void {
    if (this.state.cap === cap) return;
    this.state.cap = cap;
    this.parts.push(`${String(cap)} J`);
  }

  /** Line join (`j`): 0 miter (the PDF default), 1 round, 2 bevel. */
  lineJoin(join: 0 | 1 | 2): void {
    if (this.state.join === join) return;
    this.state.join = join;
    this.parts.push(`${String(join)} j`);
  }

  get length(): number {
    return this.parts.length;
  }

  /** The operators as bytes (all ASCII). */
  bytes(): Uint8Array<ArrayBuffer> {
    return new TextEncoder().encode(this.parts.join('\n'));
  }
}
