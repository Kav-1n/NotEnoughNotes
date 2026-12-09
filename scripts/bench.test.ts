/**
 * `npm run bench` smoke test (Q1 §2, under 2 s): every fixture generator at N = 5, the baseline schema and its 12 PRD
 * ids, the queued-run detection, and the zero-cost diagnostics path the HUD relies on while it is hidden.
 */
import fs from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { createDiagnostics } from '../src/engine/diagnostics/diagnostics.ts';
import { decodeStroke } from '../src/ink/codec/index.ts';
import {
  generateNotebook,
  generateSearchCorpus,
  generateStrokeData,
  generateStrokePage,
  generateSyntheticPdf,
} from '../src/test/bench/fixtures.ts';
import {
  BENCH_SEED,
  ROW_IDS,
  measure,
  percentile,
  rowFrom,
  summarize,
  type BenchRow,
  type RowId,
} from '../src/test/bench/rows.ts';
import {
  BASELINE_MAX_BYTES,
  BASELINE_PATH,
  ROW_GROUP,
  buildBaseline,
  fitBaseline,
  hasQueueAncestor,
  parseArgs,
  parseRows,
  parseStatPpid,
  serializeBaseline,
  shouldWriteBaseline,
  validateBaseline,
  type GroupRun,
  type Machine,
  type ProcReader,
} from './bench.ts';

const N = 5;

const MACHINE: Machine = {
  cpuModel: 'Test CPU',
  vcpus: 16,
  totalMemGB: 31.3,
  gitSha: 'b3a9922abcde',
  gitDirty: false,
  node: 'v26.14.0',
  vitest: '5.1.2',
  playwright: '1.65.2',
  browsers: { chromium: '159.0.8154.6 (r1255)' },
  startedAt: '2026-12-09T06:00:00.000Z',
  mode: 'queued, nice 10',
};

const RUNS: GroupRun[] = [
  {
    id: 'vitest',
    command: 'node node_modules/vitest/vitest.mjs bench --run --project node*',
    exitCode: 0,
    durationS: 240,
    loadavg: { start: [12.5, 14, 15], end: [13, 14, 15] },
    calibrationMs: 25,
  },
  {
    id: 'playwright',
    command: 'node node_modules/@playwright/test/cli.js test --project=perf-chromium --workers=1',
    exitCode: 0,
    durationS: 600,
    loadavg: { start: [13, 14, 15], end: [14, 14, 15] },
    calibrationMs: 26,
  },
];

function row(id: RowId, metric = 'm', samples = [1, 2, 3, 4, 5, 6, 7]): BenchRow {
  return rowFrom(summarize(samples, 3, { start: 12, end: 13, cpus: 16 }), {
    id,
    metric,
    name: `${id} ${metric}`,
    unit: 'ms',
    target: '<= 4 ms p95',
    pass: true,
    labels: [],
    source: ROW_GROUP[id],
  });
}

describe('fixture generators at N = 5', () => {
  it('[Q1] strokes: seeded, decodable v1 records with stable ids', () => {
    const data = generateStrokeData(N);
    expect(data).toHaveLength(N);
    expect(generateStrokeData(N)).toEqual(data);
    expect(generateStrokeData(N, BENCH_SEED + 1)).not.toEqual(data);
    const page = generateStrokePage(N);
    expect(page.map((s) => s.id)).toEqual(['s0', 's1', 's2', 's3', 's4']);
    for (const [i, s] of page.entries()) {
      const decoded = decodeStroke(s.bytes);
      if (!decoded.ok) throw new Error(`stroke ${s.id} does not decode: ${decoded.reason}`);
      expect(decoded.stroke.tool).toBe(s.tool);
      expect(decoded.stroke.samples.x.length).toBe(data[i]?.samples.x.length);
    }
  });

  it('[Q1] notebook: pages of their own seeds', () => {
    const nb = generateNotebook(N, N);
    expect(nb.pages).toHaveLength(N);
    expect(nb.pages.every((p) => p.strokes.length === N)).toBe(true);
    expect(nb.pages[0]?.strokes[0]?.bytes).not.toEqual(nb.pages[1]?.strokes[0]?.bytes);
    expect(generateNotebook(N, N)).toEqual(nb);
  });

  it('[Q1] search corpus: pages, text and keystroke prefixes', () => {
    const corpus = generateSearchCorpus(N);
    expect(corpus.pageCount).toBe(N);
    expect(corpus.notebooks.flatMap((nb) => nb.pages)).toHaveLength(N);
    expect(corpus.chars).toBeGreaterThan(0);
    expect(corpus.keystrokes.length).toBeGreaterThan(30);
    expect(corpus.keystrokes[0]?.length).toBe(1);
    expect(generateSearchCorpus(N)).toEqual(corpus);
  });

  it('[Q1] synthetic PDF: a valid, deterministic N-page file', async () => {
    const bytes = await generateSyntheticPdf(N);
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(N);
    expect(await generateSyntheticPdf(N)).toEqual(bytes);
  });
});

describe('row helpers', () => {
  it('[Q1] measure keeps at least 3 warm-ups and 7 samples; percentiles are nearest-rank', () => {
    let calls = 0;
    const m = measure(() => calls++, { warmups: 1, n: 2 });
    expect(m.warmups).toBe(3);
    expect(m.n).toBe(7);
    expect(calls).toBe(10);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5)).toBe(6);
  });
});

describe('bench-baseline.json', () => {
  const allRows = ROW_IDS.map((id) => row(id));

  it('[Q1] a full run validates, with ratios, groups and a seed', () => {
    const baseline = buildBaseline(MACHINE, RUNS, allRows);
    expect(validateBaseline(baseline, serializeBaseline(baseline))).toEqual([]);
    expect(baseline.seed).toBe('0x5101');
    const move = baseline.groups[0]?.rows.find((r) => r.id === 'P-MOVE');
    expect(move?.ratio).toBe(0.16); // p50 4 ms / calibration 25 ms
    expect(baseline.groups[1]?.rows.map((r) => r.id)).toEqual([
      'P-WET',
      'P-PAN',
      'P-OPEN',
      'P-COLD',
      'P-MEM',
      'P-HWR',
    ]);
  });

  it('[Q1] an id no bench recorded gets a not-measured row; schema errors are named', () => {
    const baseline = buildBaseline(
      MACHINE,
      RUNS,
      allRows.filter((r) => r.id !== 'P-HWR'),
    );
    const hwr = baseline.groups.flatMap((g) => g.rows).find((r) => r.id === 'P-HWR');
    expect(hwr?.status).toBe('not measured');
    expect(validateBaseline(baseline)).toEqual([]);

    const broken = JSON.parse(serializeBaseline(baseline)) as {
      groups: { rows: Record<string, unknown>[] }[];
    };
    const first = broken.groups[0]?.rows[0];
    if (first) {
      first.n = 3;
      first.labels = ['dev'];
    }
    broken.groups[1]?.rows.splice(0, broken.groups[1].rows.length);
    const problems = validateBaseline(broken);
    expect(problems.some((p) => p.includes('n < 7'))).toBe(true);
    expect(problems.some((p) => p.includes('a dev number in a queued baseline'))).toBe(true);
    expect(problems).toContain('no row for P-WET');
  });

  it('[Q1] stays under 32 KB, dropping extras and then names if it must', () => {
    const many = Array.from({ length: 120 }, (_, i) => ({
      ...row(ROW_IDS[i % ROW_IDS.length] ?? 'P-MOVE', `metric-${String(i)}`),
      extra: { note: 'x'.repeat(200) },
    }));
    const { baseline, text } = fitBaseline(buildBaseline(MACHINE, RUNS, many));
    expect(Buffer.byteLength(text)).toBeLessThan(BASELINE_MAX_BYTES);
    expect(baseline.compacted).toContain('extra');
    expect(validateBaseline(baseline, text)).toEqual([]);
  });

  it('[Q1] reads the rows the benches appended, skipping bad lines', () => {
    const text = `${JSON.stringify(row('P-PAN'))}\nnot json\n{"id":"P-NOPE"}\n\n`;
    const { rows, bad } = parseRows(text);
    expect(rows.map((r) => r.id)).toEqual(['P-PAN']);
    expect(bad).toBe(2);
  });

  it.skipIf(!fs.existsSync(BASELINE_PATH))('[Q1] the committed baseline validates', () => {
    const text = fs.readFileSync(BASELINE_PATH, 'utf8');
    expect(validateBaseline(JSON.parse(text), text)).toEqual([]);
  });
});

describe('queued runs', () => {
  const table: Record<number, [string, string]> = {
    900: ['900 (node) S 800 1 1', 'node scripts/bench.ts'],
    800: ['800 (npm run bench) S 700 1 1', 'npm run bench'],
    700: ['700 (bash) S 600 1 1', 'bash -c timeout 1800 npm run bench'],
    600: ['600 (heavy.sh) S 1 1 1', 'bash /home/kav1nraavii/orca/shared/heavy.sh bash -c ...'],
  };
  const proc: ProcReader = {
    stat: (pid) => table[pid]?.[0] ?? null,
    cmdline: (pid) => table[pid]?.[1] ?? null,
  };

  it('[Q1] finds heavy.sh among the ancestors, and only there', () => {
    expect(hasQueueAncestor(900, proc)).toBe(true);
    expect(hasQueueAncestor(600, proc)).toBe(false);
    expect(parseStatPpid('42 (a (b) c) S 7 1 1')).toBe(7);
    expect(parseStatPpid('garbage')).toBeNull();
  });

  it('[Q1] only a queued run (or NEN_BENCH_WRITE=1) writes the baseline', () => {
    expect(shouldWriteBaseline({}, true)).toBe(true);
    expect(shouldWriteBaseline({}, false)).toBe(false);
    expect(shouldWriteBaseline({ NEN_BENCH_WRITE: '1' }, false)).toBe(true);
    expect(shouldWriteBaseline({ NEN_BENCH_WRITE: '0' }, true)).toBe(false);
    expect(parseArgs(['--webkit'])).toEqual({ webkit: true });
    expect(() => parseArgs(['--fast'])).toThrow(/Unknown argument/);
  });
});

describe('zero-cost diagnostics while the HUD is hidden', () => {
  it('[INK-9] disabled recorders read no clock, request no frame and keep the same snapshot', () => {
    let clockReads = 0;
    let frames = 0;
    const diagnostics = createDiagnostics({
      now: () => {
        clockReads++;
        return 0;
      },
      requestFrame: () => {
        frames++;
        return 1;
      },
      cancelFrame: () => undefined,
      tileBytes: () => 0,
    });
    const pen = {
      pointerType: 'pen',
      pressure: 0.5,
      tiltX: 10,
      tiltY: -5,
      altitude: 1.2,
      azimuth: 0.4,
      twist: 0,
      widthPx: 1,
      heightPx: 1,
    };
    const before = diagnostics.snapshot();
    const reads = clockReads;
    for (let i = 0; i < 10_000; i++) {
      diagnostics.recordMove(1, 2, 2);
      diagnostics.recordWet(0.5);
      diagnostics.recordPen(pen);
    }
    expect(clockReads).toBe(reads);
    expect(frames).toBe(0);
    expect(diagnostics.snapshot()).toBe(before);
    expect(before.moves).toBe(0);
  });
});
