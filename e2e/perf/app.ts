/**
 * Q1 `@perf` helpers (Q1 spec §1 and §2): run sizes, browser rows with their load cells, seeding real stroke bytes,
 * importing PDF bytes, the service-worker wait and the handwriting-model check.
 *
 * Run sizes: 3 warm-ups and 7 timed runs per row (`MIN_WARMUPS`, `MIN_SAMPLES`), as `scripts/bench.ts` requires of a
 * baseline row. `NEN_PERF_N=<n>` makes a dev run: n timed runs after 1 warm-up, every row labelled `dev` (a queued
 * baseline refuses `dev` rows).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EncodedStroke } from '../../src/test/bench/fixtures.ts';
import {
  formatLoad,
  load1,
  MIN_SAMPLES,
  MIN_WARMUPS,
  recordRow,
  rowFrom,
  summarize,
  vcpus,
  type BenchRow,
  type LoadCell,
  type Measurement,
  type RowId,
  type RowUnit,
} from '../../src/test/bench/rows.ts';
import { waitForAppReady, type Page, type TestInfo } from '../support/test.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const devRuns = Number.parseInt(process.env.NEN_PERF_N ?? '', 10);
/** A dev run (`NEN_PERF_N` set): small N, every row labelled `dev`. */
export const DEV = Number.isFinite(devRuns) && devRuns > 0;
/** Timed runs per row. */
export const RUNS = DEV ? devRuns : MIN_SAMPLES;
/** Untimed runs before them. */
export const WARMUPS = DEV ? 1 : MIN_WARMUPS;

/** Labels for rows that later work moves (the brief's list). */
export const LABEL = {
  d4: 'before D4 (glass chrome)',
  b7f: 'before B7f',
} as const;

/** Starts a load cell now; call the result when the measurement ends. */
export function loadClock(): () => LoadCell {
  const start = load1();
  return () => ({ start, end: load1(), cpus: vcpus() });
}

type Extra = Readonly<Record<string, number | string | boolean | null>>;

export interface BrowserRow {
  readonly id: RowId;
  readonly metric: string;
  readonly name: string;
  readonly unit: RowUnit;
  /** The PRD target in words, or `recorded only`. */
  readonly target: string;
  readonly labels?: readonly string[];
  readonly reason?: string;
  readonly extra?: Extra;
  /** Against the target (`null`: recorded only). */
  readonly pass?: (m: Measurement) => boolean | null;
}

function labels(row: { readonly labels?: readonly string[] }): string[] {
  return [...(row.labels ?? []), ...(DEV ? ['dev'] : [])];
}

/** Records one measured browser row (`src/test/bench/rows.ts`) and adds it to the test's annotations. */
export function record(
  testInfo: TestInfo,
  samples: readonly number[],
  warmups: number,
  load: LoadCell,
  row: BrowserRow,
): BenchRow {
  const m = summarize(samples, warmups, load);
  const out = recordRow(
    rowFrom(m, {
      id: row.id,
      metric: row.metric,
      name: row.name,
      unit: row.unit,
      target: row.target,
      labels: labels(row),
      source: 'playwright',
      project: testInfo.project.name,
      pass: row.pass?.(m) ?? null,
      ...(row.reason === undefined ? {} : { reason: row.reason }),
      ...(row.extra === undefined ? {} : { extra: row.extra }),
    }),
  );
  testInfo.annotations.push({
    type: `${row.id} ${row.metric}`,
    description:
      `p50 ${String(out.p50)} p95 ${String(out.p95)} max ${String(out.max)} ${row.unit}, n ${String(out.n)}, ` +
      `load ${formatLoad(load)}${out.pass === null ? '' : out.pass ? ', pass' : ', FAIL'}`,
  });
  return out;
}

/** Records a row the server does not measure, with the reason. */
export function notMeasured(
  testInfo: TestInfo,
  row: Omit<BrowserRow, 'pass' | 'extra' | 'reason'> & { readonly reason: string },
): BenchRow {
  const out = recordRow({
    id: row.id,
    metric: row.metric,
    name: row.name,
    unit: row.unit,
    p50: null,
    p95: null,
    n: 0,
    warmups: 0,
    target: row.target,
    pass: null,
    labels: labels(row),
    load: null,
    status: 'not measured',
    reason: row.reason,
    source: 'playwright',
    project: testInfo.project.name,
  });
  testInfo.annotations.push({
    type: `${row.id} ${row.metric}`,
    description: `not measured: ${row.reason}`,
  });
  return out;
}

/** Fraction of `values` that satisfy `ok` (1 for an empty list). */
export function share(values: readonly number[], ok: (value: number) => boolean): number {
  return values.length === 0 ? 1 : values.filter(ok).length / values.length;
}

interface SeedHooks {
  readonly services?: {
    seedNotebook(input: {
      title: string;
      pages: number;
      strokesPerPage: number;
    }): Promise<{ readonly notebookId: string; readonly pageIds: readonly string[] }>;
    readonly services: {
      readonly docStore: {
        open(id: string): Promise<{
          getMap(name: string): { set(key: string, value: unknown): void };
          transact(fn: () => void, origin?: unknown): void;
        }>;
        flush(): Promise<void>;
        release(id: string): void;
      };
    };
  };
}

export interface SeededNotebook {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
}

/**
 * Seeds a notebook whose page i holds `pages[i]` (real v1 stroke bytes, ids prefixed per page), through the services
 * hooks, and returns its ids. The bytes cross into the page as one base64 string.
 */
export async function seedStrokes(
  page: Page,
  title: string,
  pages: readonly (readonly EncodedStroke[])[],
): Promise<SeededNotebook> {
  const lengths = pages.map((strokes) => strokes.map((s) => s.bytes.length));
  const ids = pages.map((strokes, p) => strokes.map((s) => `p${String(p)}-${s.id}`));
  const all = Buffer.concat(pages.flatMap((strokes) => strokes.map((s) => s.bytes)));
  return page.evaluate(
    async ({ name, pageIds, pageLengths, b64 }) => {
      const hooks = (globalThis as unknown as { __nen: SeedHooks }).__nen.services;
      if (!hooks) throw new Error('Missing services hooks');
      const seeded = await hooks.seedNotebook({
        title: name,
        pages: pageIds.length,
        strokesPerPage: 0,
      });
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const { docStore } = hooks.services;
      let at = 0;
      for (let p = 0; p < pageIds.length; p++) {
        const pageId = seeded.pageIds[p];
        if (pageId === undefined) throw new Error(`No page ${String(p)}`);
        const docId = `pg:${pageId}`;
        const doc = await docStore.open(docId);
        doc.transact(() => {
          const map = doc.getMap('strokes');
          const strokeIds = pageIds[p] ?? [];
          const sizes = pageLengths[p] ?? [];
          strokeIds.forEach((id, k) => {
            const size = sizes[k] ?? 0;
            map.set(id, bytes.slice(at, at + size));
            at += size;
          });
        }, 'local');
        await docStore.flush();
        docStore.release(docId);
      }
      return { notebookId: seeded.notebookId, pageIds: [...seeded.pageIds] };
    },
    { name: title, pageIds: ids, pageLengths: lengths, b64: all.toString('base64') },
  );
}

/** `./`, the app ready, then the seeded notebook's editor with its first ink tile placed. */
export async function openSeeded(page: Page, notebookId: string): Promise<void> {
  await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await waitForAppReady(page);
  await page.locator('.viewport canvas.tile.ink').first().waitFor({ state: 'visible' });
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
  );
}

/** Library → New → Import PDF with in-memory bytes (the file chooser takes a buffer). */
export async function importPdfBytes(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Import PDF' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
}

/** Waits for the service worker to activate (pwa-shell and b10 do the same). */
export async function waitForSwActive(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const nav = (
      globalThis as unknown as {
        navigator: { serviceWorker: { ready: Promise<{ active: { state: string } | null }> } };
      }
    ).navigator;
    const reg = await nav.serviceWorker.ready;
    const deadline = Date.now() + 30_000;
    while (reg.active?.state !== 'activated' && Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100);
      });
    }
  });
}

interface LockPart {
  readonly name: string;
}

interface LockFile {
  readonly parts: readonly LockPart[];
  readonly bytes: number;
}

interface ModelsLock {
  readonly ort: { readonly version: string; readonly files: readonly LockFile[] };
  readonly model: {
    readonly id: string;
    readonly revision: string;
    readonly files: readonly LockFile[];
  };
}

/** The pinned handwriting model (`scripts/models.lock.json`, B10): its parts and whether `dist-e2e` serves them. */
export function handwritingModel(): {
  readonly id: string;
  readonly revision: string;
  readonly ortVersion: string;
  readonly modelBytes: number;
  readonly ortBytes: number;
  readonly built: boolean;
} {
  const lock = JSON.parse(
    readFileSync(path.join(ROOT, 'scripts', 'models.lock.json'), 'utf8'),
  ) as ModelsLock;
  const parts = [
    ...lock.ort.files.flatMap((f) => f.parts.map((p) => `ort/${lock.ort.version}/${p.name}`)),
    ...lock.model.files.flatMap((f) =>
      f.parts.map((p) => `models/${lock.model.id}/${lock.model.revision}/${p.name}`),
    ),
  ];
  return {
    id: lock.model.id,
    revision: lock.model.revision,
    ortVersion: lock.ort.version,
    modelBytes: lock.model.files.reduce((sum, f) => sum + f.bytes, 0),
    ortBytes: lock.ort.files.reduce((sum, f) => sum + f.bytes, 0),
    built: parts.every((p) => existsSync(path.join(ROOT, 'dist-e2e', p))),
  };
}

/** Levenshtein distance (character error count for the CER). */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min((prev[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost));
    }
    prev = row;
  }
  return prev[b.length] ?? 0;
}
