/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * P-AUD (Q1 §4): the recorder's 1 s chunk flush (PRD §11.2, `MediaRecorder.start(1000)`), i.e. one `writeRecChunk` of
 * a 1 s Opus-sized chunk (16 KB at 128 kbit/s, as `Uint8Array`, the WebKit fallback shape) into `recChunks` with strict
 * durability, on `fake-indexeddb` in Node. Each sample is one write, as the recorder makes one per second; wall and
 * process CPU time per write are recorded (the PRD sets no number: recorded only). Run alone:
 *
 *   npx vitest bench --run src/test/bench/audio.bench.ts --project "node*"
 *
 * The B8 1,000-stroke replay redraw (`<= 8 ms` p95) needs a canvas, `Path2D` and the replay bar, which the Node bench
 * project lacks; it is recorded as not measured on the server (B8's jsdom figure and the iPad protocol cover it).
 */
import { describe, expect, test } from 'vitest';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { readSegmentChunks, writeRecChunk, type RecChunkRow } from '@/features/audio/chunks';
import { createTestServices } from '../services';
import { mulberry32 } from './fixtures';
import { BENCH_SEED, load1, recordRow, rowFrom, summarize, vcpus } from './rows';
import { cpuMs } from './seed';

const BENCH_TIMEOUT_MS = 300_000;
/** 1 s of Opus at 128 kbit/s. */
const CHUNK_BYTES = 16_000;
const WARMUPS = 3;
/** One minute of recording, one write per second. */
const CHUNKS = 60;

function chunkBytes(random: () => number): Uint8Array {
  const bytes = new Uint8Array(CHUNK_BYTES);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(random() * 256);
  return bytes;
}

describe('P-AUD: 1 s recChunks write', () => {
  test(
    'writeRecChunk per 1 s chunk, wall and CPU',
    async () => {
      const handle = await createTestServices();
      try {
        const { store } = handle.services;
        const random = mulberry32(BENCH_SEED);
        const data = Array.from({ length: WARMUPS + CHUNKS }, () => chunkBytes(random));
        const peaks = new Uint8Array(50).map(() => Math.floor(random() * 256));
        const start = load1();
        const wall: number[] = [];
        const cpu: number[] = [];
        for (let i = 0; i < WARMUPS + CHUNKS; i++) {
          const row: RecChunkRow = {
            notebookId: 'nb-bench',
            mime: 'audio/webm;codecs=opus',
            startMs: i * 1000,
            durationMs: 1000,
            createdAtMs: 1_765_000_000_000 + i * 1000,
            data: data[i] ?? new Uint8Array(0),
            peaks,
          };
          const w0 = performance.now();
          const c0 = cpuMs();
          await writeRecChunk(store, ['rec-bench', 0, i], row);
          if (i >= WARMUPS) {
            wall.push(performance.now() - w0);
            cpu.push(cpuMs() - c0);
          }
        }
        const load = { start, end: load1(), cpus: vcpus() };
        const stored = await readSegmentChunks(store, 'rec-bench', 0);
        expect(stored.length).toBe(WARMUPS + CHUNKS);
        const extra = { chunkBytes: CHUNK_BYTES, chunks: CHUNKS };
        recordRow(
          rowFrom(summarize(wall, WARMUPS, load), {
            id: 'P-AUD',
            metric: 'chunk-write-wall',
            name: 'writeRecChunk of a 1 s chunk (16 KB, strict durability, fake-indexeddb), wall',
            unit: 'ms',
            target: 'recorded only (PRD §11.2 sets no number)',
            labels: [],
            source: 'vitest',
            extra,
          }),
        );
        recordRow(
          rowFrom(summarize(cpu, WARMUPS, load), {
            id: 'P-AUD',
            metric: 'chunk-write-cpu',
            name: 'writeRecChunk of a 1 s chunk (16 KB, strict durability, fake-indexeddb), process CPU',
            unit: 'ms',
            target: 'recorded only (PRD §11.2 sets no number)',
            labels: [],
            source: 'vitest',
            reason: 'process CPU time includes V8 helper threads (an upper bound)',
            extra,
          }),
        );
        recordRow({
          id: 'P-AUD',
          metric: 'replay-redraw-1000',
          name: 'B8 replay redraw of 1,000 strokes while scrubbing',
          unit: 'ms',
          p50: null,
          p95: null,
          n: 0,
          warmups: 0,
          target: '<= 8 ms p95',
          pass: null,
          labels: [],
          load: null,
          status: 'not measured',
          reason:
            'needs a canvas, Path2D and the replay bar with a seeded recording, which the Node bench project lacks and ' +
            'the @perf spec does not seed; B8 measured p95 < 2.0 ms in jsdom (asserted < 25 ms); iPad protocol step 4 ' +
            'and a follow-up cover it',
          source: 'vitest',
        });
      } finally {
        await handle.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );
});
