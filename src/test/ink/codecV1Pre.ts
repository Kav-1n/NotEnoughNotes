/**
 * Codec v1 records as builds before C6a wrote them, and `legacyDecode`, the pre-C6a decoder's
 * flag check, frozen (C6a; ADR-0003 §3 amendment (c)). They pin two promises:
 *
 * - every record a pre-C6a build wrote decodes and re-encodes byte for byte on every later
 *   build (C6a only adds bits 7 `filled` and 8 `dotted`, which these records leave clear);
 * - a pre-C6a build refuses a record with bit 7 or 8 as `unknown-flags`: it keeps the bytes,
 *   does not draw the stroke and never rewrites it (D3).
 *
 * Generated once (2026-12-08) by encoding the named strokes with the codec at `ebf92fd`, before
 * C6a's change; there each record decoded and re-encoded to the same bytes. The strokes came
 * from `makeStroke` (`./fixtures`), and for the shape kinds from `shapeSamples`, the shape tool's
 * path. Never regenerate them: new records belong in a new fixture.
 */
import { decodeStroke, type DecodeResult } from '@/ink/codec';

/** One record a pre-C6a build wrote: what it covers and its bytes (header first, then body). */
export interface PreC6aRecord {
  readonly name: string;
  readonly hex: string;
}

/**
 * Each tool (1–6), each shape kind (1–6), an audio reference, simulated pressure, a one-sample
 * dot and every pre-C6a flag at once (bits 0, 1, 2, 4, 5 and 6, the HLC at its maximum).
 */
export const CODEC_V1_PRE: readonly PreC6aRecord[] = Object.freeze([
  {
    name: 'ballpoint (tool 1), measured pressure',
    hex: [
      '01 01 01 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '03 00 80 04 80 05 00 80 01 80 02 20 20 4D 7E 80 01',
    ].join(' '),
  },
  {
    name: 'fountain (tool 2), fixed nib, pressure and angles',
    hex: [
      '01 02 03 00 01 00 B8 0B 19 18 20 FF 00 00 40 40 00 B2 32 F2 9A 01 07 00',
      '03 80 0A 80 04 80 05 80 05 80 02 7F 20 20 80 32 65 92 0F 0F 1D 04 04',
    ].join(' '),
  },
  {
    name: 'fineliner (tool 3), dashed',
    hex: [
      '01 03 40 00 01 00 FF FF 19 18 20 FF 00 00 C0 3F 00 B2 32 F2 9A 01 07 00',
      '03 00 80 0A 80 0A 00 00 00 20 20',
    ].join(' '),
  },
  {
    name: 'highlighter (tool 4), translucent, stabilised, fixed nib',
    hex: [
      '01 04 00 00 01 28 94 11 F2 C9 4C 66 00 00 40 41 00 B2 32 F2 9A 01 07 00',
      '03 00 80 1E 80 1E 00 80 02 FF 01 20 20',
    ].join(' '),
  },
  {
    name: 'pencil (tool 5), every sample plane',
    hex: [
      '01 05 07 00 01 00 FF FF 19 18 20 FF 00 00 20 40 00 B2 32 F2 9A 01 07 00',
      '03 00 80 02 80 03 00 80 03 80 01 20 20 33 9A 01 4D 61 12 10 7A 08 08 00',
      '10 1D',
    ].join(' '),
  },
  {
    name: 'tape (tool 6)',
    hex: [
      '01 06 00 00 01 00 FF FF 93 73 D1 FF 00 00 40 41 00 B2 32 F2 9A 01 07 00',
      '02 00 80 32 00 00 20',
    ].join(' '),
  },
  {
    name: 'line (shape kind 1)',
    hex: [
      '01 03 11 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '01 04 00 00 00 00 00 00 00 00 00 00 C0 40 00 00 00 00 04 00 80 02 80 02',
      '80 02 00 00 00 00 20 20 20 73 00 00 00',
    ].join(' '),
  },
  {
    name: 'polyline (shape kind 2)',
    hex: [
      '01 01 11 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '02 06 00 00 00 00 00 00 00 00 00 00 80 40 00 00 00 00 00 00 80 40 00 00',
      '80 40 05 00 80 02 80 02 00 00 00 00 00 80 02 80 02 18 18 18 18 73 00 00',
      '00 00',
    ].join(' '),
  },
  {
    name: 'triangle (shape kind 3)',
    hex: [
      '01 02 11 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '03 06 00 00 00 00 00 00 00 00 00 00 80 40 00 00 00 00 00 00 00 40 00 00',
      '40 40 07 00 80 02 80 02 7F 7F 7F 7F 00 00 00 C0 01 C0 01 BF 01 BF 01 11',
      '11 10 0F 10 0F 73 00 00 00 00 00 00',
    ].join(' '),
  },
  {
    name: 'rectangle (shape kind 4)',
    hex: [
      '01 01 11 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '04 05 00 00 40 40 00 00 00 40 00 00 80 40 00 00 00 40 00 00 00 00 07 80',
      '01 80 02 80 02 00 FF 01 FF 01 00 80 01 00 00 80 02 00 00 FF 01 10 10 10',
      '10 10 10 73 00 00 00 00 00 00',
    ].join(' '),
  },
  {
    name: 'ellipse (shape kind 5)',
    hex: [
      '01 05 11 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '05 05 00 00 00 00 00 00 00 00 00 00 40 40 00 00 00 40 00 00 00 3F 0B D0',
      '02 87 01 D3 01 CF 01 7B 08 88 01 D4 01 D0 01 7C 07 B8 01 60 09 71 AB 01',
      'A7 01 5F 0A 72 AC 01 A8 01 08 0A 0C 0A 08 08 0A 0C 0A 08 73 00 00 00 00',
      '00 00 00 00 00 00',
    ].join(' '),
  },
  {
    name: 'polygon (shape kind 6)',
    hex: [
      '01 04 11 00 01 00 FF FF F2 C9 4C 66 00 00 40 41 00 B2 32 F2 9A 01 07 00',
      '06 08 00 00 00 00 00 00 00 00 00 00 80 40 00 00 00 00 00 00 A0 40 00 00',
      '40 40 00 00 80 3F 00 00 80 40 0B 00 80 02 80 02 40 40 A9 01 AB 01 A9 01',
      '29 2B 29 00 00 00 C0 01 C0 01 2A 2C 2A A9 01 AB 01 A9 01 0C 0D 0A 0A 08',
      '09 08 09 08 09 73 00 00 00 00 00 00 00 00 00 00',
    ].join(' '),
  },
  {
    name: 'audio reference',
    hex: [
      '01 01 21 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '01 B0 9D 11 F1 A1 22 32 A5 32 7F BF 39 30 00 00 02 00 80 05 00 80 05 20',
      '80 00',
    ].join(' '),
  },
  {
    name: 'simulated pressure (finger)',
    hex: [
      '01 01 08 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '03 00 80 06 80 06 00 80 04 FF 03 20 20',
    ].join(' '),
  },
  {
    name: 'dot (one sample)',
    hex: [
      '01 01 01 00 01 00 FF FF 19 18 20 FF 00 00 00 40 00 B2 32 F2 9A 01 07 00',
      '01 80 28 80 28 B3',
    ].join(' '),
  },
  {
    name: 'every pre-C6a flag but simulated (0x0077)',
    hex: [
      '01 03 77 00 01 00 FF FF 19 18 20 FF 00 00 00 40 FF FF FF FF FF FF FF FF',
      'CF 3C F3 CF 3C F3 CF 3C F3 CF 3C F3 00 00 00 00 02 06 00 00 00 00 00 00',
      '00 00 00 00 80 40 00 00 00 00 00 00 80 40 00 00 80 40 03 00 80 04 00 00',
      '00 80 04 20 20 80 00 00 A2 00 00 00 00 00 00 00 00',
    ].join(' '),
  },
]);

/** Bytes from spaced hex (`'01 0A FF'`). */
export function preBytes(hex: string): Uint8Array {
  return Uint8Array.from(
    hex
      .trim()
      .split(/\s+/)
      .map((h) => parseInt(h, 16)),
  );
}

/** The flag bits a pre-C6a build refuses: 7–15. */
export const LEGACY_RESERVED_FLAGS = 0xffff & ~0x7f;

/**
 * Decodes as a pre-C6a build did. The checks up to and including the flag check are copied
 * from that decoder and frozen; the rest is today's `decodeStroke`, which C6a left unchanged
 * after the flag check (C6a's decoder differs only for bits 7 and 8, which this check refuses
 * first). Total, like `decodeStroke`.
 */
export function legacyDecode(bytes: Uint8Array): DecodeResult {
  if (bytes.length === 0) return { ok: false, reason: 'truncated' };
  if (bytes[0] !== 1) return { ok: false, reason: 'unknown-version' };
  if (bytes.length < 24) return { ok: false, reason: 'truncated' };
  const tool = bytes[1] ?? 0;
  if (tool < 1 || tool > 6) return { ok: false, reason: 'unknown-tool' };
  const flags = (bytes[2] ?? 0) | ((bytes[3] ?? 0) << 8);
  if ((flags & LEGACY_RESERVED_FLAGS) !== 0) return { ok: false, reason: 'unknown-flags' };
  return decodeStroke(bytes);
}
