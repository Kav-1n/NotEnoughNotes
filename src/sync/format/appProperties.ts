import { APP_PROPERTY_MAX_BYTES } from '../config';

/**
 * `appProperties` on every NotEnoughNotes Drive file (ADR-0004 §3): `nen=1`, `k` (kind), plus
 * `dir`, `doc`, `nb`, `dev`, `sha`, `sch` where they apply. Each key + value is at most 124
 * bytes (asserted when building). The parser validates everything it reads.
 */

export const FILE_KINDS = [
  'root',
  'dir',
  'dev',
  'log',
  'snap',
  'blob',
  'export',
  'ver',
  'keys',
] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** `versions` holds the flat kind 3 version manifests (§3, §11; written by B11v). */
export const DIR_NAMES = [
  'sync',
  'v1',
  'devices',
  'log',
  'snap',
  'blobs',
  'exports',
  'versions',
] as const;
export type DirName = (typeof DIR_NAMES)[number];

/** `dir` values this build understands, plus `vN` (N ≥ 1) so newer formats are detectable. */
const DIR_PATTERN = /^(?:sync|devices|log|snap|blobs|exports|versions|v[1-9]\d*)$/;
const SHA_PATTERN = /^[0-9a-f]{64}$/;
const SCH_PATTERN = /^[1-9]\d{0,8}$/;

export interface NenProps {
  readonly k: FileKind;
  readonly dir?: string | undefined;
  readonly doc?: string | undefined;
  readonly nb?: string | undefined;
  readonly dev?: string | undefined;
  readonly sha?: string | undefined;
  readonly sch?: number | undefined;
}

const encoder = new TextEncoder();

function assertSize(key: string, value: string): void {
  if (encoder.encode(key).byteLength + encoder.encode(value).byteLength > APP_PROPERTY_MAX_BYTES) {
    throw new RangeError(
      `appProperties: "${key}" exceeds ${String(APP_PROPERTY_MAX_BYTES)} bytes.`,
    );
  }
}

export function buildAppProperties(props: NenProps): Record<string, string> {
  const out: Record<string, string> = { nen: '1', k: props.k };
  const optional: readonly (readonly [string, string | undefined])[] = [
    ['dir', props.dir],
    ['doc', props.doc],
    ['nb', props.nb],
    ['dev', props.dev],
    ['sha', props.sha],
    ['sch', props.sch === undefined ? undefined : String(props.sch)],
  ];
  for (const [key, value] of optional) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  for (const [key, value] of Object.entries(out)) {
    assertSize(key, value);
  }
  if (props.dir !== undefined && !DIR_PATTERN.test(props.dir)) {
    throw new RangeError('appProperties: invalid dir.');
  }
  if (props.sha !== undefined && !SHA_PATTERN.test(props.sha)) {
    throw new RangeError('appProperties: invalid sha.');
  }
  return out;
}

function optionalString(value: unknown): string | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  return value;
}

/**
 * Parses Drive `appProperties`. Returns `null` for files that are not ours (`nen` ≠ `'1'`) or
 * carry invalid values; such files are ignored, never applied and never deleted.
 */
export function parseAppProperties(raw: unknown): NenProps | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (r.nen !== '1' || typeof r.k !== 'string') {
    return null;
  }
  const k = r.k;
  if (!(FILE_KINDS as readonly string[]).includes(k)) {
    return null;
  }
  const dir = optionalString(r.dir);
  const doc = optionalString(r.doc);
  const nb = optionalString(r.nb);
  const dev = optionalString(r.dev);
  const sha = optionalString(r.sha);
  const schRaw = optionalString(r.sch);
  if (
    dir === null ||
    doc === null ||
    nb === null ||
    dev === null ||
    sha === null ||
    schRaw === null
  ) {
    return null;
  }
  if (dir !== undefined && !DIR_PATTERN.test(dir)) {
    return null;
  }
  if (sha !== undefined && !SHA_PATTERN.test(sha)) {
    return null;
  }
  if (schRaw !== undefined && !SCH_PATTERN.test(schRaw)) {
    return null;
  }
  if (
    (k === 'log' || k === 'snap') &&
    (doc === undefined || dev === undefined || sha === undefined)
  ) {
    return null;
  }
  if (k === 'blob' && sha === undefined) {
    return null;
  }
  return {
    k: k as FileKind,
    ...(dir !== undefined ? { dir } : {}),
    ...(doc !== undefined ? { doc } : {}),
    ...(nb !== undefined ? { nb } : {}),
    ...(dev !== undefined ? { dev } : {}),
    ...(sha !== undefined ? { sha } : {}),
    ...(schRaw !== undefined ? { sch: Number(schRaw) } : {}),
  };
}

/** `vN` folder version, or `null` when `dir` is not a version folder. */
export function formatVersionOf(dir: string | undefined): number | null {
  if (dir === undefined) {
    return null;
  }
  const match = /^v([1-9]\d*)$/.exec(dir);
  return match?.[1] === undefined ? null : Number(match[1]);
}
