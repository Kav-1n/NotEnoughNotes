/**
 * Recording 2D canvas context mock for unit-testing renderers in Node/jsdom without a real GPU canvas (ADR-0007 §4).
 * Records method calls and state mutations in order while maintaining a true `save()` / `restore()` state stack.
 */

export interface ContextStateSnapshot {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  lineDashOffset: number;
  lineDash: number[];
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: ImageSmoothingQuality;
  shadowBlur: number;
  shadowColor: string;
  shadowOffsetX: number;
  shadowOffsetY: number;
  filter: string;
  transform: [number, number, number, number, number, number];
}

export type RecordedCanvasEntry =
  | {
      readonly kind: 'call';
      readonly method: string;
      readonly args: readonly unknown[];
    }
  | {
      readonly kind: 'set';
      readonly prop: keyof Omit<ContextStateSnapshot, 'lineDash' | 'transform'>;
      readonly value: unknown;
    };

const STATE_PROPS = [
  'fillStyle',
  'strokeStyle',
  'globalAlpha',
  'globalCompositeOperation',
  'lineWidth',
  'lineCap',
  'lineJoin',
  'miterLimit',
  'lineDashOffset',
  'font',
  'textAlign',
  'textBaseline',
  'imageSmoothingEnabled',
  'imageSmoothingQuality',
  'shadowBlur',
  'shadowColor',
  'shadowOffsetX',
  'shadowOffsetY',
  'filter',
] as const;

type MutableStateProp = (typeof STATE_PROPS)[number];

function createDefaultState(): ContextStateSnapshot {
  return {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    lineDashOffset: 0,
    lineDash: [],
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    shadowBlur: 0,
    shadowColor: 'rgba(0, 0, 0, 0)',
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    filter: 'none',
    transform: [1, 0, 0, 1, 0, 0],
  };
}

function cloneState(state: ContextStateSnapshot): ContextStateSnapshot {
  return {
    ...state,
    lineDash: [...state.lineDash],
    transform: [...state.transform],
  };
}

function multiplyTransform(
  m1: [number, number, number, number, number, number],
  m2: [number, number, number, number, number, number],
): [number, number, number, number, number, number] {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export interface RecordingContextOptions {
  readonly width?: number;
  readonly height?: number;
}

export class RecordingContext2D {
  public readonly canvas: { width: number; height: number };
  private state: ContextStateSnapshot = createDefaultState();
  private readonly stack: ContextStateSnapshot[] = [];
  private readonly entries: RecordedCanvasEntry[] = [];

  public fillStyle!: string | CanvasGradient | CanvasPattern;
  public strokeStyle!: string | CanvasGradient | CanvasPattern;
  public globalAlpha!: number;
  public globalCompositeOperation!: GlobalCompositeOperation;
  public lineWidth!: number;
  public lineCap!: CanvasLineCap;
  public lineJoin!: CanvasLineJoin;
  public miterLimit!: number;
  public lineDashOffset!: number;
  public font!: string;
  public textAlign!: CanvasTextAlign;
  public textBaseline!: CanvasTextBaseline;
  public imageSmoothingEnabled!: boolean;
  public imageSmoothingQuality!: ImageSmoothingQuality;
  public shadowBlur!: number;
  public shadowColor!: string;
  public shadowOffsetX!: number;
  public shadowOffsetY!: number;
  public filter!: string;

  public constructor(options: RecordingContextOptions = {}) {
    this.canvas = {
      width: options.width ?? 512,
      height: options.height ?? 512,
    };

    for (const prop of STATE_PROPS) {
      this.defineStateProperty(prop);
    }
  }

  private defineStateProperty(prop: MutableStateProp): void {
    Object.defineProperty(this, prop, {
      enumerable: true,
      configurable: false,
      get: (): unknown => this.state[prop],
      set: (value: unknown): void => {
        (this.state as unknown as Record<string, unknown>)[prop] = value;
        this.entries.push({ kind: 'set', prop, value });
      },
    });
  }

  private record(method: string, args: readonly unknown[]): void {
    this.entries.push({ kind: 'call', method, args });
  }

  public get log(): readonly RecordedCanvasEntry[] {
    return this.entries;
  }

  public calls(method?: string): readonly Extract<RecordedCanvasEntry, { kind: 'call' }>[] {
    const allCalls = this.entries.filter(
      (entry): entry is Extract<RecordedCanvasEntry, { kind: 'call' }> => entry.kind === 'call',
    );
    return method === undefined ? allCalls : allCalls.filter((entry) => entry.method === method);
  }

  public reset(): void {
    this.entries.length = 0;
    this.stack.length = 0;
    this.state = createDefaultState();
  }

  public save(): void {
    this.stack.push(cloneState(this.state));
    this.record('save', []);
  }

  public restore(): void {
    const prev = this.stack.pop();
    if (prev !== undefined) {
      this.state = prev;
    }
    this.record('restore', []);
  }

  public scale(x: number, y: number): void {
    this.state.transform = multiplyTransform(this.state.transform, [x, 0, 0, y, 0, 0]);
    this.record('scale', [x, y]);
  }

  public rotate(angle: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.state.transform = multiplyTransform(this.state.transform, [cos, sin, -sin, cos, 0, 0]);
    this.record('rotate', [angle]);
  }

  public translate(x: number, y: number): void {
    this.state.transform = multiplyTransform(this.state.transform, [1, 0, 0, 1, x, y]);
    this.record('translate', [x, y]);
  }

  public transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.state.transform = multiplyTransform(this.state.transform, [a, b, c, d, e, f]);
    this.record('transform', [a, b, c, d, e, f]);
  }

  public setTransform(
    aOrMatrix?: number | DOMMatrix2DInit,
    b?: number,
    c?: number,
    d?: number,
    e?: number,
    f?: number,
  ): void {
    if (typeof aOrMatrix === 'number') {
      this.state.transform = [aOrMatrix, b ?? 0, c ?? 0, d ?? 1, e ?? 0, f ?? 0];
      this.record('setTransform', [aOrMatrix, b ?? 0, c ?? 0, d ?? 1, e ?? 0, f ?? 0]);
      return;
    }
    const init = aOrMatrix ?? {};
    const next: [number, number, number, number, number, number] = [
      init.a ?? init.m11 ?? 1,
      init.b ?? init.m12 ?? 0,
      init.c ?? init.m21 ?? 0,
      init.d ?? init.m22 ?? 1,
      init.e ?? init.m41 ?? 0,
      init.f ?? init.m42 ?? 0,
    ];
    this.state.transform = next;
    this.record('setTransform', [aOrMatrix]);
  }

  public resetTransform(): void {
    this.state.transform = [1, 0, 0, 1, 0, 0];
    this.record('resetTransform', []);
  }

  public getTransform(): { a: number; b: number; c: number; d: number; e: number; f: number } {
    const [a, b, c, d, e, f] = this.state.transform;
    return { a, b, c, d, e, f };
  }

  public clearRect(x: number, y: number, w: number, h: number): void {
    this.record('clearRect', [x, y, w, h]);
  }

  public fillRect(x: number, y: number, w: number, h: number): void {
    this.record('fillRect', [x, y, w, h]);
  }

  public strokeRect(x: number, y: number, w: number, h: number): void {
    this.record('strokeRect', [x, y, w, h]);
  }

  public beginPath(): void {
    this.record('beginPath', []);
  }

  public closePath(): void {
    this.record('closePath', []);
  }

  public moveTo(x: number, y: number): void {
    this.record('moveTo', [x, y]);
  }

  public lineTo(x: number, y: number): void {
    this.record('lineTo', [x, y]);
  }

  public quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.record('quadraticCurveTo', [cpx, cpy, x, y]);
  }

  public bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number,
  ): void {
    this.record('bezierCurveTo', [cp1x, cp1y, cp2x, cp2y, x, y]);
  }

  public arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise = false,
  ): void {
    this.record('arc', [x, y, radius, startAngle, endAngle, counterclockwise]);
  }

  public arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.record('arcTo', [x1, y1, x2, y2, radius]);
  }

  public ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise = false,
  ): void {
    this.record('ellipse', [
      x,
      y,
      radiusX,
      radiusY,
      rotation,
      startAngle,
      endAngle,
      counterclockwise,
    ]);
  }

  public rect(x: number, y: number, w: number, h: number): void {
    this.record('rect', [x, y, w, h]);
  }

  public roundRect(
    x: number,
    y: number,
    w: number,
    h: number,
    radii?: number | DOMPointInit | readonly (number | DOMPointInit)[],
  ): void {
    this.record('roundRect', radii === undefined ? [x, y, w, h] : [x, y, w, h, radii]);
  }

  public fill(...args: unknown[]): void {
    this.record('fill', args);
  }

  public stroke(...args: unknown[]): void {
    this.record('stroke', args);
  }

  public clip(...args: unknown[]): void {
    this.record('clip', args);
  }

  public setLineDash(segments: Iterable<number>): void {
    const arr = [...segments];
    this.state.lineDash = arr;
    this.record('setLineDash', [arr]);
  }

  public getLineDash(): number[] {
    return [...this.state.lineDash];
  }

  public drawImage(...args: unknown[]): void {
    this.record('drawImage', args);
  }

  public fillText(text: string, x: number, y: number, maxWidth?: number): void {
    this.record('fillText', maxWidth === undefined ? [text, x, y] : [text, x, y, maxWidth]);
  }

  public strokeText(text: string, x: number, y: number, maxWidth?: number): void {
    this.record('strokeText', maxWidth === undefined ? [text, x, y] : [text, x, y, maxWidth]);
  }

  public measureText(text: string): TextMetrics {
    this.record('measureText', [text]);
    return { width: text.length * 6 } as TextMetrics;
  }

  public asCanvasContext(): CanvasRenderingContext2D {
    return this as unknown as CanvasRenderingContext2D;
  }
}

export function createRecordingContext(options?: RecordingContextOptions): RecordingContext2D {
  return new RecordingContext2D(options);
}
