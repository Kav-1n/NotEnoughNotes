/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * Search index benchmarks (B10, SRCH-1). Not part of `ci`; Q1 runs `createSearchCore` on a real iPad. Run locally:
 *
 *   npx vitest bench --run src/features/search/core.bench.ts --project "node*"
 *
 * The budget is a query p95 of at most 150 ms per keystroke over 10,000 synthetic pages: every prefix of a word, then
 * two-word queries, as the Library field sends them after its debounce. Each case also prints the build (rebuild)
 * time, the serialised record bytes per 1,000 pages and the record load time, and the in-note find per keystroke on
 * one notebook. The corpus is deterministic (a seeded PRNG and a Zipf vocabulary), so runs compare.
 */
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { describe, expect, test } from 'vitest';
import { createSearchCore, type SearchCore } from './core';
import type { PageTextInput } from './types';

const RUN = { time: 500, warmupTime: 100 } as const;
const BENCH_TIMEOUT_MS = 600_000;
const QUERY_P95_BUDGET_MS = 150;
const PAGES_PER_NOTEBOOK = 100;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYLLABLES = [
  'ka',
  'lo',
  'mi',
  'ten',
  'ra',
  'ves',
  'do',
  'pli',
  'sar',
  'nu',
  'qui',
  'bet',
  'gro',
  'fa',
  'hel',
  'jor',
  'wen',
  'zu',
  'cle',
  'ist',
  'or',
  'an',
  'el',
  'tion',
  'ment',
  'ber',
  'stro',
  'ga',
  'phi',
  'ly',
];

/** A vocabulary of `size` distinct word-like strings of 2 to 4 syllables. */
function vocabulary(size: number, random: () => number): string[] {
  const words = new Set<string>();
  while (words.size < size) {
    const n = 2 + Math.floor(random() * 3);
    let word = '';
    for (let i = 0; i < n; i++) word += SYLLABLES[Math.floor(random() * SYLLABLES.length)] ?? '';
    words.add(word);
  }
  return [...words];
}

/** Draws word ranks with a Zipf (s = 1) distribution, the shape of natural-language word frequencies. */
function zipf(size: number, random: () => number): () => number {
  const cumulative: number[] = [];
  let total = 0;
  for (let rank = 1; rank <= size; rank++) {
    total += 1 / rank;
    cumulative.push(total);
  }
  return () => {
    const target = random() * total;
    let lo = 0;
    let hi = cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((cumulative[mid] ?? 0) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
}

interface Corpus {
  readonly words: readonly string[];
  readonly notebooks: readonly {
    readonly id: string;
    readonly title: string;
    readonly tags: readonly string[];
    readonly pages: readonly PageTextInput[];
  }[];
  readonly chars: number;
}

/**
 * `pages` pages in notebooks of 100: every page has about 100 typed words, a third also 60 recognised handwriting
 * words, a tenth also 250 words of PDF text.
 */
function corpus(pages: number): Corpus {
  const random = mulberry32(0x5eed + pages);
  const words = vocabulary(6000, random);
  const rank = zipf(words.length, random);
  const text = (n: number): string => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(words[rank()] ?? '');
    return out.join(' ');
  };
  const notebooks: Corpus['notebooks'][number][] = [];
  let chars = 0;
  for (let nb = 0; nb * PAGES_PER_NOTEBOOK < pages; nb++) {
    const list: PageTextInput[] = [];
    for (let p = 0; p < PAGES_PER_NOTEBOOK && nb * PAGES_PER_NOTEBOOK + p < pages; p++) {
      const page: PageTextInput = {
        pageId: `nb${String(nb)}-p${String(p)}`,
        typed: text(80 + Math.floor(random() * 40)),
        hwr: random() < 1 / 3 ? text(60) : '',
        pdf: random() < 0.1 ? text(250) : '',
      };
      chars += page.typed.length + page.hwr.length + page.pdf.length;
      list.push(page);
    }
    notebooks.push({
      id: `nb${String(nb)}`,
      title: text(2 + Math.floor(random() * 3)),
      tags: random() < 0.5 ? [`#${words[rank()] ?? ''}`] : [],
      pages: list,
    });
  }
  return { words, notebooks, chars };
}

function build(c: Corpus): SearchCore {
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

/** Every prefix of 30 words spread over the frequency ranks, then 10 two-word queries typed key by key. */
function keystrokes(c: Corpus): string[] {
  const random = mulberry32(42);
  const out: string[] = [];
  const pick = (): string => {
    const rank = Math.floor(random() ** 2 * 2000);
    return c.words[rank] ?? 'kalo';
  };
  for (let i = 0; i < 30; i++) {
    const word = pick();
    for (let n = 1; n <= word.length; n++) out.push(word.slice(0, n));
  }
  for (let i = 0; i < 10; i++) {
    const phrase = `${pick()} ${pick()}`;
    for (let n = 1; n <= phrase.length; n++) {
      if (phrase[n - 1] !== ' ') out.push(phrase.slice(0, n));
    }
  }
  return out;
}

function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? NaN;
}

function timed(queries: readonly string[], run: (q: string) => unknown): number[] {
  return timedByQuery(queries, run)
    .map(([, ms]) => ms)
    .sort((a, b) => a - b);
}

function timedByQuery(queries: readonly string[], run: (q: string) => unknown): [string, number][] {
  const times: [string, number][] = [];
  for (const q of queries) {
    const t0 = performance.now();
    run(q);
    times.push([q, performance.now() - t0]);
  }
  return times;
}

/** p95 per length of the last term (1, 2, 3, 4+ characters): short prefixes match the most pages. */
function reportByLength(label: string, times: readonly [string, number][]): void {
  const groups = new Map<string, number[]>();
  for (const [q, ms] of times) {
    const last = q.split(' ').pop() ?? '';
    const key = last.length >= 4 ? '4+' : String(last.length);
    const list = groups.get(key) ?? [];
    list.push(ms);
    groups.set(key, list);
  }
  const parts = ['1', '2', '3', '4+'].map((key) => {
    const list = (groups.get(key) ?? []).sort((a, b) => a - b);
    return `${key}: n=${String(list.length)} p95=${percentile(list, 0.95).toFixed(1)} ms`;
  });
  console.info(`[bench] ${label} by last-term length: ${parts.join(', ')}`);
}

function report(label: string, times: readonly number[]): void {
  console.info(
    `[bench] ${label}: n=${String(times.length)} p50=${percentile(times, 0.5).toFixed(2)} ms ` +
      `p95=${percentile(times, 0.95).toFixed(2)} ms max=${(times[times.length - 1] ?? NaN).toFixed(2)} ms`,
  );
}

/** `NEN_BENCH_PAGES=1000` runs one size (the default runs both). */
const SIZES = (
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.NEN_BENCH_PAGES ?? '1000,10000'
)
  .split(',')
  .map(Number)
  .filter((n) => Number.isInteger(n) && n > 0);

for (const pages of SIZES) {
  describe(`${pages.toLocaleString('en-US')} synthetic pages`, () => {
    test(
      'query and find per keystroke, build, records',
      async ({ bench }) => {
        const c = corpus(pages);
        const t0 = performance.now();
        const core = build(c);
        const buildMs = performance.now() - t0;

        let bytes = 0;
        const records: [string, string][] = [];
        for (const nb of c.notebooks) {
          const json = core.serialize(nb.id) ?? '';
          bytes += json.length;
          records.push([nb.id, json]);
        }
        const t1 = performance.now();
        const loaded = createSearchCore();
        for (const [id, json] of records) loaded.load(id, json);
        const loadMs = performance.now() - t1;
        console.info(
          `[bench] ${pages.toLocaleString('en-US')} pages (${(c.chars / 1e6).toFixed(1)} M chars): ` +
            `build ${buildMs.toFixed(0)} ms, records ${(((bytes / pages) * 1000) / 1e6).toFixed(2)} MB per 1,000 pages ` +
            `(UTF-16 length), load ${loadMs.toFixed(0)} ms`,
        );

        const queries = keystrokes(c);
        // One untimed pass warms the JIT the way the first keystrokes of a session do.
        for (const q of queries) core.query(q);
        const byQuery = timedByQuery(queries, (q) => core.query(q));
        const queryTimes = byQuery.map(([, ms]) => ms).sort((a, b) => a - b);
        report(`query per keystroke over ${pages.toLocaleString('en-US')} pages`, queryTimes);
        reportByLength('query', byQuery);
        const findTimes = timed(queries, (q) => core.find('nb0', q));
        report(`find per keystroke in one ${String(PAGES_PER_NOTEBOOK)}-page notebook`, findTimes);

        let next = 0;
        const result = await bench(
          `query per keystroke (${pages.toLocaleString('en-US')} pages)`,
          () => {
            core.query(queries[next++ % queries.length] ?? '');
          },
        ).run(RUN);
        expect(result.latency.mean).toBeGreaterThan(0);
        expect(percentile(queryTimes, 0.95)).toBeLessThanOrEqual(QUERY_P95_BUDGET_MS);
      },
      BENCH_TIMEOUT_MS,
    );
  });
}
