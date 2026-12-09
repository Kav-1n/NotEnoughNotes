/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * P-COMMIT (Q1, PRD §10): the DocStore commit path and the boot sweeps on `fake-indexeddb` in Node, labelled
 * "after Q3". Q3 changed only `src/storage/purge.ts`, so of these rows only `reconcilePurges` times code it changed.
 * Run alone:
 *
 *   npx vitest bench --run src/test/bench/store.bench.ts --project "node*"
 *
 * - Stroke commit: one generated stroke `setStroke` (origin `local`) until `docStore.flush()` resolves, i.e. the op is
 *   committed (target <= 50 ms p95, B2 measured 1.30 ms).
 * - 1,000-op cold replay: 1,000 strokes committed one by one, then a fresh handle on the same database opens the page
 *   (target <= 1.0 s, B2 measured 29.73 ms). Compaction never runs: the test frames and clock never advance.
 * - `loadDevice` on that store, `reconcilePurges` and `runBlobGc` over a 20-notebook library with nothing to purge
 *   or collect (the sweeps every launch pays). The sweeps run on a real-clock scheduler whose frames are timers.
 */
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, test } from 'vitest';
import { systemClock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import { createScheduler, type Scheduler } from '@/lib/scheduler';
import { pageDocId, pageOf } from '@/model';
import { runBlobGc } from '@/storage/blobGc';
import { loadDevice } from '@/storage/boot';
import { reconcilePurges } from '@/storage/purge';
import { createTestServices, type TestServicesHandle } from '../services';
import { generateNotebook, generateStrokePage } from './fixtures';
import {
  load1,
  measureAsync,
  MIN_SAMPLES,
  MIN_WARMUPS,
  recordRow,
  rowFrom,
  summarize,
  vcpus,
} from './rows';
import { seedBenchNotebook } from './seed';

const BENCH_TIMEOUT_MS = 600_000;
const LABELS = ['after Q3'] as const;
const REPLAY_OPS = 1000;

/** A scheduler whose frames are macrotasks on the real clock, so lane slices run back to back. */
function timerScheduler(): Scheduler {
  return createScheduler({
    clock: systemClock,
    frames: {
      request(cb) {
        const handle = setTimeout(cb, 0);
        return () => {
          clearTimeout(handle);
        };
      },
    },
  });
}

describe('P-COMMIT: DocStore commit and replay (after Q3)', () => {
  test(
    'stroke commit latency',
    async () => {
      const h = await createTestServices();
      try {
        const seeded = await seedBenchNotebook(h.services, generateNotebook(1, 0));
        const pageId = seeded.pageIds[0] ?? '';
        const docId = pageDocId(pageId);
        const page = pageOf(await h.services.docStore.open(docId), h.services.model);
        const strokes = generateStrokePage(80);
        const m = await measureAsync(
          async (i) => {
            const stroke = strokes[i < 0 ? -i : i + 5];
            if (stroke === undefined) throw new Error('fixture too short');
            page.setStroke(`c${String(i)}`, stroke.bytes, 'local');
            await h.services.docStore.flush();
          },
          { warmups: 5, n: 60 },
        );
        recordRow(
          rowFrom(m, {
            id: 'P-COMMIT',
            metric: 'commit',
            name: 'Stroke commit: setStroke until flush() resolves (fake-indexeddb, Node)',
            unit: 'ms',
            target: '<= 50 ms p95',
            pass: m.p95 <= 50,
            labels: LABELS,
            source: 'vitest',
          }),
        );
        h.services.docStore.release(docId);
        expect(m.p95).toBeGreaterThan(0);
      } finally {
        await h.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );

  test(
    '1,000-op cold replay, loadDevice, reconcilePurges, runBlobGc',
    async () => {
      const indexedDB = new IDBFactory();
      const dbName = 'q1-bench-replay';
      let pageId = '';
      const writer = await createTestServices({ indexedDB, dbName });
      try {
        for (let n = 0; n < 20; n++) {
          await seedBenchNotebook(writer.services, generateNotebook(3, 30, 0x5101 + n));
        }
        const seeded = await seedBenchNotebook(writer.services, generateNotebook(1, 0));
        pageId = seeded.pageIds[0] ?? '';
        const docId = pageDocId(pageId);
        const page = pageOf(await writer.services.docStore.open(docId), writer.services.model);
        const strokes = generateStrokePage(REPLAY_OPS);
        for (const stroke of strokes) {
          page.setStroke(stroke.id, stroke.bytes, 'local');
          await writer.services.docStore.flush();
        }
        writer.services.docStore.release(docId);
      } finally {
        await writer.dispose();
      }

      const handles: TestServicesHandle[] = [];
      const fresh = async (): Promise<TestServicesHandle> => {
        const h = await createTestServices({ indexedDB, dbName });
        handles.push(h);
        return h;
      };
      try {
        let strokeCount = 0;
        // Each sample opens the page in a fresh handle (cold: nothing in memory); only the open is timed.
        const openCold = async (): Promise<number> => {
          const h = await fresh();
          const t0 = performance.now();
          const doc = await h.services.docStore.open(pageDocId(pageId));
          const ms = performance.now() - t0;
          strokeCount = doc.getMap('strokes').size;
          h.services.docStore.release(pageDocId(pageId));
          await h.dispose();
          return ms;
        };
        const start = load1();
        for (let i = 0; i < MIN_WARMUPS; i++) await openCold();
        const samples: number[] = [];
        for (let i = 0; i < MIN_SAMPLES; i++) samples.push(await openCold());
        const replay = summarize(samples, MIN_WARMUPS, { start, end: load1(), cpus: vcpus() });
        expect(strokeCount).toBe(REPLAY_OPS);
        recordRow(
          rowFrom(replay, {
            id: 'P-COMMIT',
            metric: 'replay-1000',
            name: '1,000-op cold replay: docStore.open() of a page with 1,000 committed ops (fresh handle)',
            unit: 'ms',
            target: '<= 1000 ms',
            pass: replay.p95 <= 1000,
            labels: LABELS,
            source: 'vitest',
            extra: { ops: REPLAY_OPS, strokes: strokeCount },
          }),
        );

        const h = await fresh();
        const device = await measureAsync(() =>
          loadDevice(h.services.store, { clock: systemClock, ids: createIdFactory() }),
        );
        recordRow(
          rowFrom(device, {
            id: 'P-COMMIT',
            metric: 'loadDevice',
            name: 'loadDevice on an existing store (20 notebooks + 1,000-op page)',
            unit: 'ms',
            target: 'recorded only',
            labels: LABELS,
            source: 'vitest',
          }),
        );

        const scheduler = timerScheduler();
        const purges = await measureAsync(() =>
          reconcilePurges(
            {
              store: h.services.store,
              docStore: h.services.docStore,
              model: h.services.model,
              scheduler,
            },
            { recoveredTitle: (title) => `${title} (recovered)` },
          ),
        );
        recordRow(
          rowFrom(purges, {
            id: 'P-COMMIT',
            metric: 'reconcilePurges',
            name: 'reconcilePurges sweep, 21 notebooks, nothing to purge (timer frames)',
            unit: 'ms',
            target: 'recorded only',
            labels: LABELS,
            source: 'vitest',
          }),
        );

        const gc = await measureAsync(() =>
          runBlobGc({
            store: h.services.store,
            docs: h.services.docStore,
            scheduler,
            clock: systemClock,
          }),
        );
        recordRow(
          rowFrom(gc, {
            id: 'P-COMMIT',
            metric: 'runBlobGc',
            name: 'runBlobGc sweep, 21 notebooks, no blobs (timer frames)',
            unit: 'ms',
            target: 'recorded only',
            labels: LABELS,
            source: 'vitest',
          }),
        );
        expect(gc.p50).toBeGreaterThan(0);
      } finally {
        for (const h of handles) await h.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );
});
