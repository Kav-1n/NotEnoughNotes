/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * P-SRCH (Q1 §4): the Library query per keystroke over 10,000 generated pages (`generate10000PageSearchCorpus`, seed
 * 0x5101), on the same `createSearchCore` the search worker runs. Every keystroke of the corpus's query list is one
 * sample (every prefix of 30 words, then 10 two-word queries typed key by key); the target is a p95 of at most 150 ms.
 * B10's `src/features/search/core.bench.ts` (its own corpus) runs unchanged beside it. Run alone:
 *
 *   npx vitest bench --run src/test/bench/search.bench.ts --project "node*"
 */
import { describe, expect, test } from 'vitest';
// eslint-disable-next-line nen/import-boundaries -- a Q1 Vitest benchmark (`vitest bench` only), never shipped
import { createSearchCore, type SearchCore } from '@/features/search/core';
import { generate10000PageSearchCorpus, type BenchSearchCorpus } from './fixtures';
import { load1, recordRow, round, summarize, vcpus } from './rows';

const BENCH_TIMEOUT_MS = 600_000;
const QUERY_P95_TARGET_MS = 150;
/** Untimed passes over the first keystrokes before the timed pass (the JIT and the core's caches warm up). */
const WARMUP_PASSES = 3;
const WARMUP_KEYSTROKES = 20;

function build(c: BenchSearchCorpus): SearchCore {
  const core = createSearchCore();
  for (const nb of c.notebooks) {
    core.setNotebook(nb.id, {
      title: nb.title,
      tags: nb.tags,
      trashed: false,
      pages: nb.pages.map((p) => p.pageId),
    });
    core.replacePages(nb.id, nb.pages);
  }
  return core;
}

describe('P-SRCH: 10,000-page query per keystroke', () => {
  test(
    'createSearchCore query per keystroke',
    () => {
      const start = load1();
      const c = generate10000PageSearchCorpus();
      const t0 = performance.now();
      const core = build(c);
      const buildMs = performance.now() - t0;

      const warm = c.keystrokes.slice(0, WARMUP_KEYSTROKES);
      for (let pass = 0; pass < WARMUP_PASSES; pass++) {
        for (const q of warm) core.query(q);
      }
      const samples: number[] = [];
      /** Samples whose last term has one character (they match the most pages; B10 note follow-up 14). */
      const oneChar: number[] = [];
      const twoPlus: number[] = [];
      let hits = 0;
      for (const q of c.keystrokes) {
        const t = performance.now();
        const result = core.query(q);
        const ms = performance.now() - t;
        samples.push(ms);
        ((q.split(' ').pop() ?? '').length <= 1 ? oneChar : twoPlus).push(ms);
        hits += result.hits.length;
      }
      const load = { start, end: load1(), cpus: vcpus() };
      const m = summarize(samples, WARMUP_PASSES, load);
      const one = summarize(oneChar, WARMUP_PASSES, load);
      const two = summarize(twoPlus, WARMUP_PASSES, load);
      expect(hits).toBeGreaterThan(0);
      recordRow({
        id: 'P-SRCH',
        metric: 'query-10k',
        name: `Library query per keystroke, ${c.pageCount.toLocaleString('en-US')} pages (createSearchCore, node)`,
        unit: 'ms',
        p50: round(m.p50),
        p95: round(m.p95),
        max: round(m.max),
        n: m.n,
        warmups: m.warmups,
        target: `<= ${String(QUERY_P95_TARGET_MS)} ms p95`,
        pass: m.p95 <= QUERY_P95_TARGET_MS,
        labels: [],
        load: m.load,
        status: 'measured',
        reason: `warm-ups are ${String(WARMUP_PASSES)} passes over the first ${String(WARMUP_KEYSTROKES)} keystrokes`,
        source: 'vitest',
        extra: {
          pages: c.pageCount,
          megaChars: Math.round(c.chars / 1e5) / 10,
          buildMs: round(buildMs),
          keystrokes: c.keystrokes.length,
          oneCharN: one.n,
          oneCharP95: round(one.p95),
          twoPlusN: two.n,
          twoPlusP95: round(two.p95),
        },
      });
    },
    BENCH_TIMEOUT_MS,
  );
});
