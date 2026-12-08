import { describe, expect, it } from 'vitest';
import { decodeStroke, TOOL, type Outline, type PointerReading, type StrokeData } from '@/ink';
import { createNotebookHistory, type PageAccessor } from '@/model';
import { createFakeClock } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createMemoryDocs, createModelKit } from '../__fixtures__/model';
import { createDefaultToolSettings, DEFAULT_TOOL_ID, DEFAULT_TOOL_STYLE } from '../core/defaults';
import { createPageDocs } from '../layout/docs';
import type {
  HistoryMeta,
  RecordingClock,
  StrokeEndCandidate,
  ToolContext,
  ToolPointer,
  WetPaint,
} from '../types';
import {
  audioAtPenDown,
  BALLPOINT_DEFAULT_STYLE,
  BALLPOINT_ID,
  createBallpoint,
  splitForStorage,
} from './ballpoint';

const RECORDING_ID = 'AAAAAAAAAAAAAAAA';

/** A recording clock the test moves by hand; `null` while nothing records. */
function manualRecording(offsetMs: number | null) {
  let position: { recordingId: string; offsetMs: number } | null =
    offsetMs === null ? null : { recordingId: RECORDING_ID, offsetMs };
  const clock: RecordingClock = {
    current: () => position,
    subscribe: () => () => undefined,
  };
  return {
    clock,
    set(next: number | null) {
      position = next === null ? null : { recordingId: RECORDING_ID, offsetMs: next };
    },
  };
}

function reading(x: number, y: number, t: number): PointerReading {
  return { x, y, t, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, buttons: 1, pointerType: 'pen' };
}

function pointer(samples: PointerReading[], predicted: PointerReading[] = []): ToolPointer {
  const last = samples.at(-1) ?? reading(0, 0, 0);
  return {
    pointerId: 1,
    pointerType: 'pen',
    pageId: 'a',
    at: { x: last.x, y: last.y },
    client: { x: last.x, y: last.y },
    samples,
    predicted,
    t: last.t,
    buttons: 1,
    twistSeen: false,
    shiftKey: false,
    altKey: false,
  };
}

async function setup(
  opts: { readOnly?: boolean; consume?: boolean; recording?: RecordingClock } = {},
) {
  const docs = createMemoryDocs();
  const kit = createModelKit(docs, createFakeClock());
  const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
  const pageDocs = createPageDocs({
    docs,
    model: kit.model,
    history,
    onOpened: () => undefined,
    onClosing: () => undefined,
  });
  pageDocs.setWanted(['a']);
  const page = await pageDocs.opened('a');
  if (page === null) throw new Error('not opened');
  const log: string[] = [];
  const draws: { outline: Outline; paint: WetPaint }[] = [];
  const candidates: StrokeEndCandidate[] = [];
  page.observe((c) => {
    if (c.strokes.added.length > 0) log.push(`commit:${String(c.strokes.added.length)}`);
  });
  const ctx = {
    wet: {
      draw: (_pageId: string, outline: Outline, paint: WetPaint) => {
        draws.push({ outline, paint });
        log.push('wet');
      },
      clear: () => log.push('clear'),
    },
    settings: createDefaultToolSettings(),
    clock: createFakeClock(),
    camera: { reducedMotion: false },
    hlc: kit.hlc,
    ids: kit.ids,
    strings: { strokeLabel: 'Stroke' },
    readOnly: () => opts.readOnly === true,
    recordingClock: opts.recording,
    strokeEnd: {
      run: (c: StrokeEndCandidate) => {
        candidates.push(c);
        return opts.consume === true;
      },
    },
    pages: {
      edit: <T>(pageId: string, label: string, fn: (p: PageAccessor) => T) => {
        if (opts.readOnly === true) return null;
        const value = history.run(label, { pageId, camera: null, selection: null }, () => {
          if (page.meta() === null) page.ensureMeta({ notebookId: 'nb' }, 'local');
          return fn(page);
        });
        return { value };
      },
    },
  } as unknown as ToolContext;
  const tool = createBallpoint(ctx);
  return { tool, page, history, log, draws, candidates };
}

function storedStrokes(page: PageAccessor): StrokeData[] {
  return page.strokeIds().map((id) => {
    const r = decodeStroke(page.stroke(id) ?? new Uint8Array());
    if (!r.ok) throw new Error('decode failed');
    return r.stroke;
  });
}

describe('built-in ballpoint (B1b item 11)', () => {
  it('draws wet ink in every move, never commits predicted samples, commits once and then clears', async () => {
    const t = await setup();
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    t.tool.onPointerMove(pointer([reading(20, 12, 8), reading(30, 15, 16)], [reading(40, 18, 24)]));
    t.tool.onPointerMove(
      pointer([reading(40, 20, 24)], [reading(50, 22, 32), reading(60, 24, 40)]),
    );
    expect(t.log).toEqual(['wet', 'wet', 'wet']);
    expect(t.draws[0]?.paint).toEqual({ color: '#191820FF', tool: TOOL.ballpoint });
    t.tool.onPointerUp(pointer([reading(50, 25, 32)]));
    // Committed ink lands before the wet layer clears (same task, same frame).
    expect(t.log.slice(3)).toEqual(['commit:1', 'clear']);
    const [stroke] = storedStrokes(t.page);
    expect(stroke?.samples.x.length).toBe(5);
    expect(stroke?.style).toEqual(BALLPOINT_DEFAULT_STYLE);
    expect(t.candidates[0]?.toolId).toBe(BALLPOINT_ID);
    expect(t.history.top?.label).toBe('Stroke');
  });

  it('commits nothing and clears wet ink when a stroke-end filter consumes the stroke', async () => {
    const t = await setup({ consume: true });
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    t.tool.onPointerUp(pointer([reading(30, 10, 20)]));
    expect(t.candidates).toHaveLength(1);
    expect(t.page.strokeIds()).toEqual([]);
    expect(t.log.at(-1)).toBe('clear');
  });

  it('writes nothing while read-only (D4) and on cancel', async () => {
    const ro = await setup({ readOnly: true });
    ro.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    ro.tool.onPointerUp(pointer([reading(30, 10, 20)]));
    expect(ro.page.strokeIds()).toEqual([]);
    expect(ro.candidates).toHaveLength(0);

    const t = await setup();
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    t.tool.onPointerMove(pointer([reading(30, 10, 20)]));
    t.tool.onPointerCancel(pointer([]), 'palm');
    expect(t.page.strokeIds()).toEqual([]);
    expect(t.log.at(-1)).toBe('clear');
    // A late up for a cancelled contact does nothing.
    t.tool.onPointerUp(pointer([reading(40, 10, 30)]));
    expect(t.page.strokeIds()).toEqual([]);
  });

  it('splits strokes over the sample limit into pieces that share their boundary sample', () => {
    const n = 12;
    const stroke = makeStroke({
      x: Array.from({ length: n }, (_, i) => i * 2),
      y: Array.from({ length: n }, () => 5),
    });
    const pieces = splitForStorage(stroke, 5);
    expect(pieces.map((p) => p.samples.x.length)).toEqual([5, 5, 4]);
    expect(pieces[0]?.samples.x.at(-1)).toBe(pieces[1]?.samples.x[0]);
    expect(splitForStorage(stroke)).toEqual([stroke]);
  });

  it('records the audio reference while a recording clock runs', async () => {
    const recording = manualRecording(1200);
    const t = await setup({ recording: recording.clock });
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    t.tool.onPointerUp(pointer([reading(30, 10, 20)]));
    expect(storedStrokes(t.page)[0]?.audio).toEqual({
      recordingId: RECORDING_ID,
      offsetMs: 1200,
    });
  });

  it('links a stroke to the recording offset at pen-down, even when recording pauses or stops before lift', async () => {
    const recording = manualRecording(1000);
    const t = await setup({ recording: recording.clock });
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    recording.set(2500);
    t.tool.onPointerMove(pointer([reading(20, 10, 1500)]));
    recording.set(4500);
    t.tool.onPointerUp(pointer([reading(30, 10, 3500)]));
    // Pen-down offset, not the lift offset (erase splits add each piece's start time to it).
    expect(storedStrokes(t.page)[0]?.audio).toEqual({ recordingId: RECORDING_ID, offsetMs: 1000 });

    recording.set(6000);
    t.tool.onPointerDown(pointer([reading(10, 40, 5000)]));
    t.tool.onPointerMove(pointer([reading(20, 40, 5100)]));
    recording.set(null);
    t.tool.onPointerUp(pointer([reading(30, 40, 5200)]));
    expect(
      storedStrokes(t.page)
        .map((stroke) => stroke.audio?.offsetMs ?? -1)
        .sort((a, b) => a - b),
    ).toEqual([1000, 6000]);
  });

  it('does not link a stroke when the recording starts mid-stroke', async () => {
    const recording = manualRecording(null);
    const t = await setup({ recording: recording.clock });
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    recording.set(0);
    t.tool.onPointerMove(pointer([reading(20, 10, 8)]));
    recording.set(40);
    t.tool.onPointerUp(pointer([reading(30, 10, 16)]));
    const [stroke] = storedStrokes(t.page);
    expect(stroke).toBeDefined();
    expect(stroke?.audio).toBeUndefined();
  });

  it('rounds the pen-down offset and drops a malformed reference instead of the stroke', async () => {
    expect(audioAtPenDown(undefined)).toBeNull();
    expect(audioAtPenDown(manualRecording(1200.6).clock)).toEqual({
      recordingId: RECORDING_ID,
      offsetMs: 1201,
    });
    const broken: RecordingClock = {
      current: () => ({ recordingId: 'not-a-recording-id', offsetMs: 10 }),
      subscribe: () => () => undefined,
    };
    expect(audioAtPenDown(broken)).toBeNull();
    const t = await setup({ recording: broken });
    t.tool.onPointerDown(pointer([reading(10, 10, 0)]));
    t.tool.onPointerUp(pointer([reading(30, 10, 20)]));
    const [stroke] = storedStrokes(t.page);
    expect(stroke).toBeDefined();
    expect(stroke?.audio).toBeUndefined();
  });

  it("matches the engine core's default tool id and fallback style (B1b-fix ruling 1.5)", () => {
    expect(DEFAULT_TOOL_ID).toBe(BALLPOINT_ID);
    expect(DEFAULT_TOOL_STYLE).toEqual(BALLPOINT_DEFAULT_STYLE);
    expect(Object.isFrozen(DEFAULT_TOOL_STYLE)).toBe(true);
    expect(createDefaultToolSettings().style(BALLPOINT_ID)).toEqual(BALLPOINT_DEFAULT_STYLE);
  });
});
