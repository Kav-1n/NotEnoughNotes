/**
 * Dev tool (P1): attributes the library initial JS (and the editor route chunk) to packages and source modules,
 * and optionally diffs against another commit.
 *
 *   node scripts/bundle-report.ts [--out <dir>] [--base <commit>] [--head <commit> | --head-dir <dir>] [--json <file>] [--top <n>]
 *   node scripts/bundle-report.ts --from-json <file> [--top <n>]   (re-render a saved report, no build)
 *
 * Method (verified against Vite 8.4.1 / Rolldown):
 *   1. `vite build` (default mode, the repo's own config) through Vite's JS API into a temp dir, never `dist/`.
 *      The build adds `build.sourcemap: 'hidden'` (no comment appended, so chunk bytes stay equal to CI's up to the
 *      map) and one inline plugin that records the module graph (`getModuleInfo().importedIds`). The repo config is
 *      not edited.
 *   2. The initial-JS set and the editor set come from `check-bundle.ts` (`collectStaticJsFiles`, the manifest
 *      finders), so the totals are the "Initial JS (library entry, gzip)" number of `npm run check:bundle`.
 *   3. Bytes of each (minified) chunk are attributed to source modules by decoding the chunk's source map:
 *      every mapping segment owns the text up to the next segment (so numbers are post-minification).
 *      `src/ui/strings/en.ts` is split further by key namespace.
 *   4. Gzip is not additive. Per-module gzip estimate = gzip(text of the module alone, level 9) scaled so that the
 *      module estimates of a chunk sum to the chunk's real gzip size. For groups, the table also prints
 *      "leave-one-out" gzip (real gzip of the chunk minus real gzip of the chunk with that group's text removed),
 *      the number a deletion would really save.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import {
  collectStaticJsFiles,
  findEditorManifestKey,
  findLibraryManifestKey,
  type ViteManifest,
} from './check-bundle.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

export const EN_CATALOGUE_KEY = 'src/ui/strings/en.ts';
export const UNMAPPED_KEY = '(unmapped: bundler runtime, glue)';

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------------------------------------------

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('bundle-report: unexpected missing value.');
  return value;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface MapSegment {
  /** Absolute index into the generated code (UTF-16 units). */
  readonly start: number;
  /** Index into `sources`, or -1 when the segment has no source. */
  readonly source: number;
}

/** Decodes a v3 `mappings` string into segments with absolute offsets into `code`. */
export function decodeSegments(mappings: string, code: string): MapSegment[] {
  const lineStarts = [0];
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) lineStarts.push(i + 1);
  }
  const segments: MapSegment[] = [];
  let source = 0;
  let line = 0;
  let genCol = 0;
  let pos = 0;
  const fields: number[] = [];
  const flush = (): void => {
    if (fields.length === 0) return;
    genCol += fields[0] ?? 0;
    const lineStart = lineStarts[line];
    if (lineStart !== undefined) {
      if (fields.length >= 4) {
        source += fields[1] ?? 0;
        segments.push({ start: lineStart + genCol, source });
      } else {
        segments.push({ start: lineStart + genCol, source: -1 });
      }
    }
    fields.length = 0;
  };
  let shift = 0;
  let value = 0;
  while (pos < mappings.length) {
    const ch = must(mappings[pos]);
    pos++;
    if (ch === ',' || ch === ';') {
      flush();
      if (ch === ';') {
        line++;
        genCol = 0;
      }
      continue;
    }
    const digit = BASE64.indexOf(ch);
    if (digit < 0) throw new Error(`Invalid VLQ character "${ch}" in source map.`);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
    } else {
      fields.push(value & 1 ? -(value >> 1) : value >> 1);
      value = 0;
      shift = 0;
      // Fields of one segment are pushed one at a time; a segment ends at ',' / ';' / end of string.
    }
  }
  flush();
  return segments;
}

export interface TextPiece {
  readonly owner: number;
  readonly start: number;
  readonly end: number;
}

/** Turns segments into contiguous owned pieces; text before the first segment and sourceless text is owner -1. */
export function piecesFromSegments(
  segments: readonly MapSegment[],
  codeLength: number,
): TextPiece[] {
  const pieces: TextPiece[] = [];
  let cursor = 0;
  let owner = -1;
  const push = (end: number): void => {
    if (end <= cursor) return;
    const last = pieces[pieces.length - 1];
    if (last?.owner === owner && last.end === cursor) {
      pieces[pieces.length - 1] = { owner, start: last.start, end };
    } else {
      pieces.push({ owner, start: cursor, end });
    }
    cursor = end;
  };
  for (const seg of segments) {
    const start = Math.min(Math.max(seg.start, cursor), codeLength);
    push(start);
    owner = seg.source;
  }
  push(codeLength);
  return pieces;
}

/**
 * Splits the rendered text of `en.ts` by key namespace (`library`, `sync`, …). Works on minified or pretty code:
 * a key is a quoted string followed by `:` whose text has the form `ns.rest`. Text before the first key
 * (the `var en = {` prefix) and after the last entry stays with the last/first namespace respectively.
 */
export function splitCatalogueByNamespace(code: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const span of catalogueNamespaceSpans(code)) {
    out.set(span.ns, (out.get(span.ns) ?? '') + code.slice(span.start, span.end));
  }
  return out;
}

export interface NamespaceSpan {
  readonly ns: string;
  readonly start: number;
  readonly end: number;
}

/** Contiguous spans of `code`, each owned by the namespace of the key that starts it (spans cover all of `code`). */
export function catalogueNamespaceSpans(code: string): NamespaceSpan[] {
  const keyRe = /(["'`])([A-Za-z][A-Za-z0-9]*)\.[A-Za-z0-9_.-]*\1\s*:/g;
  const hits: { index: number; ns: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = keyRe.exec(code)) !== null) {
    hits.push({ index: m.index, ns: must(m[2]) });
  }
  if (hits.length === 0) return [{ ns: '(no keys)', start: 0, end: code.length }];
  return hits.map((hit, i) => ({
    ns: hit.ns,
    start: i === 0 ? 0 : hit.index,
    end: hits[i + 1]?.index ?? code.length,
  }));
}

/** Maps spans over a concatenation of `pieces` (in order) back to ranges of the original code. */
export function spansToRanges(
  pieces: readonly { start: number; end: number }[],
  span: { start: number; end: number },
): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  let offset = 0;
  for (const p of pieces) {
    const len = p.end - p.start;
    const lo = Math.max(span.start, offset);
    const hi = Math.min(span.end, offset + len);
    if (hi > lo) ranges.push({ start: p.start + (lo - offset), end: p.start + (hi - offset) });
    offset += len;
  }
  return ranges;
}

/** Scales `values` so they sum to `total` (all zero stays zero). */
export function scaleToTotal(values: readonly number[], total: number): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum <= 0) return values.map(() => 0);
  return values.map((v) => (v * total) / sum);
}

/** `node_modules/<pkg>/…` (also `@scope/pkg`, pnpm layouts) → package name, else null. */
export function packageOf(moduleKey: string): string | null {
  const idx = moduleKey.lastIndexOf('node_modules/');
  if (idx < 0) return null;
  const rest = moduleKey.slice(idx + 'node_modules/'.length).split('/');
  const first = rest[0];
  if (!first) return null;
  if (first.startsWith('@') && rest[1]) return `${first}/${rest[1]}`;
  return first;
}

/** Icon name of a Lucide module key (`…/icons/eraser.mjs` or `.js` → `eraser`). */
export function lucideIconName(moduleKey: string): string {
  return path.basename(moduleKey).replace(/\.m?js$/, '');
}

/** `lucide-react` icon modules live under `…/dist/esm/icons/<name>.mjs`. */
export function isLucideIcon(moduleKey: string): boolean {
  return packageOf(moduleKey) === 'lucide-react' && /\/icons\/[^/]+\.m?js$/.test(moduleKey);
}

/** Source area of a module key relative to the repo root (`src/…`), or null for non-source modules. */
export function areaOf(moduleKey: string): string | null {
  if (!moduleKey.startsWith('src/')) return null;
  if (moduleKey === EN_CATALOGUE_KEY) return 'src/ui/strings/en.ts';
  if (moduleKey.startsWith('src/ui/icons/')) return 'src/ui/icons';
  const parts = moduleKey.split('/');
  // src/<a>/<b>/<file…> → src/<a>/<b>; src/<a>/<file> and src/<file> → src/<a> / src
  if (parts.length >= 4) return parts.slice(0, 3).join('/');
  if (parts.length === 3) return parts.slice(0, 2).join('/');
  return 'src';
}

/** Normalises an absolute module id / map source to a key relative to `root`. */
export function moduleKeyOf(absOrRel: string, root: string): string {
  const clean = absOrRel.split('?')[0] ?? absOrRel;
  const normalised = clean.replaceAll('\\', '/');
  const nm = normalised.lastIndexOf('/node_modules/');
  if (nm >= 0) return normalised.slice(nm + 1);
  const rootNorm = root.replaceAll('\\', '/').replace(/\/$/, '');
  if (normalised.startsWith(`${rootNorm}/`)) return normalised.slice(rootNorm.length + 1);
  const virtual = /(virtual:[^/]+|\0[^/]+)/.exec(normalised);
  if (virtual) return must(virtual[1]);
  return normalised.replace(/^(\.\.\/)+/, '');
}

export interface GroupRow {
  readonly name: string;
  /** Optional LOO lookup id when it differs from `area:<name>`. */
  readonly id?: string;
  /** Number of catalogue keys (namespace rows only). */
  readonly keys?: number;
  readonly raw: number;
  readonly gz: number;
  readonly modules: number;
}

export function groupRows<T extends { raw: number; gz: number }>(
  items: readonly T[],
  keyOf: (item: T) => string | null,
): GroupRow[] {
  const map = new Map<string, { raw: number; gz: number; modules: number }>();
  for (const item of items) {
    const key = keyOf(item);
    if (key === null) continue;
    const row = map.get(key) ?? { raw: 0, gz: 0, modules: 0 };
    row.raw += item.raw;
    row.gz += item.gz;
    row.modules += 1;
    map.set(key, row);
  }
  return [...map.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.gz - a.gz || a.name.localeCompare(b.name));
}

export interface DeltaRow {
  readonly name: string;
  readonly baseGz: number;
  readonly headGz: number;
  readonly deltaGz: number;
  readonly deltaRaw: number;
}

/** Per-name delta between two measurements (both maps name → {raw, gz}); zero deltas are dropped. */
export function deltaRows(
  base: ReadonlyMap<string, { raw: number; gz: number }>,
  head: ReadonlyMap<string, { raw: number; gz: number }>,
  minAbsGz = 0,
): DeltaRow[] {
  const rows: DeltaRow[] = [];
  for (const name of new Set([...base.keys(), ...head.keys()])) {
    const b = base.get(name) ?? { raw: 0, gz: 0 };
    const h = head.get(name) ?? { raw: 0, gz: 0 };
    const deltaGz = h.gz - b.gz;
    const deltaRaw = h.raw - b.raw;
    if (deltaRaw === 0 && Math.abs(deltaGz) <= minAbsGz) continue;
    if (Math.abs(deltaGz) < minAbsGz) continue;
    rows.push({ name, baseGz: b.gz, headGz: h.gz, deltaGz, deltaRaw });
  }
  return rows.sort(
    (a, b) => Math.abs(b.deltaGz) - Math.abs(a.deltaGz) || a.name.localeCompare(b.name),
  );
}

/** Shortest static import chain from any of `roots` to `target` (inclusive), or null. */
export function shortestChain(
  edges: ReadonlyMap<string, readonly string[]>,
  roots: readonly string[],
  target: string,
): string[] | null {
  const prev = new Map<string, string | null>();
  const queue: string[] = [];
  for (const r of roots) {
    if (!prev.has(r)) {
      prev.set(r, null);
      queue.push(r);
    }
  }
  for (const cur of queue) {
    if (cur === target) {
      const chain: string[] = [];
      let node: string | null | undefined = cur;
      while (node !== null && node !== undefined) {
        chain.unshift(node);
        node = prev.get(node);
      }
      return chain;
    }
    for (const next of edges.get(cur) ?? []) {
      if (!prev.has(next)) {
        prev.set(next, cur);
        queue.push(next);
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Measurement
// ---------------------------------------------------------------------------------------------------------------

export type Scope = 'initial' | 'editor' | 'other';

export interface ModuleStat {
  readonly key: string;
  readonly scope: Scope;
  readonly chunk: string;
  readonly raw: number;
  readonly gz: number;
}

export interface ChunkStat {
  readonly file: string;
  readonly scope: Scope;
  readonly raw: number;
  readonly gz: number;
}

export interface NamespaceStat {
  readonly ns: string;
  readonly raw: number;
  readonly gz: number;
  readonly keys: number;
}

export interface Measurement {
  readonly label: string;
  readonly root: string;
  readonly chunks: ChunkStat[];
  readonly modules: ModuleStat[];
  readonly namespaces: NamespaceStat[];
  /** Group name → real leave-one-out gzip bytes saved in the initial set, e.g. `pkg:lucide-react`. */
  readonly looGz: Record<string, number>;
  readonly edges: Record<string, string[]>;
  readonly roots: string[];
  readonly initialGz: number;
  readonly editorGz: number | null;
}

function gzipLen(data: string | Buffer): number {
  return zlib.gzipSync(data, { level: 9 }).byteLength;
}

/** Alone-compressed size without the fixed 18-byte gzip header/trailer (used for the per-module estimates). */
function aloneLen(data: string): number {
  return zlib.deflateRawSync(data, { level: 9 }).byteLength;
}

interface UnitText {
  readonly key: string;
  text: string;
}

function chunkUnits(
  code: string,
  map: { sources: string[]; mappings: string },
  mapDir: string,
  root: string,
) {
  const pieces = piecesFromSegments(decodeSegments(map.mappings, code), code.length);
  const keys = map.sources.map((s) => moduleKeyOf(path.resolve(mapDir, s), root));
  const byKey = new Map<string, UnitText>();
  const owned: { key: string; start: number; end: number }[] = [];
  for (const p of pieces) {
    const key = p.owner < 0 ? UNMAPPED_KEY : (keys[p.owner] ?? UNMAPPED_KEY);
    let unit = byKey.get(key);
    if (!unit) {
      unit = { key, text: '' };
      byKey.set(key, unit);
    }
    unit.text += code.slice(p.start, p.end);
    owned.push({ key, start: p.start, end: p.end });
  }
  return { units: byKey, owned };
}

function withoutRanges(code: string, ranges: readonly { start: number; end: number }[]): string {
  let out = '';
  let cursor = 0;
  for (const r of ranges) {
    out += code.slice(cursor, r.start);
    cursor = r.end;
  }
  return out + code.slice(cursor);
}

export function groupNamesOfKey(key: string): string[] {
  const names: string[] = [];
  const pkg = packageOf(key);
  if (pkg !== null) names.push(`pkg:${pkg}`);
  const area = areaOf(key);
  if (area !== null) names.push(`area:${area}`);
  return names;
}

async function buildTree(root: string, outDir: string, label: string): Promise<Measurement> {
  const { build } = await import('vite');
  const edges: Record<string, string[]> = {};
  const graphPlugin = {
    name: 'nen:bundle-report-graph',
    generateBundle(this: {
      getModuleIds(): IterableIterator<string>;
      getModuleInfo(id: string): { importedIds: readonly string[] } | null;
    }) {
      for (const id of this.getModuleIds()) {
        const info = this.getModuleInfo(id);
        if (!info) continue;
        edges[moduleKeyOf(id, root)] = info.importedIds.map((i) => moduleKeyOf(i, root));
      }
    },
  };
  fs.rmSync(outDir, { recursive: true, force: true });
  await build({
    root,
    configFile: path.join(root, 'vite.config.ts'),
    logLevel: 'error',
    build: { outDir, emptyOutDir: true, sourcemap: 'hidden', reportCompressedSize: false },
    plugins: [graphPlugin],
  });

  const manifest = JSON.parse(
    fs.readFileSync(path.join(outDir, '.vite', 'manifest.json'), 'utf-8'),
  ) as ViteManifest;
  const initialFiles = collectStaticJsFiles(manifest, 'index.html');
  const libraryKey = findLibraryManifestKey(manifest);
  if (libraryKey !== null) {
    for (const f of collectStaticJsFiles(manifest, libraryKey)) initialFiles.add(f);
  }
  const editorKey = findEditorManifestKey(manifest);
  const editorFiles = new Set<string>();
  if (editorKey !== null) {
    for (const f of collectStaticJsFiles(manifest, editorKey)) {
      if (!initialFiles.has(f)) editorFiles.add(f);
    }
  }

  const chunks: ChunkStat[] = [];
  const modules: ModuleStat[] = [];
  const nsStats = new Map<string, { raw: number; gz: number; keys: number }>();
  const looGz: Record<string, number> = {};
  let initialGz = 0;
  let editorGz: number | null = editorKey === null ? null : 0;

  const jsFiles = fs
    .readdirSync(path.join(outDir, 'assets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `assets/${f}`);
  for (const file of jsFiles) {
    const scope: Scope = initialFiles.has(file)
      ? 'initial'
      : editorFiles.has(file)
        ? 'editor'
        : 'other';
    const abs = path.join(outDir, file);
    const code = fs.readFileSync(abs, 'utf-8');
    const chunkGz = gzipLen(code);
    chunks.push({ file, scope, raw: Buffer.byteLength(code), gz: chunkGz });
    if (scope === 'initial') initialGz += chunkGz;
    if (scope === 'editor' && editorGz !== null) editorGz += chunkGz;
    if (scope === 'other') continue;

    const mapPath = `${abs}.map`;
    if (!fs.existsSync(mapPath)) {
      // Some Rolldown helper chunks (e.g. the runtime) have no map: leave
      // their bytes unattributed; the chunk gzip total above still counts.
      continue;
    }
    const map = JSON.parse(fs.readFileSync(mapPath, 'utf-8')) as {
      sources: string[];
      mappings: string;
    };
    const { units, owned } = chunkUnits(code, map, path.dirname(abs), root);
    const keys = [...units.keys()];
    const alone = keys.map((k) => aloneLen(must(units.get(k)).text));
    const est = scaleToTotal(alone, chunkGz);
    keys.forEach((key, i) => {
      const unit = must(units.get(key));
      modules.push({
        key,
        scope,
        chunk: file,
        raw: Buffer.byteLength(unit.text),
        gz: must(est[i]),
      });
    });

    if (scope === 'initial') {
      const enRanges = new Map<string, { start: number; end: number }[]>();
      const enUnit = units.get(EN_CATALOGUE_KEY);
      if (enUnit) {
        const enEst = must(est[keys.indexOf(EN_CATALOGUE_KEY)]);
        const split = splitCatalogueByNamespace(enUnit.text);
        const enPieces = owned.filter((o) => o.key === EN_CATALOGUE_KEY);
        for (const span of catalogueNamespaceSpans(enUnit.text)) {
          const ranges = spansToRanges(enPieces, span);
          const list = enRanges.get(span.ns) ?? [];
          list.push(...ranges);
          enRanges.set(span.ns, list);
        }
        const nsKeys = [...split.keys()];
        const nsAlone = nsKeys.map((k) => aloneLen(must(split.get(k))));
        const nsEst = scaleToTotal(nsAlone, enEst);
        nsKeys.forEach((ns, i) => {
          const text = must(split.get(ns));
          const cur = nsStats.get(ns) ?? { raw: 0, gz: 0, keys: 0 };
          cur.raw += Buffer.byteLength(text);
          cur.gz += must(nsEst[i]);
          cur.keys += (
            text.match(/["'`][A-Za-z][A-Za-z0-9]*\.[A-Za-z0-9_.-]*["'`]\s*:/g) ?? []
          ).length;
          nsStats.set(ns, cur);
        });
      }
      // Leave-one-out gzip per group: real gzip of the chunk minus gzip of the chunk without the group's text.
      const rangesByGroup = new Map<string, { start: number; end: number }[]>();
      for (const o of owned) {
        for (const g of [...groupNamesOfKey(o.key), `mod:${o.key}`]) {
          const list = rangesByGroup.get(g) ?? [];
          list.push({ start: o.start, end: o.end });
          rangesByGroup.set(g, list);
        }
      }
      for (const [ns, ranges] of enRanges) rangesByGroup.set(`ns:${ns}`, ranges);
      for (const [g, ranges] of rangesByGroup) {
        const rawLen = ranges.reduce((a, r) => a + (r.end - r.start), 0);
        if (rawLen < 512) continue;
        const rest = gzipLen(withoutRanges(code, ranges));
        looGz[g] = (looGz[g] ?? 0) + (chunkGz - rest);
      }
    }
  }

  const roots = [moduleKeyOf(path.join(root, 'index.html'), root)];
  if (libraryKey !== null) roots.push(libraryKey.replace(/^(?=app\/)/, 'src/'));
  return {
    label,
    root,
    chunks,
    modules,
    namespaces: [...nsStats.entries()]
      .map(([ns, v]) => ({ ns, ...v }))
      .sort((a, b) => b.gz - a.gz || a.ns.localeCompare(b.ns)),
    looGz,
    edges,
    roots,
    initialGz,
    editorGz,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------------------------------------------

const kb = (bytes: number): string => (bytes / 1024).toFixed(1);
const kbSigned = (bytes: number): string => `${bytes >= 0 ? '+' : ''}${(bytes / 1024).toFixed(2)}`;

function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const fmt = (r: readonly string[]): string =>
    r.map((c, i) => (i === 0 ? c.padEnd(widths[i] ?? 0) : c.padStart(widths[i] ?? 0))).join(' | ');
  return [fmt(headers), widths.map((w) => '-'.repeat(w)).join('-+-'), ...rows.map(fmt)].join('\n');
}

export interface ReportInput {
  readonly head: Measurement;
  readonly base: Measurement | null;
  readonly top: number;
}

/** Sums entries with the same key (e.g. the unmapped glue of several chunks). */
export function mergeModules(mods: readonly ModuleStat[]): ModuleStat[] {
  const map = new Map<string, ModuleStat>();
  for (const m of mods) {
    const cur = map.get(m.key);
    map.set(
      m.key,
      cur
        ? { ...cur, raw: cur.raw + m.raw, gz: cur.gz + m.gz, chunk: `${cur.chunk}+${m.chunk}` }
        : m,
    );
  }
  return [...map.values()];
}

function initialModules(m: Measurement): ModuleStat[] {
  return mergeModules(m.modules.filter((x) => x.scope === 'initial'));
}

function mapOf(items: readonly { name: string; raw: number; gz: number }[]) {
  return new Map(items.map((i) => [i.name, { raw: i.raw, gz: i.gz }] as const));
}

function areaRowsOf(m: Measurement): GroupRow[] {
  const mods = initialModules(m).filter((x) => x.key !== EN_CATALOGUE_KEY);
  const rows = groupRows(mods, (x) => areaOf(x.key) ?? (packageOf(x.key) === null ? x.key : null));
  const enRows: GroupRow[] = m.namespaces.map((n) => ({
    name: `${EN_CATALOGUE_KEY} :: ${n.ns}.*`,
    keys: n.keys,
    id: `ns:${n.ns}`,
    raw: n.raw,
    gz: n.gz,
    modules: 0,
  }));
  return [...rows, ...enRows].sort((a, b) => b.gz - a.gz);
}

function packageRowsOf(m: Measurement): GroupRow[] {
  return groupRows(initialModules(m), (x) => packageOf(x.key));
}

function lucideCount(m: Measurement, scope: Scope): number {
  return m.modules.filter((x) => x.scope === scope && isLucideIcon(x.key)).length;
}

export function renderReport({ head, base, top }: ReportInput): string {
  const out: string[] = [];
  const initChunks = head.chunks.filter((c) => c.scope === 'initial');
  out.push(`## ${head.label}`);
  out.push(
    table(
      ['Initial JS chunk', 'raw KB', 'gzip KB'],
      [
        ...initChunks.map((c) => [c.file, kb(c.raw), kb(c.gz)]),
        [
          'TOTAL (matches check:bundle)',
          kb(initChunks.reduce((a, c) => a + c.raw, 0)),
          kb(head.initialGz),
        ],
      ],
    ),
  );
  const editorChunks = head.chunks.filter((c) => c.scope === 'editor');
  out.push(
    `\nEditor route chunk(s) not in the initial set: ${
      editorChunks.map((c) => `${c.file} (${kb(c.gz)} KB gz)`).join(', ') || 'none'
    }; total ${head.editorGz === null ? 'n/a' : `${kb(head.editorGz)} KB gz`} (budget 250 KB)`,
  );
  out.push(
    `Lucide icon modules in initial set: ${String(lucideCount(head, 'initial'))}; in editor chunk: ${String(lucideCount(head, 'editor'))}`,
  );

  const loo = (name: string): string => {
    const v = head.looGz[name];
    return v === undefined ? '-' : kb(v);
  };
  out.push(
    '\n### Initial JS by package (est. gzip = alone-gzip scaled to chunk total; LOO = real leave-one-out)',
  );
  out.push(
    table(
      ['package', 'modules', 'raw KB', 'est gz KB', 'LOO gz KB'],
      packageRowsOf(head)
        .slice(0, Math.max(top, 20))
        .map((r) => [
          r.name === 'lucide-react'
            ? `lucide-react (${String(lucideCount(head, 'initial'))} icons)`
            : r.name,
          String(r.modules),
          kb(r.raw),
          kb(r.gz),
          loo(`pkg:${r.name}`),
        ]),
    ),
  );
  out.push('\n### Initial JS by source area (en.ts split by key namespace)');
  out.push(
    table(
      ['area', 'modules', 'raw KB', 'est gz KB', 'LOO gz KB'],
      areaRowsOf(head).map((r) => [
        r.keys === undefined ? r.name : `${r.name} (${String(r.keys)} keys)`,
        String(r.modules),
        kb(r.raw),
        kb(r.gz),
        loo(r.id ?? `area:${r.name}`),
      ]),
    ),
  );
  out.push(`\n### Top ${String(top)} initial-JS modules by est. gzip`);
  out.push(
    table(
      ['module', 'raw KB', 'est gz KB', 'LOO gz KB'],
      [...initialModules(head)]
        .sort((a, b) => b.gz - a.gz)
        .slice(0, top)
        .map((m) => [m.key, kb(m.raw), kb(m.gz), loo(`mod:${m.key}`)]),
    ),
  );
  const editorMods = mergeModules(head.modules.filter((x) => x.scope === 'editor'));
  if (editorMods.length > 0) {
    out.push('\n### Editor chunk by package and source area (est. gzip)');
    out.push(
      table(
        ['group', 'modules', 'raw KB', 'est gz KB'],
        [
          ...groupRows(editorMods, (x) => packageOf(x.key)).map((r) => ['pkg:' + r.name, r]),
          ...groupRows(editorMods, (x) => areaOf(x.key)).map((r) => ['area:' + r.name, r]),
        ]
          .map(([n, r]) => [n as string, r as GroupRow] as const)
          .sort((a, b) => b[1].gz - a[1].gz)
          .slice(0, 20)
          .map(([n, r]) => [n, String(r.modules), kb(r.raw), kb(r.gz)]),
      ),
    );
  }

  if (base) {
    out.push(`\n## Delta vs ${base.label} (initial JS)`);
    out.push(
      `Initial JS gzip: ${kb(base.initialGz)} KB -> ${kb(head.initialGz)} KB (${kbSigned(head.initialGz - base.initialGz)} KB real); ` +
        `editor: ${base.editorGz === null ? 'n/a' : kb(base.editorGz)} -> ${head.editorGz === null ? 'n/a' : kb(head.editorGz)} KB`,
    );
    const pkgDelta = deltaRows(mapOf(packageRowsOf(base)), mapOf(packageRowsOf(head)), 64);
    out.push('\n### Delta by package (est gz)');
    out.push(
      table(
        ['package', 'base KB', 'head KB', 'delta KB'],
        pkgDelta.map((r) => [r.name, kb(r.baseGz), kb(r.headGz), kbSigned(r.deltaGz)]),
      ),
    );
    const areaDelta = deltaRows(mapOf(areaRowsOf(base)), mapOf(areaRowsOf(head)), 64);
    out.push('\n### Delta by source area (est gz)');
    out.push(
      table(
        ['area', 'base KB', 'head KB', 'delta KB'],
        areaDelta.map((r) => [r.name, kb(r.baseGz), kb(r.headGz), kbSigned(r.deltaGz)]),
      ),
    );
    const modDelta = deltaRows(
      mapOf(initialModules(base).map((m) => ({ name: m.key, raw: m.raw, gz: m.gz }))),
      mapOf(initialModules(head).map((m) => ({ name: m.key, raw: m.raw, gz: m.gz }))),
      48,
    ).slice(0, top);
    const edges = new Map(Object.entries(head.edges));
    out.push(
      `\n### Delta by module (top ${String(top)}, |est gz| >= 48 B) with the static import chain in head`,
    );
    out.push(
      table(
        ['module', 'base KB', 'head KB', 'delta KB', 'chain'],
        modDelta.map((r) => {
          const chain = shortestChain(edges, head.roots, r.name);
          const shown = chain
            ? chain
                .slice(0, -1)
                .filter((n) => packageOf(n) === null || n === chain[chain.length - 2])
                .map((n) => n.replace(/^src\//, ''))
                .join(' > ')
            : r.headGz === 0
              ? '(removed)'
              : '(no static ESM path: commonjs require or chunk placement)';
          return [r.name, kb(r.baseGz), kb(r.headGz), kbSigned(r.deltaGz), shown];
        }),
      ),
    );
    const lucide = (m: Measurement): Set<string> =>
      new Set(
        initialModules(m)
          .filter((x) => isLucideIcon(x.key))
          .map((x) => lucideIconName(x.key)),
      );
    const baseIcons = lucide(base);
    const headIcons = lucide(head);
    const added = [...headIcons].filter((i) => !baseIcons.has(i));
    const removed = [...baseIcons].filter((i) => !headIcons.has(i));
    out.push(
      `\nLucide icons in initial set: ${String(baseIcons.size)} -> ${String(headIcons.size)}; added: ${added.join(', ') || 'none'}; removed: ${removed.join(', ') || 'none'}`,
    );
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------------------

export interface CliArgs {
  readonly out: string | null;
  readonly base: string | null;
  readonly head: string | null;
  readonly headDir: string | null;
  readonly json: string | null;
  readonly fromJson: string | null;
  readonly top: number;
}

export function parseArgs(argv: readonly string[]): CliArgs {
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = must(argv[i]);
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument "${arg}".`);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`Missing value for ${arg}.`);
    values[arg.slice(2)] = next;
    i++;
  }
  for (const k of Object.keys(values)) {
    if (!['out', 'base', 'head', 'head-dir', 'json', 'from-json', 'top'].includes(k))
      throw new Error(`Unknown option --${k}.`);
  }
  const top = values.top === undefined ? 30 : Number(values.top);
  if (!Number.isInteger(top) || top < 1) throw new Error('--top must be a positive integer.');
  return {
    out: values.out ?? null,
    base: values.base ?? null,
    head: values.head ?? null,
    headDir: values['head-dir'] ?? null,
    json: values.json ?? null,
    fromJson: values['from-json'] ?? null,
    top,
  };
}

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf-8' }).trim();
}

function extractCommit(commit: string, dest: string): void {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const tar = execFileSync('git', ['archive', commit], { cwd: REPO_ROOT, maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-C', dest], { input: tar });
  // node_modules: symlink to this worktree's (package.json and the lockfile must match; checked below).
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(dest, 'node_modules'), 'dir');
  for (const f of ['package.json', 'package-lock.json']) {
    const a = fs.readFileSync(path.join(dest, f));
    const b = fs.readFileSync(path.join(REPO_ROOT, f));
    if (!a.equals(b)) {
      process.stderr.write(
        `warning: ${f} of ${commit} differs from the worktree's; node_modules may not match that commit.\n`,
      );
    }
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.fromJson !== null) {
    // Re-render a report saved with `--json` (no build).
    const saved = JSON.parse(fs.readFileSync(path.resolve(args.fromJson), 'utf-8')) as {
      head: Measurement;
      base: Measurement | null;
    };
    process.stdout.write(
      `${renderReport({ head: saved.head, base: saved.base, top: args.top })}\n`,
    );
    return;
  }
  const work = args.out
    ? path.resolve(args.out)
    : fs.mkdtempSync(path.join(os.tmpdir(), 'nen-bundle-report-'));
  fs.mkdirSync(work, { recursive: true });
  const cleanup = args.out === null;
  try {
    let headRoot = REPO_ROOT;
    let headLabel = 'working tree';
    if (args.headDir !== null) {
      // Prototype tree prepared by hand (must contain node_modules); built in place into the work dir.
      headRoot = path.resolve(args.headDir);
      headLabel = `dir ${headRoot}`;
    } else if (args.head !== null) {
      headRoot = path.join(work, 'head-src');
      extractCommit(args.head, headRoot);
      headLabel = `${args.head} (${git(['rev-parse', '--short', args.head])})`;
    }
    const head = await buildTree(headRoot, path.join(work, 'head-dist'), headLabel);
    let base: Measurement | null = null;
    if (args.base !== null) {
      const baseRoot = path.join(work, 'base-src');
      extractCommit(args.base, baseRoot);
      base = await buildTree(
        baseRoot,
        path.join(work, 'base-dist'),
        `${args.base} (${git(['rev-parse', '--short', args.base])})`,
      );
    }
    process.stdout.write(`${renderReport({ head, base, top: args.top })}\n`);
    if (args.json !== null) {
      fs.writeFileSync(path.resolve(args.json), JSON.stringify({ head, base }, null, 1));
    }
  } finally {
    if (cleanup) fs.rmSync(work, { recursive: true, force: true });
    else {
      for (const d of ['head-src', 'base-src'])
        fs.rmSync(path.join(work, d), { recursive: true, force: true });
    }
  }
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main().catch((err: unknown) => {
    process.stderr.write(
      `bundle-report FAILED: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
    );
    process.exit(1);
  });
}
