/**
 * C6a (coordinator ruling 4): Yjs peers keep codec flag bits 7 (`filled`) and 8 (`dotted`).
 *
 * The legacy peer reads with `legacyDecode`, the pre-C6a reader frozen in
 * src/test/ink/codecV1Pre.ts: it refuses a record with bit 7 or 8 (`unknown-flags`), keeps it as
 * it is and edits only the strokes it can read, as a pre-C6a build does (selection, erasers and
 * restyles skip strokes that do not decode). Strokes it reads carry neither key, so its writes
 * are the bytes a pre-C6a encoder writes (pinned in src/ink/codec/compat.test.ts). Stroke
 * records are atomic map values: concurrent writes to one record resolve last-writer-wins in
 * Yjs, never by merging bytes, so whichever write wins carries its bits whole.
 */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  bakeTransform,
  decodeStroke,
  encodeStroke,
  shapeSamples,
  SHAPE_KIND,
  TOOL,
  type DecodeResult,
  type ShapeFit,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock } from '@/test/data';
import { legacyDecode } from '@/test/ink/codecV1Pre';
import { makeStroke } from '@/test/ink/fixtures';
import {
  createHlc,
  createOriginRegistry,
  LOAD_ORIGIN,
  type ModelContext,
  type PageAccessor,
  pageOf,
  REMOTE_ORIGIN,
} from './index';

type Keys = Pick<StrokeStyle, 'filled' | 'dotted'>;
type Reader = (bytes: Uint8Array) => DecodeResult;

const BOTH: Keys = { filled: true, dotted: true };
const UNKNOWN_FLAGS: DecodeResult = { ok: false, reason: 'unknown-flags' };

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value');
  return v;
}

const hex = (b: Uint8Array): string => [...b].map((v) => v.toString(16).padStart(2, '0')).join('');

function shape(tool: ToolCode, keys: Keys, fit: ShapeFit, dashed = false): StrokeData {
  const raw = makeStroke({
    tool,
    style: { ...keys, dashed, width: 3 },
    x: [fit.params[0] ?? 0, fit.params[2] ?? 0],
    y: [fit.params[1] ?? 0, fit.params[3] ?? 0],
    pressure: [0.5, 0.5],
  });
  return must(shapeSamples(fit, raw));
}

function freehand(keys: Keys, y: number): StrokeData {
  return makeStroke({
    tool: TOOL.ballpoint,
    style: { ...keys, width: 2 },
    x: [100, 130, 160, 190, 220],
    y: [y, y - 10, y + 10, y - 5, y + 5],
    pressure: [0.4, 0.5, 0.6, 0.5, 0.4],
  });
}

const RECT: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [150, 120, 80, 50, 0.2] };

/** The page every peer loads: plain strokes a pre-C6a build reads, and records with bit 7, 8 or both. */
function baseStrokes(): Record<string, StrokeData> {
  return {
    plain1: freehand({}, 300),
    plain2: shape(
      TOOL.ballpoint,
      {},
      { kind: SHAPE_KIND.triangle, params: [260, 100, 330, 110, 290, 170] },
      true,
    ),
    plain3: freehand({}, 340),
    flagged: shape(TOOL.ballpoint, BOTH, RECT),
    filledOnly: shape(
      TOOL.pencil,
      { filled: true },
      { kind: SHAPE_KIND.ellipse, params: [140, 260, 45, 28, 0.3] },
    ),
    dottedOnly: shape(
      TOOL.fineliner,
      { dotted: true },
      { kind: SHAPE_KIND.line, params: [60, 400, 260, 430] },
    ),
  };
}

const FLAGGED_IDS = ['dottedOnly', 'filledOnly', 'flagged'] as const;

/** A snapshot of a page document holding `strokes`, written by a C6a build (client 1). */
function baseUpdate(strokes: Record<string, StrokeData>): Uint8Array {
  const doc = new Y.Doc({ guid: 'pg:p1' });
  doc.clientID = 1;
  const page = pageOf(doc, context('dev-base', 1_000));
  page.ensureMeta({ notebookId: 'nb-1' });
  for (const [id, s] of Object.entries(strokes)) page.setStroke(id, encodeStroke(s));
  const update = Y.encodeStateAsUpdateV2(doc);
  doc.destroy();
  return update;
}

function context(deviceId: string, initialMs: number): ModelContext {
  const clock = createFakeClock(initialMs, 0);
  return {
    origins: createOriginRegistry(),
    hlc: createHlc({ clock }),
    clock,
    ids: createIdFactory(),
    deviceId,
    isReadOnly: () => false,
  };
}

interface Peer {
  readonly doc: Y.Doc;
  readonly page: PageAccessor;
  readonly read: Reader;
}

function peer(deviceId: string, clientID: number, base: Uint8Array, read: Reader): Peer {
  const doc = new Y.Doc({ guid: 'pg:p1' });
  doc.clientID = clientID;
  Y.applyUpdateV2(doc, base, LOAD_ORIGIN);
  return { doc, page: pageOf(doc, context(deviceId, 2_000 + clientID)), read };
}

/** Exchanges what each peer is missing, both ways. */
function sync(a: Peer, b: Peer): void {
  const toB = Y.encodeStateAsUpdateV2(a.doc, Y.encodeStateVector(b.doc));
  const toA = Y.encodeStateAsUpdateV2(b.doc, Y.encodeStateVector(a.doc));
  Y.applyUpdateV2(b.doc, toB, REMOTE_ORIGIN);
  Y.applyUpdateV2(a.doc, toA, REMOTE_ORIGIN);
}

/** Every stored record as hex, by id. */
function contents(p: Peer): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of p.page.strokeIds().sort()) out[id] = hex(must(p.page.stroke(id)));
  return out;
}

function expectConverged(a: Peer, b: Peer): void {
  expect(contents(a)).toEqual(contents(b));
  expect(Y.encodeStateVector(a.doc)).toEqual(Y.encodeStateVector(b.doc));
}

function decodeOk(bytes: Uint8Array): StrokeData {
  const r = decodeStroke(bytes);
  if (!r.ok) throw new Error(`decode failed: ${r.reason}`);
  return r.stroke;
}

/** The ids whose records `p` writes or deletes while `fn` runs (local transactions included). */
function writesDuring(p: Peer, fn: () => void): string[] {
  const map = p.doc.getMap<unknown>('strokes');
  const keys = new Set<string>();
  const observer = (e: Y.YMapEvent<unknown>): void => {
    // Yjs types `keysChanged` as Set<any>; the strokes map is keyed by stroke id.
    for (const k of e.keysChanged as Set<string>) keys.add(k);
  };
  map.observe(observer);
  try {
    fn();
  } finally {
    map.unobserve(observer);
  }
  return [...keys].sort();
}

/**
 * Rewrites every stroke `p` can read with `edit`, as a restyle or a move does; returns the ids it
 * skipped because they did not decode.
 */
function editReadable(p: Peer, edit: (s: StrokeData) => StrokeData): string[] {
  const skipped: string[] = [];
  for (const id of p.page.strokeIds()) {
    const r = p.read(must(p.page.stroke(id)));
    if (r.ok) {
      p.page.setStroke(id, encodeStroke(edit(r.stroke)));
    } else {
      skipped.push(id);
    }
  }
  return skipped.sort();
}

const recolour =
  (color: string) =>
  (s: StrokeData): StrokeData => ({ ...s, style: { ...s.style, color } });

const move =
  (dx: number, dy: number) =>
  (s: StrokeData): StrokeData =>
    bakeTransform(s, [1, 0, 0, 1, dx, dy]);

describe('[C6a] Yjs peers keep flag bits 7 (filled) and 8 (dotted)', () => {
  it('a legacy peer refuses the flagged records, edits the others, never rewrites them, and converges', () => {
    const strokes = baseStrokes();
    const base = baseUpdate(strokes);
    const fresh = peer('dev-c6a', 11, base, decodeStroke);
    const legacy = peer('dev-legacy', 22, base, legacyDecode);
    const original = contents(fresh);
    expect(contents(legacy)).toEqual(original);

    // The legacy build hides (and counts) exactly the records with bit 7 or 8.
    for (const id of legacy.page.strokeIds()) {
      const r = legacy.read(must(legacy.page.stroke(id)));
      expect(r.ok ? 'reads' : r, id).toEqual(
        (FLAGGED_IDS as readonly string[]).includes(id) ? UNKNOWN_FLAGS : 'reads',
      );
    }

    // Legacy edits: restyle and move what it reads, delete one stroke, add one.
    const legacyNew = encodeStroke(freehand({}, 380));
    const legacyWrites = writesDuring(legacy, () => {
      expect(editReadable(legacy, recolour('#C0392BFF'))).toEqual([...FLAGGED_IDS]);
      expect(editReadable(legacy, move(12, -8))).toEqual([...FLAGGED_IDS]);
      legacy.page.deleteStroke('plain3');
      legacy.page.setStroke('legacyNew', legacyNew);
    });
    expect(legacyWrites).toEqual(['legacyNew', 'plain1', 'plain2', 'plain3']);

    // Meanwhile the C6a peer recolours one flagged record and adds another.
    const recoloured = encodeStroke(
      recolour('#2E86C1FF')(decodeOk(must(fresh.page.stroke('filledOnly')))),
    );
    fresh.page.setStroke('filledOnly', recoloured);
    const freshNew = encodeStroke(
      shape(TOOL.fineliner, BOTH, {
        kind: SHAPE_KIND.triangle,
        params: [400, 100, 470, 110, 430, 170],
      }),
    );
    fresh.page.setStroke('freshNew', freshNew);

    sync(fresh, legacy);
    expectConverged(fresh, legacy);

    const after = contents(fresh);
    // The flagged records hold the bytes a C6a build wrote, untouched by the legacy peer.
    expect(after.flagged).toBe(original.flagged);
    expect(after.dottedOnly).toBe(original.dottedOnly);
    expect(after.filledOnly).toBe(hex(recoloured));
    expect(after.freshNew).toBe(hex(freshNew));
    // The legacy peer's own edits arrived.
    expect(after.plain3).toBeUndefined();
    expect(after.legacyNew).toBe(hex(legacyNew));
    expect(after.plain1).not.toBe(original.plain1);
    expect(after.plain2).not.toBe(original.plain2);
    expect(decodeOk(must(fresh.page.stroke('plain1'))).style.color).toBe('#C0392BFF');

    // The C6a peer reads every bit; the legacy peer still hides those records.
    expect(decodeOk(must(fresh.page.stroke('flagged'))).style).toMatchObject(BOTH);
    expect(decodeOk(must(fresh.page.stroke('freshNew'))).style).toMatchObject(BOTH);
    const filled = decodeOk(must(fresh.page.stroke('filledOnly'))).style;
    expect([filled.filled, filled.dotted, filled.color]).toEqual([true, undefined, '#2E86C1FF']);
    expect(decodeOk(must(fresh.page.stroke('dottedOnly'))).style.dotted).toBe(true);
    for (const id of [...FLAGGED_IDS, 'freshNew']) {
      expect(legacy.read(must(legacy.page.stroke(id))), id).toEqual(UNKNOWN_FLAGS);
    }

    // A second legacy round after the sync still never touches a flagged record.
    const second = writesDuring(legacy, () => {
      expect(editReadable(legacy, recolour('#1E8449FF'))).toEqual(
        [...FLAGGED_IDS, 'freshNew'].sort(),
      );
    });
    expect(second).toEqual(['legacyNew', 'plain1', 'plain2']);
    sync(fresh, legacy);
    expectConverged(fresh, legacy);
    expect(contents(fresh).flagged).toBe(original.flagged);
    expect(contents(fresh).freshNew).toBe(hex(freshNew));

    fresh.doc.destroy();
    legacy.doc.destroy();
  });

  it('a concurrent recolour and move of one filled dotted shape converge with both bits', () => {
    const base = baseUpdate({ shape: shape(TOOL.ballpoint, BOTH, RECT) });
    // Both orders of client ids, so each edit wins once.
    for (const [recolourId, moveId] of [
      [11, 22],
      [22, 11],
    ] as const) {
      const a = peer('dev-a', recolourId, base, decodeStroke);
      const b = peer('dev-b', moveId, base, decodeStroke);
      const original = hex(must(a.page.stroke('shape')));

      const recolouredBytes = encodeStroke(
        recolour('#2E86C1FF')(decodeOk(must(a.page.stroke('shape')))),
      );
      const movedBytes = encodeStroke(move(30, 15)(decodeOk(must(b.page.stroke('shape')))));
      a.page.setStroke('shape', recolouredBytes);
      b.page.setStroke('shape', movedBytes);

      sync(a, b);
      expectConverged(a, b);

      const winner = contents(a).shape;
      expect([hex(recolouredBytes), hex(movedBytes)]).toContain(winner);
      expect(winner).not.toBe(original);
      for (const p of [a, b]) {
        const s = decodeOk(must(p.page.stroke('shape')));
        expect(s.style).toMatchObject(BOTH);
        expect(s.shape?.kind).toBe(SHAPE_KIND.rectangle);
      }
      a.doc.destroy();
      b.doc.destroy();
    }
  });
});
