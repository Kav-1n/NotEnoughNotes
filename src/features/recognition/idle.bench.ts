/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * Main-thread time per recognised line (B10, SRCH-2: at most 4 ms p95). Not part of `ci`; Q1 times `recognizeLine` on a
 * real iPad. Run locally:
 *
 *   npx vitest bench --run src/features/recognition/idle.bench.ts --project "node*"
 *
 * The real idle recogniser runs over the real page documents and `derived` store of `createTestServices()`. The worker
 * is a fake that answers at once: each request is packed and structured-cloned with its transfer list, as `postMessage`
 * does, each reply is cloned, and the line grouping (worker work) is computed outside the timed span. Each page is
 * dense: 25 lines of 30 strokes of 100 samples.
 *
 * A sample is the recogniser's work for one line, from the page's `open` to the line's `post` (so the first line of a
 * page also carries the page's stroke read, the segmentation round trip and the stored-line read), then from `post` to
 * `post`. The recogniser waits for quiet before every step; here that wait holds it until the app's other background
 * work has finished (the flush, compaction, library bookkeeping: frames and macrotasks until no frame is queued), as
 * the real 2 s quiet and the worker's second per line leave room for that work, and no frame runs while the recogniser
 * works, so no other component's frame work lands in a sample.
 *
 * The clock is the process's CPU time (`process.cpuUsage`), which a loaded machine does not inflate. It counts V8's
 * helper threads (concurrent GC, compilers) as well, and garbage left by the bench's own edits can be collected inside
 * a sample: an upper bound, as is the storage, since fake-indexeddb runs here what a browser runs off the main thread.
 * (`process.threadCpuUsage` would leave the helpers out, but on Linux it only advances at scheduler ticks, too coarse
 * for one line.)
 *
 * Cases: a first pass over every line of 4 closed pages (each page loads from storage), then 20 edits that each change
 * one line of a page that stays open, as the editor holds the page being written on (the whole page's work for that
 * single line). Both count towards the budget. Then 8 edits of a page that is closed again before the recogniser runs
 * (a synced change to a page nobody has open), where loading the page lands on that one line: reported, not asserted.
 */
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { describe, expect, test } from 'vitest';
import { encodeStroke } from '@/ink';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { makeStroke } from '@/test/ink/fixtures';
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createIdleRecognizer, type HwrMessage } from './idle';
import {
  recognizeRequest,
  segmentRequest,
  transferOf,
  type SegmentedLine,
  type StrokeBytes,
} from './protocol';

const PAGES = 4;
const LINES = 25;
const STROKES_PER_LINE = 30;
const SAMPLES_PER_STROKE = 100;
const EDITS = 20;
const CLOSED_EDITS = 8;
const PER_LINE_P95_BUDGET_MS = 4;
const BENCH_TIMEOUT_MS = 600_000;
/** Macrotasks in a row without a queued frame before the app counts as settled. */
const SETTLE_TICKS = 50;
/** A recogniser that has not posted by then has stopped or hangs. */
const WAIT_TIMEOUT_MS = 60_000;
const MODEL = 'trocr@bench';

interface CpuClock {
  cpuUsage?: () => { readonly user: number; readonly system: number };
}

const proc = (globalThis as { process?: CpuClock }).process;

/** The process's CPU time in ms (wall time where the runtime has no CPU clock). */
function cpuMs(): number {
  const usage = proc?.cpuUsage?.();
  return usage === undefined ? performance.now() : (usage.user + usage.system) / 1000;
}

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** Settles `promise` while stepping frames (flushes and compaction run in scheduler slices). */
async function drive(handle: TestServicesHandle, promise: Promise<unknown>): Promise<void> {
  const state = { done: false };
  const finish = (): void => {
    state.done = true;
  };
  void promise.then(finish, finish);
  for (let i = 0; i < 4000 && !state.done; i++) {
    await tick();
    handle.frames.step();
  }
  await promise;
}

/** Steps frames and macrotasks until no frame has been queued for `SETTLE_TICKS` macrotasks in a row. */
async function settle(handle: TestServicesHandle): Promise<void> {
  let calm = 0;
  for (let i = 0; i < 20_000 && calm < SETTLE_TICKS; i++) {
    await tick();
    calm = handle.frames.step() === 0 ? calm + 1 : 0;
  }
  expect(calm).toBe(SETTLE_TICKS);
}

/** A handwriting-like stroke: a wobbly run of `SAMPLES_PER_STROKE` samples with pressure. */
function strokeBytes(line: number, n: number, variant: number): Uint8Array {
  const x: number[] = [];
  const y: number[] = [];
  const pressure: number[] = [];
  const left = 40 + n * 22 + variant;
  const baseline = 80 + line * 34;
  for (let i = 0; i < SAMPLES_PER_STROKE; i++) {
    const a = (i / SAMPLES_PER_STROKE) * Math.PI * 4;
    x.push(left + i * 0.18 + Math.sin(a) * 3);
    y.push(baseline - 10 + Math.cos(a + n) * 9);
    pressure.push(0.4 + 0.2 * Math.sin(a / 2));
  }
  return encodeStroke(makeStroke({ x, y, pressure }));
}

/** Unique per page (`p<page>l<line>-<n>`), as stroke ids are in the app. */
const strokeId = (page: number, line: number, n: number): string =>
  `p${String(page)}l${String(line).padStart(2, '0')}-${String(n).padStart(3, '0')}`;

/** What the fake worker's segmentation returns: strokes `p…l…-…` form line `p…l…`. */
function linesOf(ids: readonly string[]): SegmentedLine[] {
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const key = id.slice(0, id.indexOf('-'));
    const list = groups.get(key) ?? [];
    list.push(id);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => {
      const strokeIds = [...list].sort();
      return {
        strokeIds,
        bounds: { x: 40, y: 0, w: 700, h: 30 },
        hash: `${key}:${strokeIds.join(',')}`,
      };
    });
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? NaN;
}

function report(label: string, samples: readonly number[]): void {
  const sorted = [...samples].sort((a, b) => a - b);
  console.info(
    `[bench] ${label}: n=${String(sorted.length)} p50=${percentile(sorted, 0.5).toFixed(2)} ms ` +
      `p95=${percentile(sorted, 0.95).toFixed(2)} ms max=${(sorted.at(-1) ?? NaN).toFixed(2)} ms`,
  );
}

describe('idle recognition, main thread', () => {
  test(
    'time per recognised line',
    async () => {
      const handle = await createTestServices();
      try {
        const s = handle.services;
        const pageIds = Array.from({ length: PAGES }, (_, i) => `bench-page-${String(i)}`);
        const ids = new Map<string, string[]>();

        // A notebook of dense pages, flushed and compacted before the recogniser starts.
        const entry = s.library.accessor.notebooks.create({ title: 'Bench' });
        const nbDoc = await s.docStore.open(notebookDocId(entry.id));
        const notebook = notebookOf(nbDoc, s.model);
        notebook.ensureMeta({ notebookId: entry.id });
        for (const id of pageIds) notebook.pages.create({ id });
        s.docStore.release(notebookDocId(entry.id));
        let bytes = 0;
        for (const [index, pageId] of pageIds.entries()) {
          const doc = await s.docStore.open(pageDocId(pageId));
          const page = pageOf(doc, s.model);
          const list: string[] = [];
          for (let line = 0; line < LINES; line++) {
            for (let n = 0; n < STROKES_PER_LINE; n++) {
              const id = strokeId(index, line, n);
              const record = strokeBytes(line, n, 0);
              bytes += record.byteLength;
              page.setStroke(id, record);
              list.push(id);
            }
          }
          ids.set(pageId, list);
          s.docStore.release(pageDocId(pageId));
        }
        await drive(handle, s.docStore.flush());
        for (const docId of [notebookDocId(entry.id), ...pageIds.map((id) => pageDocId(id))])
          await drive(handle, s.docStore.compactNow(docId));
        await settle(handle);
        const strokes = PAGES * LINES * STROKES_PER_LINE;
        console.info(
          `[bench] ${String(PAGES)} pages x ${String(LINES)} lines x ${String(STROKES_PER_LINE)} strokes x ` +
            `${String(SAMPLES_PER_STROKE)} samples: ${(bytes / strokes).toFixed(0)} B per stroke record; ` +
            `clock: ${proc?.cpuUsage === undefined ? 'wall time' : 'process CPU time'}`,
        );

        // Per page: its current lines (worker work, computed outside the timed span) and the open stamp.
        const lines = new Map<string, SegmentedLine[]>();
        for (const [pageId, list] of ids) lines.set(pageId, linesOf(list));
        const pageOfDoc = new Map<string, string>(pageIds.map((id) => [pageDocId(id), id]));
        let current = '';
        let mark = 0;
        let pageOpens = 0;
        const samples: number[] = [];
        let posted = 0;
        const stopped: unknown[] = [];

        // The recogniser's quiet wait: open only once the app has settled.
        let gate: Promise<void> = Promise.resolve();
        let openGate: () => void = () => undefined;
        const closeGate = (): void => {
          gate = new Promise<void>((resolve) => {
            openGate = resolve;
          });
        };
        closeGate();

        // `until` resolves at the post that reaches its count (or when the recogniser stops).
        let goal = 0;
        let reached: (() => void) | null = null;
        const check = (): void => {
          if (posted < goal && stopped.length === 0) return;
          const resolve = reached;
          reached = null;
          resolve?.();
        };
        const until = async (count: number): Promise<void> => {
          goal = count;
          let timer: ReturnType<typeof setTimeout> | undefined;
          await new Promise<void>((resolve) => {
            reached = resolve;
            timer = setTimeout(resolve, WAIT_TIMEOUT_MS);
            check();
          });
          clearTimeout(timer);
          expect(stopped).toEqual([]);
          expect(posted).toBe(count);
        };

        const recognizer = createIdleRecognizer({
          docStore: {
            open: (docId) => {
              const pageId = pageOfDoc.get(docId);
              if (pageId !== undefined) {
                current = pageId;
                pageOpens += 1;
                mark = cpuMs();
              }
              return s.docStore.open(docId);
            },
            release: (docId) => {
              s.docStore.release(docId);
            },
            subscribeCommitted: (cb) => s.docStore.subscribeCommitted(cb),
            recovered: () => s.docStore.recovered(),
          },
          store: s.store,
          model: s.model,
          library: s.library,
          session: { currentNotebookId: entry.id },
          scheduler: { quiet: () => gate },
          modelId: MODEL,
          segment: (request: readonly StrokeBytes[]) => {
            const payload = segmentRequest(request);
            structuredClone(payload, { transfer: transferOf(payload) });
            return Promise.resolve(structuredClone(lines.get(current) ?? []));
          },
          recognize: (records) => {
            const payload = recognizeRequest('https://app.example/', records);
            structuredClone(payload, { transfer: transferOf(payload) });
            return Promise.resolve(structuredClone('hello world'));
          },
          post: (message: HwrMessage) => {
            structuredClone(message);
            const now = cpuMs();
            samples.push(now - mark);
            mark = now;
            posted += 1;
            check();
          },
          onProgress: () => undefined,
          onStopped: (error) => {
            stopped.push(error);
            check();
          },
        });

        try {
          openGate();
          await until(PAGES * LINES);
          const firstPass = samples.splice(0);
          report(`first pass, every line (${String(PAGES * LINES)} lines)`, firstPass);
          // The pass ends with the notebook's marker write.
          await settle(handle);

          // One edit replaces one stroke of one line; the recogniser then does the page's work for that line alone.
          const edit = async (round: number, keepOpen: boolean): Promise<number[]> => {
            closeGate();
            const index = round % PAGES;
            const pageId = pageIds[index] ?? '';
            const docId = pageDocId(pageId);
            const line = (round * 7) % LINES;
            const list = ids.get(pageId) ?? [];
            const gone = strokeId(index, line, 0);
            const added = `${gone}x${String(round)}`;
            const next = list.filter((id) => id !== gone && !id.startsWith(`${gone}x`));
            next.push(added);
            next.sort();
            ids.set(pageId, next);
            lines.set(pageId, linesOf(next));
            const page = pageOf(await s.docStore.open(docId), s.model);
            for (const id of list)
              if (id === gone || id.startsWith(`${gone}x`)) page.deleteStroke(id);
            page.setStroke(added, strokeBytes(line, 0, round + 1));
            if (!keepOpen) s.docStore.release(docId);
            const before = posted;
            await drive(handle, s.docStore.flush());
            await settle(handle);
            openGate();
            await until(before + 1);
            if (keepOpen) s.docStore.release(docId);
            return samples.splice(0);
          };

          const changed: number[] = [];
          for (let round = 0; round < EDITS; round++) changed.push(...(await edit(round, true)));
          report(`one changed line, page open (${String(EDITS)} edits)`, changed);

          const closed: number[] = [];
          for (let round = EDITS; round < EDITS + CLOSED_EDITS; round++)
            closed.push(...(await edit(round, false)));
          report(
            `one changed line, page closed (${String(CLOSED_EDITS)} edits, not asserted)`,
            closed,
          );

          // Each page was read once per pass or edit: no second run of a page shared a sample.
          expect(pageOpens).toBe(PAGES + EDITS + CLOSED_EDITS);
          const all = [...firstPass, ...changed].sort((a, b) => a - b);
          report('first pass and open-page lines (asserted)', all);
          expect(percentile(all, 0.95)).toBeLessThanOrEqual(PER_LINE_P95_BUDGET_MS);
        } finally {
          recognizer.dispose();
          // A recogniser held at the gate sees the abort once it passes.
          openGate();
        }
      } finally {
        await handle.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );
});
