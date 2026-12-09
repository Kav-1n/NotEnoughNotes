/**
 * C6a: codec v1 flag bits 7 `filled` and 8 `dotted` (ADR-0003 §3 amendment). Records written
 * before C6a decode and re-encode byte for byte; a pre-C6a reader (`legacyDecode`) refuses
 * every record with bit 7 or 8 and keeps its bytes; the bits round-trip alone, together and
 * with `dashed`; golden bytes pin a filled rectangle and a dotted line; C6a draws nothing new.
 *
 * `NEN_FC_RUNS` overrides the property run count (C6a recorded one 1,000-run pass).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createOutlineBuilder } from '../builder';
import { outlineStroke } from '../outline';
import { assertValidStroke } from '../stroke';
import type { StrokeData, StrokeStyle } from '../types';
import { FLAG, HEADER_BYTES, decodeStroke, encodeStroke, type DecodeResult } from './index';
import { CODEC_V1_PRE, LEGACY_RESERVED_FLAGS, legacyDecode, preBytes } from '@/test/ink/codecV1Pre';
import {
  HLC,
  INK_SEED,
  goldenStrokes,
  makeStroke,
  reading,
  strokeArb,
  style,
} from '@/test/ink/fixtures';

function fcRuns(defaultRuns: number): number {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const raw = env?.NEN_FC_RUNS;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultRuns;
}

const RUNS = { seed: INK_SEED, numRuns: fcRuns(200) };
/** Each property test's explicit budget, scaled with the run count. */
const PROPERTY_TIMEOUT_MS = Math.max(60_000, RUNS.numRuns * 120);

/** The two C6a bits. */
const C6A_BITS = FLAG.filled | FLAG.dotted;
/** The bits every build still refuses: 9–15. */
const RESERVED_BITS = 0xffff & ~0x1ff;
const BIT_SETS = [FLAG.filled, FLAG.dotted, FLAG.filled | FLAG.dotted] as const;
const UNKNOWN_FLAGS: DecodeResult = { ok: false, reason: 'unknown-flags' };

function hex(b: Uint8Array): string {
  return Array.from(b, (v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

function flagsOf(b: Uint8Array): number {
  return (b[2] ?? 0) | ((b[3] ?? 0) << 8);
}

/** A copy of `b` with its flags set to `flags`. */
function setFlags(b: Uint8Array, flags: number): Uint8Array {
  const c = b.slice();
  c[2] = flags & 0xff;
  c[3] = flags >> 8;
  return c;
}

/** Overwrites bytes of a copy. */
function patch(b: Uint8Array, at: number, ...bytes: number[]): Uint8Array {
  const c = b.slice();
  c.set(bytes, at);
  return c;
}

function decodeOk(b: Uint8Array): StrokeData {
  const r = decodeStroke(b);
  if (!r.ok) throw new Error(`decode failed: ${r.reason}`);
  return r.stroke;
}

/** The style keys `bits` stand for. */
function keysFor(bits: number): Pick<StrokeStyle, 'filled' | 'dotted'> {
  return {
    ...((bits & FLAG.filled) !== 0 ? { filled: true as const } : {}),
    ...((bits & FLAG.dotted) !== 0 ? { dotted: true as const } : {}),
  };
}

/** `s` with exactly the C6a keys of `bits`. */
function withBits(s: StrokeData, bits: number): StrokeData {
  const { filled: _filled, dotted: _dotted, ...rest } = s.style;
  return { ...s, style: { ...rest, ...keysFor(bits) } };
}

/** `style()` with `key` set to `v`, past the types (as data from elsewhere could carry it). */
function styleWith(key: 'filled' | 'dotted', v: unknown): StrokeStyle {
  const s: Record<string, unknown> = { ...style() };
  s[key] = v;
  return s as unknown as StrokeStyle;
}

/** The pre-C6a record whose name starts with `name`. */
function pre(name: string): Uint8Array {
  const r = CODEC_V1_PRE.find((x) => x.name.startsWith(name));
  if (r === undefined) throw new Error(`no pre-C6a record "${name}"`);
  return preBytes(r.hex);
}

/**
 * Decodes `b` with both readers and checks what C6a promises for any bytes: neither reader
 * throws or touches the input; what C6a accepts is canonical and carries exactly the keys of
 * its bits; the pre-C6a reader accepts nothing with bit 7 or 8 and refuses such a record as
 * `unknown-flags` whenever C6a reads it; without those bits both readers agree exactly.
 */
function checkReaders(b: Uint8Array): void {
  const copy = b.slice();
  const now = decodeStroke(b);
  const legacy = legacyDecode(b);
  expect(b).toEqual(copy);
  const bits = flagsOf(b) & C6A_BITS;
  if (now.ok) {
    expect(encodeStroke(now.stroke)).toEqual(b);
    expect('filled' in now.stroke.style).toBe((bits & FLAG.filled) !== 0);
    expect('dotted' in now.stroke.style).toBe((bits & FLAG.dotted) !== 0);
  }
  if (bits === 0) {
    expect(legacy).toEqual(now);
  } else {
    expect(legacy.ok).toBe(false);
    if (now.ok) expect(legacy).toEqual(UNKNOWN_FLAGS);
  }
}

/** A record with every optional block: all planes, audio, a shape, dashed, a fixed nib. */
const FULL = makeStroke({
  tool: 2,
  style: { color: '#9373D1CC', width: 3.5, stabiliser: 40, dashed: true, nibAngle: 30.25 },
  x: [10, 10.5, 12, 15.25, 15],
  y: [-4, -3, -1.5, 0, 2],
  t: [100, 104, 108.25, 112.5, 130],
  pressure: [0, 0.2, 0.5, 0.9, 1],
  altitude: [0.2, 0.5, 1, 1.2, 1.5],
  azimuth: [0.1, 1, 2, 3, 6],
  twist: [0, 0.5, 1, 1.5, 2],
  audio: { recordingId: 'Ab3_-ZyX09qRstUv', offsetMs: 123_456 },
  shape: { kind: 4, params: [12, -1, 5, 6, 0.25] },
});

/** The bases the round-trip tests vary: a two-sample line, a rectangle shape, `FULL`. */
const BASES: readonly (readonly [string, StrokeData])[] = [
  ['two samples', makeStroke({ x: [0, 1], y: [0, -0.5], t: [0, 8] })],
  [
    'rectangle shape',
    makeStroke({
      tool: 3,
      x: [0, 4, 4, 0, 0],
      y: [0, 0, 3, 3, 0],
      shape: { kind: 4, params: [2, 1.5, 4, 3, 0] },
    }),
  ],
  ['every block', FULL],
];

describe('[C6a] records written before C6a (codecV1Pre)', () => {
  it('cover each tool, each shape kind, audio and simulated pressure, with bits 7–15 clear', () => {
    const names = CODEC_V1_PRE.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    const decoded = CODEC_V1_PRE.map((r) => decodeOk(preBytes(r.hex)));
    expect(new Set(decoded.map((s) => s.tool))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    expect(new Set(decoded.flatMap((s) => (s.shape ? [s.shape.kind] : [])))).toEqual(
      new Set([1, 2, 3, 4, 5, 6]),
    );
    expect(decoded.some((s) => s.audio !== undefined)).toBe(true);
    expect(decoded.some((s) => s.pressureMode === 'simulated')).toBe(true);
    expect(decoded.some((s) => s.style.dashed)).toBe(true);
    for (const r of CODEC_V1_PRE) {
      expect(flagsOf(preBytes(r.hex)) & LEGACY_RESERVED_FLAGS).toBe(0);
    }
  });

  it.each(CODEC_V1_PRE.map((r) => [r.name, r.hex] as const))(
    '%s: decodes and re-encodes byte for byte on both readers, with neither key',
    (_, h) => {
      const b = preBytes(h);
      const d = decodeOk(b);
      expect(hex(encodeStroke(d))).toBe(hex(b));
      expect('filled' in d.style).toBe(false);
      expect('dotted' in d.style).toBe(false);
      expect(legacyDecode(b)).toEqual(decodeStroke(b));
    },
  );

  it('with bit 7, 8 or both, the pre-C6a reader refuses each and C6a reads the bits as keys', () => {
    for (const r of CODEC_V1_PRE) {
      const plain = preBytes(r.hex);
      const before = decodeOk(plain);
      for (const bits of BIT_SETS) {
        const b = setFlags(plain, flagsOf(plain) | bits);
        const copy = b.slice();
        expect(legacyDecode(b), r.name).toEqual(UNKNOWN_FLAGS);
        expect(b).toEqual(copy);
        const d = decodeOk(b);
        expect(d, r.name).toStrictEqual({
          ...before,
          style: { ...before.style, ...keysFor(bits) },
        });
        expect(hex(encodeStroke(d))).toBe(hex(b));
      }
    }
  });

  it('legacyDecode keeps the pre-C6a check order and refuses each of bits 7–15', () => {
    const base = pre('ballpoint');
    expect(legacyDecode(new Uint8Array(0))).toEqual({ ok: false, reason: 'truncated' });
    expect(legacyDecode(Uint8Array.of(2))).toEqual({ ok: false, reason: 'unknown-version' });
    expect(legacyDecode(patch(base, 0, 2))).toEqual({ ok: false, reason: 'unknown-version' });
    for (let len = 1; len < HEADER_BYTES; len++) {
      expect(legacyDecode(setFlags(base, FLAG.filled).slice(0, len))).toEqual({
        ok: false,
        reason: 'truncated',
      });
    }
    for (const tool of [0, 7, 255]) {
      expect(legacyDecode(patch(setFlags(base, FLAG.dotted), 1, tool))).toEqual({
        ok: false,
        reason: 'unknown-tool',
      });
    }
    for (let bit = 7; bit < 16; bit++) {
      expect(legacyDecode(setFlags(base, flagsOf(base) | (1 << bit)))).toEqual(UNKNOWN_FLAGS);
    }
    // The flag check runs before the conflicting-flags check (base has a pressure plane).
    const conflict = setFlags(base, FLAG.pressure | FLAG.simulated);
    expect(legacyDecode(conflict)).toEqual({ ok: false, reason: 'bad-flags' });
    expect(legacyDecode(setFlags(conflict, flagsOf(conflict) | FLAG.filled))).toEqual(
      UNKNOWN_FLAGS,
    );
    expect(decodeStroke(setFlags(conflict, flagsOf(conflict) | FLAG.filled))).toEqual({
      ok: false,
      reason: 'bad-flags',
    });
  });
});

describe('[C6a] bits 7 filled and 8 dotted', () => {
  it('round-trip alone, together and with dashed; only the flag bits change', () => {
    for (const [name, base] of BASES) {
      for (const dashed of [false, true]) {
        const plainStroke = withBits({ ...base, style: { ...base.style, dashed } }, 0);
        const plain = encodeStroke(plainStroke);
        const plainDecoded = decodeOk(plain);
        for (const bits of BIT_SETS) {
          const b = encodeStroke(withBits(plainStroke, bits));
          expect(flagsOf(b), name).toBe(flagsOf(plain) | bits);
          expect(hex(setFlags(b, flagsOf(plain))), name).toBe(hex(plain));
          const d = decodeOk(b);
          expect(d, name).toStrictEqual({
            ...plainDecoded,
            style: { ...plainDecoded.style, ...keysFor(bits) },
          });
          expect(hex(encodeStroke(d)), name).toBe(hex(b));
        }
      }
    }
  });

  it('golden bytes: a filled rectangle and a dotted line', () => {
    const filledRectangle = makeStroke({
      tool: 1,
      style: { filled: true },
      x: [1],
      y: [2],
      t: [0],
      shape: { kind: 4, params: [1, 1, 2, 2, 0] },
    });
    const filledRectangleHex = [
      // version 1, tool 1, flags 0x0090 (4 shape, 7 filled), algorithm 1, stabiliser 0, nib
      // auto, colour #191820FF, width 2 (f32), the HLC (ms 1_765_000_000_000, counter 7)
      '01 01 90 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      // shape kind 4 (rectangle), 5 values: centre (1, 1), 2 × 2, rotation 0
      '04 05 00 00 80 3F 00 00 80 3F 00 00 00 40 00 00 00 40 00 00 00 00',
      // one sample at (1, 2)
      '01 80 01 80 02',
    ].join(' ');
    const dottedLine = makeStroke({
      tool: 3,
      style: { dotted: true },
      x: [0, 1],
      y: [0, 1],
      t: [0, 8],
      shape: { kind: 1, params: [0, 0, 1, 1] },
    });
    const dottedLineHex = [
      // version 1, tool 3, flags 0x0110 (4 shape, 8 dotted), the rest as above
      '01 03 10 01 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      // shape kind 1 (line), 4 values: (0, 0) to (1, 1)
      '01 04 00 00 00 00 00 00 00 00 00 00 80 3F 00 00 80 3F',
      // two samples: x 0 then +1, y 0 then +1, 8 ms apart
      '02 00 80 01 00 80 01 20',
    ].join(' ');
    for (const [stroke, golden] of [
      [filledRectangle, filledRectangleHex],
      [dottedLine, dottedLineHex],
    ] as const) {
      const b = encodeStroke(stroke);
      expect(hex(b)).toBe(golden);
      expect(decodeOk(preBytes(golden))).toEqual(stroke);
      expect(legacyDecode(b)).toEqual(UNKNOWN_FLAGS);
    }
    expect(decodeOk(preBytes(filledRectangleHex)).style).toStrictEqual(style({ filled: true }));
    expect(decodeOk(preBytes(dottedLineHex)).style).toStrictEqual(style({ dotted: true }));
  });

  it('assertValidStroke and the encoder refuse anything but true; a key set to undefined is absent', () => {
    const base = makeStroke({ x: [0, 1], y: [0, 1] });
    for (const key of ['filled', 'dotted'] as const) {
      for (const v of [false, 0, 1, 'true', null, {}, []]) {
        const s: StrokeData = { ...base, style: styleWith(key, v) };
        expect(() => {
          assertValidStroke(s);
        }).toThrow(`style.${key} must be true or absent`);
        expect(() => encodeStroke(s)).toThrow(`style.${key} must be true or absent`);
      }
      const on: StrokeData = { ...base, style: { ...base.style, ...keysFor(FLAG[key]) } };
      expect(() => {
        assertValidStroke(on);
      }).not.toThrow();
      expect(flagsOf(encodeStroke(on))).toBe(FLAG[key]);
      const undef: StrokeData = { ...base, style: styleWith(key, undefined) };
      expect(hex(encodeStroke(undef))).toBe(hex(encodeStroke(base)));
    }
  });

  it('the builder copies both keys into the finished stroke and refuses other values up front', () => {
    for (const bits of [0, ...BIT_SETS]) {
      const b = createOutlineBuilder({
        tool: 1,
        style: style(keysFor(bits)),
        pointerType: 'pen',
        twistSeen: false,
      });
      b.push([reading(0, 0, 0), reading(5, 5, 8), reading(10, 0, 16)]);
      const { stroke } = b.finish({ createdAt: HLC });
      expect(stroke.style).toStrictEqual(style(keysFor(bits)));
      expect(flagsOf(encodeStroke(stroke)) & C6A_BITS).toBe(bits);
    }
    for (const key of ['filled', 'dotted'] as const) {
      const b = createOutlineBuilder({
        tool: 3,
        style: styleWith(key, undefined),
        pointerType: 'pen',
        twistSeen: false,
      });
      b.push([reading(0, 0, 0), reading(5, 5, 8)]);
      expect(key in b.finish({ createdAt: HLC }).stroke.style).toBe(false);
      for (const v of [false, 0, 'true', null]) {
        const bad = styleWith(key, v);
        expect(() =>
          createOutlineBuilder({ tool: 1, style: bad, pointerType: 'pen', twistSeen: false }),
        ).toThrow(`style.${key} must be true or absent`);
      }
    }
  });

  it('C6a draws nothing new: the outline with both bits equals the plain outline', () => {
    const strokes = [
      ...goldenStrokes().map((g) => g.stroke),
      ...CODEC_V1_PRE.map((r) => decodeOk(preBytes(r.hex))),
    ];
    for (const s of strokes) {
      const plain = outlineStroke(s);
      for (const bits of BIT_SETS) expect(outlineStroke(withBits(s, bits))).toEqual(plain);
    }
  });
});

describe('[C6a][D3] properties', () => {
  it(
    'bits follow the keys and encode(decode(b)) = b for strokes with any mix of the keys',
    () => {
      const seen = { filled: 0, dotted: 0, both: 0, neither: 0, dashedDotted: 0 };
      fc.assert(
        fc.property(strokeArb, (s) => {
          const b = encodeStroke(s);
          const flags = flagsOf(b);
          expect((flags & FLAG.filled) !== 0).toBe(s.style.filled === true);
          expect((flags & FLAG.dotted) !== 0).toBe(s.style.dotted === true);
          expect(flags & RESERVED_BITS).toBe(0);
          const d = decodeOk(b);
          expect('filled' in d.style).toBe(s.style.filled === true);
          expect('dotted' in d.style).toBe(s.style.dotted === true);
          expect(encodeStroke(d)).toEqual(b);
          const f = s.style.filled === true;
          const o = s.style.dotted === true;
          if (f) seen.filled++;
          if (o) seen.dotted++;
          if (f && o) seen.both++;
          if (!f && !o) seen.neither++;
          if (o && s.style.dashed) seen.dashedDotted++;
        }),
        RUNS,
      );
      if (RUNS.numRuns >= 100) {
        for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
      }
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'the pre-C6a reader refuses exactly the records with bit 7 or 8 and reads the rest as C6a does',
    () => {
      fc.assert(
        fc.property(strokeArb, (s) => {
          const b = encodeStroke(s);
          const plain = encodeStroke(withBits(s, 0));
          expect(hex(setFlags(b, flagsOf(plain)))).toBe(hex(plain));
          expect(legacyDecode(plain)).toEqual(decodeStroke(plain));
          if ((flagsOf(b) & C6A_BITS) === 0) expect(legacyDecode(b)).toEqual(decodeStroke(b));
          else expect(legacyDecode(b)).toEqual(UNKNOWN_FLAGS);
        }),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );

  it(
    'random bytes and mutations with bits 7 and 8: no throw, input untouched, accepted is canonical',
    () => {
      const header = pre('dot').slice(0, HEADER_BYTES);
      fc.assert(
        fc.property(
          fc.constantFrom(...BIT_SETS),
          fc.integer({ min: 0, max: 0x7f }),
          fc.uint8Array({ minLength: 0, maxLength: 96 }),
          (bits, low, tail) => {
            // Random bodies behind a valid header with the bits set exercise the body parsers.
            checkReaders(Uint8Array.from([...setFlags(header, low | bits), ...tail]));
            checkReaders(tail);
          },
        ),
        RUNS,
      );
      fc.assert(
        fc.property(
          strokeArb,
          fc.constantFrom(...BIT_SETS),
          fc.nat(),
          fc.integer({ min: 0, max: 255 }),
          (s, bits, at, v) => {
            const b = encodeStroke(withBits(s, bits));
            checkReaders(b);
            checkReaders(patch(b, at % b.length, v));
          },
        ),
        RUNS,
      );
    },
    PROPERTY_TIMEOUT_MS,
  );
});
