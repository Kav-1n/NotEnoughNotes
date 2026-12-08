/**
 * Recognised lines in the `derived` store (B10 item 10): `['hwr', pageId, lineHash]` = `HwrLine`, plus one pass
 * marker per notebook, `['hwrNotebook', notebookId, '']` = `{ v: 1, model, modified }` (the notebook's library
 * `modified` map read before the pass that recognised all of its lines). Readers validate the stored shape and treat
 * anything else as absent. `features/search` reads the same lines (its own reader: features never share internals).
 */
import type { Rect } from '@/ink';
import type { LocalStore } from '@/storage';
import { HWR_KIND, HWR_NOTEBOOK_KIND } from './constants';
import type { HwrLine } from './types';

export type { HwrLine };

export interface HwrNotebookMarker {
  readonly v: 1;
  readonly model: string;
  readonly modified: Readonly<Record<string, number>>;
}

type DerivedKey = [string, string, string];

export function hwrKey(pageId: string, hash: string): DerivedKey {
  return [HWR_KIND, pageId, hash];
}

function pageRange(pageId: string): IDBKeyRange {
  return IDBKeyRange.bound([HWR_KIND, pageId, ''], [HWR_KIND, pageId, '\uffff']);
}

/** Every key of a kind: arrays sort after strings, so `[kind, []]` is above every `[kind, string, string]`. */
function kindRange(kind: string): IDBKeyRange {
  return IDBKeyRange.bound([kind], [kind, []]);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseRect(value: unknown): Rect | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (!isFiniteNumber(r.x) || !isFiniteNumber(r.y) || !isFiniteNumber(r.w) || !isFiniteNumber(r.h))
    return null;
  return r.w < 0 || r.h < 0 ? null : { x: r.x, y: r.y, w: r.w, h: r.h };
}

export function parseHwrLine(value: unknown): HwrLine | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (r.v !== 1 || typeof r.model !== 'string' || typeof r.text !== 'string') return null;
  const bounds = parseRect(r.bounds);
  if (bounds === null || !Array.isArray(r.strokeIds)) return null;
  const strokeIds = r.strokeIds as readonly unknown[];
  if (!strokeIds.every((id) => typeof id === 'string')) return null;
  return { v: 1, model: r.model, text: r.text, bounds, strokeIds };
}

export function parseMarker(value: unknown): HwrNotebookMarker | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (r.v !== 1 || typeof r.model !== 'string') return null;
  const modified = r.modified;
  if (typeof modified !== 'object' || modified === null || Array.isArray(modified)) return null;
  const entries = Object.entries(modified as Record<string, unknown>);
  if (!entries.every(([, ms]) => isFiniteNumber(ms))) return null;
  return { v: 1, model: r.model, modified: Object.fromEntries(entries) as Record<string, number> };
}

export function sameModified(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && b[key] === a[key]);
}

/** A page's stored line hashes (valid or not: the stale-line candidates) and its valid lines, in one transaction. */
export async function readPageHwr(
  store: LocalStore,
  pageId: string,
): Promise<{ readonly hashes: string[]; readonly lines: Map<string, HwrLine> }> {
  const range = pageRange(pageId);
  const [keys, values] = await store.tx(['derived'], 'readonly', (t) => {
    const derived = t.objectStore('derived');
    return Promise.all([derived.getAllKeys(range), derived.getAll(range)]);
  });
  const hashes: string[] = [];
  const lines = new Map<string, HwrLine>();
  keys.forEach((key, index) => {
    hashes.push(key[2]);
    const line = parseHwrLine(values[index]);
    if (line !== null) lines.set(key[2], line);
  });
  return { hashes, lines };
}

/** A page's stored lines by line hash (invalid values are left out, so they read as unrecognised). */
export async function readPageLines(
  store: LocalStore,
  pageId: string,
): Promise<Map<string, HwrLine>> {
  return (await readPageHwr(store, pageId)).lines;
}

/**
 * One transaction: writes the line (when given) and deletes the page's `stale` lines, so the stored lines never mix
 * old and new segmentations for longer than one write.
 */
export async function writePageLines(
  store: LocalStore,
  pageId: string,
  write: { readonly hash: string; readonly line: HwrLine } | null,
  stale: readonly string[],
): Promise<void> {
  if (write === null && stale.length === 0) return;
  await store.tx(['derived'], 'readwrite', async (t) => {
    const derived = t.objectStore('derived');
    await Promise.all([
      ...stale.map((hash) => derived.delete(hwrKey(pageId, hash))),
      ...(write === null ? [] : [derived.put(write.line, hwrKey(pageId, write.hash))]),
    ]);
  });
}

export async function readMarker(
  store: LocalStore,
  notebookId: string,
): Promise<HwrNotebookMarker | null> {
  const value = await store.tx(['derived'], 'readonly', (t) =>
    t.objectStore('derived').get([HWR_NOTEBOOK_KIND, notebookId, '']),
  );
  return parseMarker(value);
}

export async function writeMarker(
  store: LocalStore,
  notebookId: string,
  marker: HwrNotebookMarker,
): Promise<void> {
  await store.tx(['derived'], 'readwrite', (t) =>
    t.objectStore('derived').put(marker, [HWR_NOTEBOOK_KIND, notebookId, '']),
  );
}

/** Deletes every recognised line and every pass marker (`remove()`). */
export async function clearHandwriting(store: LocalStore): Promise<void> {
  await store.tx(['derived'], 'readwrite', async (t) => {
    const derived = t.objectStore('derived');
    await Promise.all([
      derived.delete(kindRange(HWR_KIND)),
      derived.delete(kindRange(HWR_NOTEBOOK_KIND)),
    ]);
  });
}
