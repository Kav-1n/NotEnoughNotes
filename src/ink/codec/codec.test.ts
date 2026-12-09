import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CODEC_VERSION,
  FLAG,
  HEADER_BYTES,
  MAX_SAMPLES,
  decodeStroke,
  encodeStroke,
  type DecodeResult,
} from './index';
import { MAX_VARINT_BYTES, ByteWriter, readVarint, unzigzag, zigzag } from './varint';
import { HALF_PI, TWO_PI, MAX_ABS_POSITION, quantAngle } from '../quant';
import type { ShapeFit, StrokeData } from '../types';
import { INK_SEED, makeStroke, strokeArb } from '@/test/ink/fixtures';

const RUNS = { seed: INK_SEED, numRuns: 300 };

function hex(b: Uint8Array): string {
  return Array.from(b, (v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

function fromHex(s: string): Uint8Array {
  return Uint8Array.from(
    s
      .trim()
      .split(/\s+/)
      .map((h) => parseInt(h, 16)),
  );
}

function decodeOk(b: Uint8Array): StrokeData {
  const r = decodeStroke(b);
  if (!r.ok) throw new Error(`decode failed: ${r.reason}`);
  return r.stroke;
}

/** Decodes and checks D3: no throw, `{ ok: false }`, the input bytes untouched. */
function expectFail(b: Uint8Array, reason?: string): void {
  const copy = b.slice();
  let r: DecodeResult | undefined;
  expect(() => (r = decodeStroke(b))).not.toThrow();
  expect(r?.ok).toBe(false);
  if (reason !== undefined && r !== undefined && !r.ok) expect(r.reason).toBe(reason);
  expect(b).toEqual(copy);
}

/** The minimal record, derived by hand from the layout (see the first golden test). */
const MINIMAL = makeStroke({ x: [0, 1], y: [0, -0.5], t: [0, 8] });
const MINIMAL_HEX =
  '01 01 00 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00 02 00 80 01 00 3F 20';

/** A record with every optional block, for the corruption tests. */
const FULL = makeStroke({
  tool: 2,
  style: { color: '#9373D1CC', width: 3.5, stabiliser: 40, dashed: true, nibAngle: 30.25 },
  x: [10, 10.5, 12, 15.25, 15],
  y: [-4, -3, -1.5, 0, 2],
  t: [100, 104, 108.25, 112.5, 130],
  pressure: [0, 0.2, 0.5, 0.9, 1],
  altitude: [0.2, 0.4, 0.6, 0.8, 1.2],
  azimuth: [6.1, 0.1, 0.3, 6.2, 3],
  twist: [0, 1, 2, 3, 6.27],
  audio: { recordingId: 'AbCdEfGh_-012345', offsetMs: 123456 },
  shape: { kind: 1, params: [10, -4, 15, 2] },
});

describe('varint and zigzag', () => {
  it('round-trips minimal LEB128 up to MAX_SAFE_INTEGER', () => {
    for (const v of [
      0,
      1,
      127,
      128,
      300,
      16383,
      16384,
      2 ** 31,
      2 ** 32 + 5,
      Number.MAX_SAFE_INTEGER,
    ]) {
      const w = new ByteWriter(1);
      w.varuint(v);
      const b = w.finish();
      expect(b.length).toBeLessThanOrEqual(MAX_VARINT_BYTES);
      expect(readVarint(b, 0)).toEqual({ ok: true, value: v, next: b.length });
      if (b.length > 1) expect(b[b.length - 1]).not.toBe(0);
    }
  });

  it('zigzag is a bijection on safe integers', () => {
    expect([0, -1, 1, -2, 2].map(zigzag)).toEqual([0, 1, 2, 3, 4]);
    fc.assert(
      fc.property(fc.integer({ min: -(2 ** 51), max: 2 ** 51 }), (n) => {
        expect(unzigzag(zigzag(n))).toBe(n);
      }),
      RUNS,
    );
  });

  it('rejects truncated, overlong, too long and unsafe varints', () => {
    expect(readVarint(fromHex('80'), 0)).toEqual({ ok: false, reason: 'truncated' });
    expect(readVarint(new Uint8Array(0), 0)).toEqual({ ok: false, reason: 'truncated' });
    expect(readVarint(fromHex('80 00'), 0)).toEqual({ ok: false, reason: 'bad-varint' });
    expect(readVarint(fromHex('81 80 00'), 0)).toEqual({ ok: false, reason: 'bad-varint' });
    expect(readVarint(fromHex('80 80 80 80 80 80 80 80 01'), 0)).toEqual({
      ok: false,
      reason: 'bad-varint',
    });
    // 2^53 needs 8 bytes and is above MAX_SAFE_INTEGER.
    expect(readVarint(fromHex('80 80 80 80 80 80 80 10'), 0)).toEqual({
      ok: false,
      reason: 'bad-varint',
    });
  });

  it('the writer grows from any capacity', () => {
    const w = new ByteWriter(1);
    for (let i = 0; i < 100; i++) w.u32(i);
    w.f32(1.5);
    w.raw(new Uint8Array([1, 2, 3]));
    expect(w.finish().length).toBe(407);
  });
});

describe('golden byte vectors', () => {
  it('the minimal record matches the hand-derived layout', () => {
    // version 1 | tool 1 | flags 0000 | algorithm 1 | stabiliser 0 | nib FFFF (auto)
    // colour 19 18 20 FF | width f32 2 = 00 00 00 40 | ms 1 765 000 000 000 = 0x019A_F232B200
    // as u32 LE 00 B2 32 F2 + u16 9A 01 | counter 07 00 | count 02
    // x: 0 → 00; +64 → zigzag 128 → 80 01 | y: 0 → 00; −32 → zigzag 63 → 3F | dt: 8 ms → 32 → 20
    expect(hex(encodeStroke(MINIMAL))).toBe(MINIMAL_HEX);
    expect(decodeOk(fromHex(MINIMAL_HEX))).toEqual(MINIMAL);
  });

  const header = (tool: string, flags: string): string =>
    `01 ${tool} ${flags} 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00`;
  const one = { x: [1], y: [2], t: [0] };
  const cases: { name: string; stroke: StrokeData; hex: string }[] = [
    {
      name: 'pressure (bit 0)',
      stroke: makeStroke({ x: [0, 0], y: [0, 0], t: [0, 1], pressure: [0.5, 1] }),
      // pressure: first byte 128 (0x80), then +127 → zigzag 254 → FE 01
      hex: `${header('01', '01 00')} 02 00 00 00 00 04 80 FE 01`,
    },
    {
      name: 'angles (bit 1)',
      stroke: makeStroke({ ...one, altitude: [HALF_PI], azimuth: [Math.PI] }),
      hex: `${header('01', '02 00')} 01 80 01 80 02 FF 80`,
    },
    {
      name: 'twist (bit 2)',
      stroke: makeStroke({ ...one, twist: [TWO_PI - 0.01] }),
      // 0.01 rad below a full turn rounds to code 256 ≡ 0
      hex: `${header('01', '04 00')} 01 80 01 80 02 00`,
    },
    {
      name: 'simulated (bit 3)',
      stroke: makeStroke({ ...one, pressureMode: 'simulated' }),
      hex: `${header('01', '08 00')} 01 80 01 80 02`,
    },
    {
      name: 'audio (bit 5)',
      stroke: makeStroke({ ...one, audio: { recordingId: 'AAAAAAAAAAAAAAA_', offsetMs: 258 } }),
      hex: `${header('01', '20 00')} 00 00 00 00 00 00 00 00 00 00 00 3F 02 01 00 00 01 80 01 80 02`,
    },
    {
      name: 'dashed (bit 6)',
      stroke: makeStroke({ ...one, style: { dashed: true } }),
      hex: `${header('01', '40 00')} 01 80 01 80 02`,
    },
    {
      name: 'tool 6 (tape)',
      stroke: makeStroke({ ...one, tool: 6 }),
      hex: `${header('06', '00 00')} 01 80 01 80 02`,
    },
  ];
  const shapeCases: { kind: ShapeFit['kind']; params: number[]; hex: string }[] = [
    { kind: 1, params: [0, 0, 1, 1], hex: '01 04 00 00 00 00 00 00 00 00 00 00 80 3F 00 00 80 3F' },
    {
      kind: 2,
      params: [0, 0, 1, 0, 1, 1],
      hex: '02 06 00 00 00 00 00 00 00 00 00 00 80 3F 00 00 00 00 00 00 80 3F 00 00 80 3F',
    },
    {
      kind: 3,
      params: [0, 0, 2, 0, 0, 2],
      hex: '03 06 00 00 00 00 00 00 00 00 00 00 00 40 00 00 00 00 00 00 00 00 00 00 00 40',
    },
    {
      kind: 4,
      params: [1, 1, 2, 2, 0],
      hex: '04 05 00 00 80 3F 00 00 80 3F 00 00 00 40 00 00 00 40 00 00 00 00',
    },
    {
      kind: 5,
      params: [1, 1, 2, 1, -0.5],
      hex: '05 05 00 00 80 3F 00 00 80 3F 00 00 00 40 00 00 80 3F 00 00 00 BF',
    },
    {
      kind: 6,
      params: [0, 0, 1, 0, 1, 1, 0, 1],
      hex: '06 08 00 00 00 00 00 00 00 00 00 00 80 3F 00 00 00 00 00 00 80 3F 00 00 80 3F 00 00 00 00 00 00 80 3F',
    },
  ];
  for (const s of shapeCases) {
    cases.push({
      name: `shape kind ${String(s.kind)} (bit 4)`,
      stroke: makeStroke({ ...one, shape: { kind: s.kind, params: s.params } }),
      hex: `${header('01', '10 00')} ${s.hex} 01 80 01 80 02`,
    });
  }

  for (const c of cases) {
    it(c.name, () => {
      const b = encodeStroke(c.stroke);
      expect(hex(b)).toBe(c.hex);
      expect(hex(encodeStroke(decodeOk(b)))).toBe(c.hex);
    });
  }

  it('every flag at once, in plane order', () => {
    const b = encodeStroke(FULL);
    expect(b[0]).toBe(CODEC_VERSION);
    expect(b[2]).toBe(
      FLAG.pressure | FLAG.angles | FLAG.twist | FLAG.shape | FLAG.audio | FLAG.dashed,
    );
    // Checked by hand, block by block:
    // header  01 | 02 | flags 0x77 | 01 | 0x28 = 40 | nib 3025 = D1 0B | 93 73 D1 CC | f32 3.5 | HLC
    // audio   'AbCd' 'EfGh' '_-01' '2345' → 01 B0 9D | 11 F1 A1 | FF ED 35 | DB 7E 39 | 123456 LE
    // shape   kind 01, 4 params: f32 10, -4, 15, 2 | count 05
    // x ×64   640 +32 +96 +208 −16 → zigzag 1280 64 192 416 31 → 80 0A | 40 | C0 01 | A0 03 | 1F
    // y ×64   −256 +64 +96 +96 +128 → 511 128 192 192 256 → FF 03 | 80 01 | C0 01 | C0 01 | 80 02
    // t ×4    0 16 33 50 120 → steps 16 17 17 70 → 10 11 11 46
    // p ×255  0 51 128 230 255 (half up) → 00 | +51 +77 +102 +25 → 66 | 9A 01 | CC 01 | 32
    // alt     codes 32 65 97 130 195 → 20 | +33 +32 +33 +65 → 42 40 42 82 01
    // az      codes 249 4 12 253 122 → F9 | wrapped +11 +8 −15 +125 → 16 10 1D FA 01
    // twist   codes 0 41 81 122 255 → 00 | +41 +40 +41 −123 → 52 50 52 F5 01
    expect(hex(b)).toBe(
      '01 02 77 00 01 28 D1 0B 93 73 D1 CC 00 00 60 40 00 B2 32 F2 9A 01 07 00 01 B0 9D 11 F1 A1 FF ED 35 DB 7E 39 40 E2 01 00 01 04 00 00 20 41 00 00 80 C0 00 00 70 41 00 00 00 40 05 80 0A 40 C0 01 A0 03 1F FF 03 80 01 C0 01 C0 01 80 02 10 11 11 46 00 66 9A 01 CC 01 32 20 42 40 42 82 01 F9 16 10 1D FA 01 00 52 50 52 F5 01',
    );
    expect(encodeStroke(decodeOk(b))).toEqual(b);
  });
});

describe('round trip', () => {
  it('quantisation errors stay within half a grid step', () => {
    fc.assert(
      fc.property(strokeArb, (s) => {
        const d = decodeOk(encodeStroke(s));
        const n = s.samples.x.length;
        expect(d.samples.x.length).toBe(n);
        const t0 = s.samples.t[0] ?? 0;
        for (let i = 0; i < n; i++) {
          expect(Math.abs((d.samples.x[i] ?? 0) - (s.samples.x[i] ?? 0))).toBeLessThanOrEqual(
            1 / 128,
          );
          expect(Math.abs((d.samples.y[i] ?? 0) - (s.samples.y[i] ?? 0))).toBeLessThanOrEqual(
            1 / 128,
          );
          expect(
            Math.abs((d.samples.t[i] ?? 0) - ((s.samples.t[i] ?? 0) - t0)),
          ).toBeLessThanOrEqual(1 / 8);
          if (s.samples.pressure !== undefined) {
            expect(
              Math.abs((d.samples.pressure?.[i] ?? 0) - (s.samples.pressure[i] ?? 0)),
            ).toBeLessThanOrEqual(1 / 510 + 1e-15);
          }
          if (s.samples.altitude !== undefined) {
            expect(
              Math.abs((d.samples.altitude?.[i] ?? 0) - (s.samples.altitude[i] ?? 0)),
            ).toBeLessThanOrEqual(HALF_PI / 510 + 1e-12);
          }
          for (const k of ['azimuth', 'twist'] as const) {
            const src = s.samples[k];
            if (src !== undefined) {
              const diff = Math.abs((d.samples[k]?.[i] ?? 0) - (src[i] ?? 0)) % TWO_PI;
              expect(Math.min(diff, TWO_PI - diff)).toBeLessThanOrEqual(TWO_PI / 512 + 1e-12);
            }
          }
        }
        expect(d.tool).toBe(s.tool);
        expect(d.style).toEqual({ ...s.style, width: Math.fround(s.style.width) });
        expect(d.createdAt).toEqual(s.createdAt);
        expect(d.audio).toEqual(s.audio);
        expect(d.pressureMode).toBe(s.pressureMode);
        if (s.shape !== undefined) {
          expect(d.shape?.kind).toBe(s.shape.kind);
          expect(d.shape?.params).toEqual(s.shape.params.map((v) => Math.fround(v)));
        } else {
          expect(d.shape).toBeUndefined();
        }
      }),
      RUNS,
    );
  });

  it('encode(decode(b)) = b for every valid record; timestamps are monotone from 0', () => {
    fc.assert(
      fc.property(strokeArb, (s) => {
        const b = encodeStroke(s);
        const d = decodeOk(b);
        expect(encodeStroke(d)).toEqual(b);
        expect(d.samples.t[0]).toBe(0);
        for (let i = 1; i < d.samples.t.length; i++) {
          expect(d.samples.t[i] ?? 0).toBeGreaterThanOrEqual(d.samples.t[i - 1] ?? 0);
        }
      }),
      RUNS,
    );
  });

  it('decoded values are fixed points of the grid (decode ∘ encode is idempotent)', () => {
    fc.assert(
      fc.property(strokeArb, (s) => {
        const d1 = decodeOk(encodeStroke(s));
        const d2 = decodeOk(encodeStroke(d1));
        expect(d2).toEqual(d1);
      }),
      RUNS,
    );
  });

  it('negative time steps clamp to 0 and angles wrap', () => {
    const s = makeStroke({
      x: [0, 1, 2],
      y: [0, 0, 0],
      t: [50, 40, 60],
      azimuth: [-0.1, TWO_PI + 0.1, 3],
      altitude: [-1, 9, 1],
      pressure: [-1, 2, 0.5],
    });
    const d = decodeOk(encodeStroke(s));
    expect(Array.from(d.samples.t)).toEqual([0, 0, 10]);
    expect(d.samples.altitude?.[0]).toBe(0);
    expect(d.samples.altitude?.[1]).toBe(HALF_PI);
    expect(d.samples.pressure?.[0]).toBe(0);
    expect(d.samples.pressure?.[1]).toBe(1);
    expect(quantAngle(d.samples.azimuth?.[0] ?? 0)).toBe(quantAngle(-0.1));
  });

  it('decoding never aliases the input', () => {
    const b = encodeStroke(FULL);
    const d = decodeOk(b);
    b.fill(0);
    expect(d.samples.x[0]).toBe(10);
  });

  it('reads from a subarray view at an offset', () => {
    const b = encodeStroke(FULL);
    const big = new Uint8Array(b.length + 7);
    big.set(b, 3);
    expect(decodeOk(big.subarray(3, 3 + b.length))).toEqual(decodeOk(b));
  });
});

describe('the encoder refuses what it cannot store', () => {
  const bad = (p: Partial<StrokeData>, samples?: Partial<StrokeData['samples']>): StrokeData => ({
    ...MINIMAL,
    ...p,
    samples: { ...MINIMAL.samples, ...samples },
  });
  it.each([
    ['unsupported algorithmVersion', bad({ algorithmVersion: 2 })],
    ['ms beyond u48', bad({ createdAt: { ms: 2 ** 48, counter: 0 } })],
    ['fractional counter', bad({ createdAt: { ms: 0, counter: 0.5 } })],
    ['bad recording id', bad({ audio: { recordingId: 'short', offsetMs: 0 } })],
    ['offset beyond u32', bad({ audio: { recordingId: 'AAAAAAAAAAAAAAAA', offsetMs: 2 ** 32 } })],
    ['width that overflows f32', bad({ style: { ...MINIMAL.style, width: 1e39 } })],
    ['bad shape count', bad({ shape: { kind: 1, params: [0, 0, 1] } })],
    ['non-finite shape value as f32', bad({ shape: { kind: 1, params: [0, 0, 1, 1e39] } })],
    ['negative ellipse radius', bad({ shape: { kind: 5, params: [0, 0, -1, 1, 0] } })],
    ['position beyond 2^44 pt', bad({}, { x: Float64Array.from([0, MAX_ABS_POSITION * 2]) })],
    [
      'too many samples',
      makeStroke({
        x: new Array<number>(MAX_SAMPLES + 1).fill(0),
        y: new Array<number>(MAX_SAMPLES + 1).fill(0),
      }),
    ],
    ['a duration beyond 2^53 quarter-ms', bad({}, { t: Float64Array.from([0, 2 ** 52]) })],
  ])('%s', (_, s) => {
    expect(() => encodeStroke(s)).toThrow();
  });
});

/** Overwrites bytes of a copy. */
function patch(b: Uint8Array, at: number, ...bytes: number[]): Uint8Array {
  const c = b.slice();
  c.set(bytes, at);
  return c;
}

describe('[D3] the decoder is total', () => {
  const base = encodeStroke(MINIMAL);

  it('versions 0 and 2–255', () => {
    for (let v = 0; v < 256; v++) {
      if (v !== 1) expectFail(patch(base, 0, v), 'unknown-version');
    }
  });

  it('tools 0 and 7–255', () => {
    for (let v = 0; v < 256; v++) {
      if (v < 1 || v > 6) expectFail(patch(base, 1, v), 'unknown-tool');
    }
    for (let v = 1; v <= 6; v++) expect(decodeStroke(patch(base, 1, v)).ok).toBe(true);
  });

  it('reserved flag bits 9–15 (bits 7 filled and 8 dotted decode since C6a)', () => {
    for (let bit = 9; bit < 16; bit++) {
      for (const f of [1 << bit, (1 << bit) | FLAG.filled | FLAG.dotted]) {
        expectFail(patch(base, 2, f & 0xff, f >> 8), 'unknown-flags');
      }
    }
    for (const f of [FLAG.filled, FLAG.dotted, FLAG.filled | FLAG.dotted]) {
      const d = decodeOk(patch(base, 2, f & 0xff, f >> 8));
      expect(d.style.filled).toBe((f & FLAG.filled) !== 0 ? true : undefined);
      expect(d.style.dotted).toBe((f & FLAG.dotted) !== 0 ? true : undefined);
    }
  });

  it('conflicting flags: a pressure plane and simulated pressure', () => {
    const p = encodeStroke(makeStroke({ x: [0], y: [0], t: [0], pressure: [1] }));
    expectFail(patch(p, 2, FLAG.pressure | FLAG.simulated), 'bad-flags');
  });

  it('unknown algorithm versions', () => {
    for (const v of [0, 2, 3, 128, 255]) expectFail(patch(base, 4, v), 'unsupported-algorithm');
  });

  it('header values out of range', () => {
    expectFail(patch(base, 5, 101), 'bad-header');
    expectFail(patch(base, 5, 255), 'bad-header');
    expectFail(patch(base, 6, 0x50, 0x46), 'bad-header'); // nib 18000
    expectFail(patch(base, 6, 0xfe, 0xff), 'bad-header'); // nib 0xFFFE
    expect(decodeStroke(patch(base, 6, 0x4f, 0x46)).ok).toBe(true); // nib 17999
    expectFail(patch(base, 12, 0, 0, 0, 0), 'bad-header'); // width 0
    expectFail(patch(base, 12, 0, 0, 0, 0x80), 'bad-header'); // width −0
    expectFail(patch(base, 12, 0, 0, 0x80, 0xbf), 'bad-header'); // width −1
    expectFail(patch(base, 12, 0, 0, 0x80, 0x7f), 'bad-header'); // width +∞
    expectFail(patch(base, 12, 0, 0, 0xc0, 0x7f), 'bad-header'); // width NaN
  });

  /** `base` with a shape block of `kind`, `n` and raw `body` bytes spliced in. */
  const withShape = (kind: number, n: number, body: number[] = []): Uint8Array => {
    const h = patch(base.slice(0, HEADER_BYTES), 2, FLAG.shape);
    return Uint8Array.from([...h, kind, n, ...body, ...base.slice(HEADER_BYTES)]);
  };
  /** The little-endian f32 bytes of `v`. */
  const f32 = (v: number): number[] => Array.from(new Uint8Array(Float32Array.of(v).buffer));

  it('bad shape kinds and counts', () => {
    for (const kind of [0, 7, 255])
      expectFail(withShape(kind, 4, new Array<number>(16).fill(0)), 'bad-shape');
    const badCounts: [number, number[]][] = [
      [1, [0, 2, 3, 5, 6, 255]],
      [2, [0, 2, 4, 5, 7, 255, 256 - 1]],
      [3, [4, 5, 7, 8]],
      [4, [4, 6]],
      [5, [4, 6]],
      [6, [6, 7, 9, 18, 255]],
    ];
    for (const [kind, ns] of badCounts) {
      for (const n of ns)
        expectFail(withShape(kind, n, new Array<number>(4 * n).fill(0)), 'bad-shape');
    }
    // Non-finite parameters and negative sizes.
    expectFail(withShape(1, 4, [...f32(NaN), ...f32(0), ...f32(0), ...f32(0)]), 'bad-shape');
    expectFail(withShape(1, 4, [...f32(Infinity), ...f32(0), ...f32(0), ...f32(0)]), 'bad-shape');
    expectFail(
      withShape(4, 5, [...f32(0), ...f32(0), ...f32(-1), ...f32(1), ...f32(0)]),
      'bad-shape',
    );
    expectFail(
      withShape(5, 5, [...f32(0), ...f32(0), ...f32(1), ...f32(-1), ...f32(0)]),
      'bad-shape',
    );
    // A valid one decodes.
    expect(
      decodeStroke(withShape(5, 5, [...f32(0), ...f32(0), ...f32(1), ...f32(1), ...f32(0)])).ok,
    ).toBe(true);
    // Shape block cut short.
    expectFail(withShape(1, 4, [0, 0]).slice(0, HEADER_BYTES + 6), 'truncated');
  });

  it('[R1] shapes that draw beyond ±2^44 pt fail both ways; shapes at the bound pass', () => {
    const P = 2 ** 43;
    const U = 2 ** 20; // the f32 step in [2^43, 2^44)
    const M = MAX_ABS_POSITION;
    const NEXT = M + 2 ** 21; // the f32 after 2^44
    // [kind, params] that draw past the bound, each by one f32 step.
    const past: [number, number[]][] = [
      [5, [P, 0, P + U, 0, 0]], // ellipse: |cx| + max(rx, ry)
      [5, [0, -P, 0, P + U, 1]], // ellipse, on y
      [4, [P + U, 0, M, 0, 0]], // rectangle: |cx| + (w + h) / 2
      [4, [0, P + U, P, P, 0.5]], // rectangle, on y, both sizes
      [1, [0, 0, NEXT, 0]], // line end
      [1, [-NEXT, 0, 0, 0]], // line start
      [3, [0, 0, 1, 1, 0, -NEXT]], // triangle, last y
      [6, [0, 0, 1, 0, 1, 1, NEXT, 1]], // polygon, last x
      [2, [0, 0, 1, 1, 2, NEXT]], // polyline
    ];
    // The same kinds exactly at the bound.
    const at: [number, number[]][] = [
      [5, [P, 0, P, 0, 0]],
      [5, [0, -P, 0, P, 1]],
      [4, [P, 0, M, 0, 0]],
      [4, [0, P, P, P, 0.5]],
      [1, [0, 0, M, -M]],
      [3, [0, 0, 1, 1, 0, -M]],
      [6, [0, 0, 1, 0, 1, 1, M, 1]],
      [2, [0, 0, 1, 1, 2, M]],
    ];
    const block = (params: number[]): number[] => params.flatMap(f32);
    for (const [kind, params] of past) {
      expectFail(withShape(kind, params.length, block(params)), 'bad-shape');
      const shape = { kind, params } as ShapeFit;
      expect(() => encodeStroke({ ...MINIMAL, shape })).toThrow(/bad shape/);
    }
    for (const [kind, params] of at) {
      expect(decodeOk(withShape(kind, params.length, block(params))).shape?.params).toEqual(
        params.map((v) => Math.fround(v)),
      );
      const shape = { kind, params } as ShapeFit;
      expect(decodeOk(encodeStroke({ ...MINIMAL, shape })).shape?.kind).toBe(kind);
    }
  });

  it('bad counts', () => {
    const body = (count: number[]): Uint8Array =>
      Uint8Array.from([...base.slice(0, HEADER_BYTES), ...count, 0, 0, 0]);
    expectFail(body([0]), 'bad-count');
    expectFail(body([0xa1, 0x9c, 0x01]), 'bad-count'); // 20001
    expectFail(body([0xff, 0xff, 0xff, 0x0f]), 'bad-count');
  });

  it('overlong varints', () => {
    // count 2 written as 82 00
    const b = Uint8Array.from([
      ...base.slice(0, HEADER_BYTES),
      0x82,
      0x00,
      ...base.slice(HEADER_BYTES + 1),
    ]);
    expectFail(b, 'bad-varint');
    // the x delta 128 written as 80 81 00
    const c = Uint8Array.from([
      ...base.slice(0, HEADER_BYTES + 2),
      0x80,
      0x81,
      0x00,
      ...base.slice(HEADER_BYTES + 4),
    ]);
    expectFail(c, 'bad-varint');
  });

  it('out-of-range planes', () => {
    const h = base.slice(0, HEADER_BYTES);
    const w = new ByteWriter();
    // A position beyond 2^44 pt: x delta zigzag(2^50 + 64) (count 1).
    w.raw(h);
    w.varuint(1);
    w.varuint(zigzag(MAX_ABS_POSITION * 64 + 1));
    w.varuint(0);
    expectFail(w.finish(), 'out-of-range');
    // Time beyond MAX_SAFE_INTEGER after two steps.
    const t = new ByteWriter();
    t.raw(h);
    t.varuint(3);
    t.raw(Uint8Array.of(0, 0, 0, 0, 0, 0));
    t.varuint(Number.MAX_SAFE_INTEGER);
    t.varuint(1);
    expectFail(t.finish(), 'out-of-range');
    // Pressure 255 then +1.
    const ph = patch(h, 2, FLAG.pressure);
    expectFail(Uint8Array.from([...ph, 2, 0, 0, 0, 0, 0, 255, 2]), 'out-of-range');
    // Pressure 0 then −1.
    expectFail(Uint8Array.from([...ph, 2, 0, 0, 0, 0, 0, 0, 1]), 'out-of-range');
    // Altitude 255 then +1.
    const ah = patch(h, 2, FLAG.angles);
    expectFail(Uint8Array.from([...ah, 2, 0, 0, 0, 0, 0, 255, 2, 0, 0]), 'out-of-range');
    // A wrapped azimuth delta above 255 (zigzag 256 = +128).
    expectFail(Uint8Array.from([...ah, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0x80, 0x02]), 'out-of-range');
    // Twist likewise; but a delta of zigzag 255 (−128) is fine.
    const th = patch(h, 2, FLAG.twist);
    expectFail(Uint8Array.from([...th, 2, 0, 0, 0, 0, 0, 0, 0x80, 0x02]), 'out-of-range');
    expect(decodeStroke(Uint8Array.from([...th, 2, 0, 0, 0, 0, 0, 0, 0xff, 0x01])).ok).toBe(true);
  });

  it('truncation at every byte', () => {
    for (const s of [MINIMAL, FULL]) {
      const b = encodeStroke(s);
      for (let len = 0; len < b.length; len++) expectFail(b.slice(0, len));
    }
  });

  it('trailing bytes', () => {
    for (const s of [MINIMAL, FULL]) {
      const b = encodeStroke(s);
      for (const extra of [0, 1, 0x80, 255])
        expectFail(Uint8Array.from([...b, extra]), 'trailing-bytes');
    }
  });

  it('random bytes and mutations never throw; anything accepted is canonical', () => {
    const accepted = (b: Uint8Array): void => {
      const copy = b.slice();
      const r = decodeStroke(b);
      expect(b).toEqual(copy);
      if (r.ok) expect(encodeStroke(r.stroke)).toEqual(b);
    };
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 96 }), (b) => {
        accepted(b);
        // Random tails behind a valid header exercise the body parsers.
        accepted(Uint8Array.from([...base.slice(0, HEADER_BYTES), ...b]));
      }),
      { ...RUNS, numRuns: 2000 },
    );
    fc.assert(
      fc.property(strokeArb, fc.nat(), fc.integer({ min: 0, max: 255 }), (s, at, v) => {
        const b = encodeStroke(s);
        accepted(patch(b, at % b.length, v));
      }),
      { ...RUNS, numRuns: 1000 },
    );
  });
});
