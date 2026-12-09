/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * P-PDF (Q1 §4), labelled "B7g format": the export and size rows measure the export as B7g leaves it (the fineliner
 * and the highlighter as stroked cubic centrelines, B7f; every filled outline's contours refit as closed cubic paths
 * within ε 0.3 pt, B7g; `docs/notes/B7f.md`, `docs/notes/B7g.md`). Run alone:
 *
 *   npx vitest bench --run src/test/bench/pdf.bench.ts --project "node*"
 *
 * - 20-page export: a generated notebook of 20 Letter pages with 100 strokes each (`generateNotebook`, the Q1 tool mix,
 *   seed 0x5101), exported whole as the sheet runs it (`exportNotebookPdf`: the plan on the main thread over the real
 *   `createTestServices()` stores, then the `export` worker's handler in process, every message structured-cloned with
 *   its transfer list). Wall and CPU time (`process.cpuUsage`, which a loaded machine inflates less) per export;
 *   target <= 5.0 s desktop (the iPad's 8.0 s is the protocol's).
 * - Size per 1,000 strokes (PRD PDF-2 as amended by B7f, owner decision 1A; recorded with a pass/fail column, never
 *   asserted): 4 blank pages, then the same 4 pages with 1,000 variable-width strokes (ballpoint, fountain), 1,000
 *   uniform-width strokes (fineliner, highlighter) or 1,000 pencil strokes; each class's increment over the blank file,
 *   against `PDF_SIZE_BUDGET`'s bytes per variable-width and per uniform-width stroke (520 B and 360 B since B7f, so
 *   520 KB and 360 KB per 1,000; 1 KB = 1,000 B). There is no source PDF, so the budget's source factor plays no part.
 *   The pencil is recorded only (B7 R9 keeps its strokes outside the counted part).
 * - `generateSyntheticPdf(100)` and `(500)` generation time (the fixture's <= 50 ms target, recorded only).
 *
 * Node has no canvas, so two browser-only steps are stubbed as in B7's `pdfExport.bench.ts`: the source tone probe
 * (no source pages here) and the text measure. B7's bench runs unchanged beside this one.
 */
import { describe, expect, test } from 'vitest';
import { TOOL } from '@/ink';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { runPdfExport, type ExportWorkerPort, type RasterRunBox } from '@/features/export/client';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { createFontFiles, type FontFiles } from '@/features/export/fontFiles';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { PDF_SIZE_BUDGET } from '@/features/export/pdf/budget';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { buildExportPlan } from '@/features/export/plan';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import type { ExportOptions } from '@/features/export/protocol';
import {
  exportNotebookPdf,
  type NotebookPdf,
  type NotebookPdfDeps,
  // eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
} from '@/features/export/session';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { handleExportRequest } from '@/features/export/worker';
import { createTestServices, type TestServices } from '../services';
import {
  generateNotebook,
  generateSyntheticPdf,
  type BenchNotebook,
  type ToolMix,
} from './fixtures';
import { load1, recordRow, round, rowFrom, summarize, vcpus, type LoadCell } from './rows';
import { cpuMs, seedBenchNotebook } from './seed';

const BENCH_TIMEOUT_MS = 600_000;
const LABELS = ['B7g format'] as const;
const EXPORT_OPTIONS: ExportOptions = { style: 'asShown', includeLines: true };
/** PRD §7.1: 20 annotated pages in at most 5.0 s on desktop. */
const EXPORT_TARGET_MS = 5000;
const EXPORT_PAGES = 20;
const EXPORT_STROKES_PER_PAGE = 100;
const PROBE_STROKES = 1000;
const PROBE_PAGES = 4;
/** The fixture's generation target (Q1 §4 fixtures). */
const SYNTHETIC_PDF_TARGET_MS = 50;

const VARIABLE_MIX: ToolMix = [
  [TOOL.ballpoint, 0.7],
  [TOOL.fountain, 0.3],
];
const UNIFORM_MIX: ToolMix = [
  [TOOL.fineliner, 0.7],
  [TOOL.highlighter, 0.3],
];
const PENCIL_MIX: ToolMix = [[TOOL.pencil, 1]];

/** The `export` worker run in process: same envelopes and handler, messages structured-cloned with their transfers. */
function inProcessWorker(): ExportWorkerPort {
  const port: ExportWorkerPort = {
    onmessage: null,
    onerror: null,
    postMessage(message, transfer) {
      const { id, payload } = structuredClone(message, { transfer }) as {
        readonly id: string;
        readonly payload: unknown;
      };
      const reply = (data: unknown): void => {
        port.onmessage?.({ data } as MessageEvent<unknown>);
      };
      handleExportRequest(payload, (result, resultTransfer) => {
        reply(structuredClone({ id, ok: true, result }, { transfer: resultTransfer }));
      }).catch((error: unknown) => {
        reply({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
      });
    },
    terminate() {
      // Nothing to stop: the handler has settled by the time the client terminates.
    },
  };
  return port;
}

/** A 1×1 PNG for any run box no embedded font covers (none here: there is no typed text). */
const rasterRunBox: RasterRunBox = () =>
  Promise.resolve({
    png: Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      ),
      (c) => c.charCodeAt(0),
    ),
    widthPx: 1,
    heightPx: 1,
  });

function deps(services: TestServices, fonts: FontFiles): NotebookPdfDeps {
  return {
    services,
    createWorker: inProcessWorker,
    fonts,
    build: (planDeps, request) =>
      buildExportPlan(
        {
          ...planDeps,
          // A source page's tone needs a pdf.js render (no canvas in Node); there are no source pages here.
          pdfTones: (_bytes, pages) => Promise.resolve(pages.map(() => 'light' as const)),
        },
        request,
      ),
    run: (options) =>
      runPdfExport({
        ...options,
        rasterRunBox,
        measureRun: (_run, text) => text.length * 7,
        rasterSources: () => Promise.reject(new Error('no encrypted source in this bench')),
      }),
  };
}

async function exportBytes(
  services: TestServices,
  fonts: FontFiles,
  notebookId: string,
): Promise<number> {
  const pdf: NotebookPdf = await exportNotebookPdf(deps(services, fonts), {
    notebookId,
    pageIds: null,
    options: EXPORT_OPTIONS,
  });
  expect(pdf.skipped).toBe(0);
  return (await pdf.file.blob.arrayBuffer()).byteLength;
}

function probeNotebook(mix: ToolMix | null): BenchNotebook {
  const nb = generateNotebook(
    PROBE_PAGES,
    mix === null ? 0 : PROBE_STROKES / PROBE_PAGES,
    0x5101,
    mix ?? undefined,
  );
  return { ...nb, title: mix === null ? 'Blank probe' : nb.title };
}

describe('P-PDF: export speed and size (B7g format)', () => {
  test(
    '20-page export, wall and CPU',
    async () => {
      const handle = await createTestServices();
      try {
        const { services } = handle;
        const fonts = createFontFiles();
        const seeded = await seedBenchNotebook(
          services,
          generateNotebook(EXPORT_PAGES, EXPORT_STROKES_PER_PAGE),
        );
        expect(seeded.strokes).toBe(EXPORT_PAGES * EXPORT_STROKES_PER_PAGE);
        const start = load1();
        const wall: number[] = [];
        const cpu: number[] = [];
        let bytes = 0;
        const warmups = 3;
        for (let i = -warmups; i < 7; i++) {
          const w0 = performance.now();
          const c0 = cpuMs();
          bytes = await exportBytes(services, fonts, seeded.notebookId);
          if (i >= 0) {
            wall.push(performance.now() - w0);
            cpu.push(cpuMs() - c0);
          }
        }
        const load: LoadCell = { start, end: load1(), cpus: vcpus() };
        const wallM = summarize(wall, warmups, load);
        const cpuM = summarize(cpu, warmups, load);
        const extra = {
          pages: EXPORT_PAGES,
          strokes: seeded.strokes,
          fileKB: Math.round(bytes / 100) / 10,
        };
        recordRow(
          rowFrom(wallM, {
            id: 'P-PDF',
            metric: 'export-20-wall',
            name: `Export ${String(EXPORT_PAGES)} pages with ${String(seeded.strokes)} strokes (exportNotebookPdf, wall)`,
            unit: 'ms',
            target: `<= ${String(EXPORT_TARGET_MS)} ms desktop`,
            pass: wallM.p50 <= EXPORT_TARGET_MS,
            labels: LABELS,
            source: 'vitest',
            reason: 'pass/fail on the median, never asserted',
            extra,
          }),
        );
        recordRow(
          rowFrom(cpuM, {
            id: 'P-PDF',
            metric: 'export-20-cpu',
            name: `Export ${String(EXPORT_PAGES)} pages with ${String(seeded.strokes)} strokes (exportNotebookPdf, process CPU)`,
            unit: 'ms',
            target: `<= ${String(EXPORT_TARGET_MS)} ms desktop`,
            pass: cpuM.p50 <= EXPORT_TARGET_MS,
            labels: LABELS,
            source: 'vitest',
            reason:
              'process CPU time, which counts V8 helper threads too (an upper bound); never asserted',
            extra,
          }),
        );
      } finally {
        await handle.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );

  test(
    'bytes per 1,000 strokes: variable, uniform, pencil',
    async () => {
      const handle = await createTestServices();
      try {
        const { services } = handle;
        const fonts = createFontFiles();
        const start = load1();
        const sizes = new Map<string, number>();
        const classes: [string, ToolMix | null][] = [
          ['blank', null],
          ['variable', VARIABLE_MIX],
          ['uniform', UNIFORM_MIX],
          ['pencil', PENCIL_MIX],
        ];
        for (const [name, mix] of classes) {
          const seeded = await seedBenchNotebook(services, probeNotebook(mix));
          sizes.set(name, await exportBytes(services, fonts, seeded.notebookId));
        }
        const load: LoadCell = { start, end: load1(), cpus: vcpus() };
        const blank = sizes.get('blank') ?? NaN;
        // Bytes per stroke equal KB per 1,000 strokes (1 KB = 1,000 B).
        const perThousand = (name: string): number =>
          ((sizes.get(name) ?? NaN) - blank) / PROBE_STROKES;
        const rows: [string, string, number | null][] = [
          ['variable', 'ballpoint 70 %, fountain 30 %', PDF_SIZE_BUDGET.variableStrokeBytes],
          ['uniform', 'fineliner 70 %, highlighter 30 %', PDF_SIZE_BUDGET.uniformStrokeBytes],
          ['pencil', 'pencil (outside the PDF-2 budget, R9)', null],
        ];
        for (const [name, mixLabel, budget] of rows) {
          const kb = perThousand(name);
          recordRow({
            id: 'P-PDF',
            metric: `size-${name}`,
            name: `PDF bytes per 1,000 ${name}-width strokes over ${String(PROBE_PAGES)} blank pages (${mixLabel})`,
            unit: 'KB',
            p50: round(kb),
            p95: round(kb),
            n: 1,
            warmups: 0,
            target: budget === null ? 'recorded only' : `<= ${String(budget)} KB per 1,000 strokes`,
            pass: budget === null ? null : kb <= budget,
            labels: [...LABELS, 'deterministic'],
            load,
            status: 'measured',
            reason:
              'deterministic byte count (one export; the size does not vary run to run); never asserted',
            source: 'vitest',
            extra: {
              blankKB: Math.round(blank / 100) / 10,
              fileKB: Math.round((sizes.get(name) ?? NaN) / 100) / 10,
            },
          });
        }
      } finally {
        await handle.dispose();
      }
    },
    BENCH_TIMEOUT_MS,
  );

  test(
    'generateSyntheticPdf(100) and (500)',
    async () => {
      for (const pages of [100, 500] as const) {
        // The generator is async: time each run by hand with `measure`'s counts (3 warm-ups, 7 samples).
        const start = load1();
        const samples: number[] = [];
        let size = 0;
        for (let i = -3; i < 7; i++) {
          const t0 = performance.now();
          size = (await generateSyntheticPdf(pages)).byteLength;
          if (i >= 0) samples.push(performance.now() - t0);
        }
        const m = summarize(samples, 3, { start, end: load1(), cpus: vcpus() });
        expect(size).toBeGreaterThan(pages * 100);
        recordRow(
          rowFrom(m, {
            id: 'P-PDF',
            metric: `synthetic-pdf-${String(pages)}`,
            name: `generateSyntheticPdf(${String(pages)}) generation (fixture)`,
            unit: 'ms',
            target:
              pages === 100
                ? `<= ${String(SYNTHETIC_PDF_TARGET_MS)} ms p50 (fixture target, recorded only)`
                : `recorded only (the <= ${String(SYNTHETIC_PDF_TARGET_MS)} ms target is for 100 pages)`,
            pass: pages === 100 ? m.p50 <= SYNTHETIC_PDF_TARGET_MS : null,
            labels: ['fixture'],
            source: 'vitest',
            extra: { sizeKB: Math.round(size / 100) / 10 },
          }),
        );
      }
    },
    BENCH_TIMEOUT_MS,
  );
});
