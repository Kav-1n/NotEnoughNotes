import * as Y from 'yjs';
import { sha256Hex } from '@/lib/sha256';
import { type HlcTimestamp, isHlc } from '@/model';
import {
  CONTAINER_MAX_HEADER_BYTES,
  GUNZIP_MAX_BYTES,
  GZIP_MIN_BYTES,
  VERSION_MANIFEST_MAX_BYTES,
} from '../config';
import { gunzipBounded, gzip } from './gzip';

/**
 * The `NEN1` file container (ADR-0004 §4). Bytes 0–3 `NEN1`, 4 version, 5 kind, 6 codec,
 * 7 flags, 8–11 header length H (u32 LE), then H bytes of UTF-8 JSON header, then the payload,
 * gzip-compressed when the codec says so: a Yjs V2 update (log, kind 1, and snapshot, kind 2) or
 * a UTF-8 JSON version manifest of at most 1 MiB (version, kind 3, §11).
 *
 * `decodeContainer` is total: it never throws, and it never allocates more than the stored length
 * allows (the header is bounded by the stored bytes and 1 MiB; inflation stops at 64 MiB, 1 MiB
 * for a version). A log or snapshot payload must decode in a scratch `Y.Doc`. A version payload is
 * never handed to Yjs: it must be a JSON object, and its header must name the notebook (`doc` =
 * `nb:<nb>`). The manifest's own fields are the version reader's to validate (B11v, §11).
 */

export const CONTAINER_MAGIC = 'NEN1';
export const CONTAINER_VERSION = 1;
const FIXED_HEADER_BYTES = 12;
const MAX_ID_CHARS = 512;
const MAX_APP_CHARS = 64;

export type ContainerKind = 'log' | 'snap' | 'version';
export type ContainerCodec = 'none' | 'gzip';

const KIND_CODES: Readonly<Record<ContainerKind, number>> = { log: 1, snap: 2, version: 3 };
const CODEC_CODES: Readonly<Record<ContainerCodec, number>> = { none: 0, gzip: 1 };

export interface ContainerHeader {
  readonly doc: string;
  readonly nb?: string | undefined;
  readonly dev: string;
  readonly schema: number;
  readonly at: HlcTimestamp;
  readonly app: string;
  /** Snapshots only: ids of the files whose content this snapshot contains. */
  readonly covers?: readonly string[] | undefined;
  /** Snapshots only: ids of the live snapshots this one replaces. */
  readonly supersedes?: readonly string[] | undefined;
  /** Snapshots only: apply even when every listed id is already applied (§7.6, §10). */
  readonly forceApply?: boolean | undefined;
}

export type DecodeResult =
  | {
      readonly status: 'ok';
      readonly kind: ContainerKind;
      readonly header: ContainerHeader;
      readonly payload: Uint8Array;
    }
  | { readonly status: 'unsupported'; readonly reason: string }
  | { readonly status: 'corrupt'; readonly reason: string };

export interface DecodeLimits {
  /** Inflated payload cap (default 64 MiB, §4 as amended). */
  readonly maxPayloadBytes?: number;
}

function isIdString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_CHARS;
}

function isIdList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(isIdString);
}

/** Validates a parsed header field by field; returns `null` when anything is invalid. */
export function parseContainerHeader(raw: unknown, kind: ContainerKind): ContainerHeader | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (!isIdString(r.doc) || !isIdString(r.dev)) {
    return null;
  }
  if (r.nb !== undefined && !isIdString(r.nb)) {
    return null;
  }
  // §4: a version (kind 3) header has `doc` = `nb:<id>` and `nb`.
  if (kind === 'version' && (r.nb === undefined || r.doc !== `nb:${r.nb}`)) {
    return null;
  }
  if (typeof r.schema !== 'number' || !Number.isSafeInteger(r.schema) || r.schema < 1) {
    return null;
  }
  if (!isHlc(r.at)) {
    return null;
  }
  if (typeof r.app !== 'string' || r.app.length > MAX_APP_CHARS) {
    return null;
  }
  const snapOnly =
    r.covers !== undefined || r.supersedes !== undefined || r.forceApply !== undefined;
  if (snapOnly && kind !== 'snap') {
    return null;
  }
  if (r.covers !== undefined && !isIdList(r.covers)) {
    return null;
  }
  if (r.supersedes !== undefined && !isIdList(r.supersedes)) {
    return null;
  }
  if (r.forceApply !== undefined && typeof r.forceApply !== 'boolean') {
    return null;
  }
  const at = r.at;
  return {
    doc: r.doc,
    ...(r.nb !== undefined ? { nb: r.nb } : {}),
    dev: r.dev,
    schema: r.schema,
    at: { ms: at.ms, counter: at.counter },
    app: r.app,
    ...(r.covers !== undefined ? { covers: [...r.covers] } : {}),
    ...(r.supersedes !== undefined ? { supersedes: [...r.supersedes] } : {}),
    ...(r.forceApply !== undefined ? { forceApply: r.forceApply } : {}),
  };
}

/** gzip when the payload is at least 1 KiB (§4). */
export function chooseCodec(payload: Uint8Array): ContainerCodec {
  return payload.byteLength >= GZIP_MIN_BYTES ? 'gzip' : 'none';
}

/** §4 (kind 3): a version manifest is a JSON object in strict UTF-8, at most 1 MiB. */
function isManifest(payload: Uint8Array): boolean {
  if (payload.byteLength > VERSION_MANIFEST_MAX_BYTES) {
    return false;
  }
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

export async function encodeContainer(
  header: ContainerHeader,
  payload: Uint8Array,
  options: { readonly kind: ContainerKind; readonly codec: ContainerCodec },
): Promise<Uint8Array> {
  if (parseContainerHeader(header, options.kind) === null) {
    throw new TypeError('encodeContainer: invalid container header.');
  }
  if (options.kind === 'version' && !isManifest(payload)) {
    throw new TypeError(
      'encodeContainer: a version payload must be a UTF-8 JSON object of at most 1 MiB.',
    );
  }
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  if (headerBytes.byteLength > CONTAINER_MAX_HEADER_BYTES) {
    throw new RangeError('encodeContainer: header exceeds 1 MiB.');
  }
  const body = options.codec === 'gzip' ? await gzip(payload) : payload;
  const out = new Uint8Array(FIXED_HEADER_BYTES + headerBytes.byteLength + body.byteLength);
  out.set(new TextEncoder().encode(CONTAINER_MAGIC), 0);
  out[4] = CONTAINER_VERSION;
  out[5] = KIND_CODES[options.kind];
  out[6] = CODEC_CODES[options.codec];
  out[7] = 0;
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(
    8,
    headerBytes.byteLength,
    true,
  );
  out.set(headerBytes, FIXED_HEADER_BYTES);
  out.set(body, FIXED_HEADER_BYTES + headerBytes.byteLength);
  return out;
}

function kindFromCode(code: number): ContainerKind | null {
  switch (code) {
    case 1:
      return 'log';
    case 2:
      return 'snap';
    case 3:
      return 'version';
    default:
      return null;
  }
}

function scratchDecodes(payload: Uint8Array): boolean {
  try {
    const scratch = new Y.Doc({ gc: false });
    Y.applyUpdateV2(scratch, payload);
    scratch.destroy();
    return true;
  } catch {
    return false;
  }
}

export async function decodeContainer(
  bytes: Uint8Array,
  limits: DecodeLimits = {},
): Promise<DecodeResult> {
  try {
    if (bytes.byteLength < FIXED_HEADER_BYTES) {
      return { status: 'corrupt', reason: 'truncated' };
    }
    if (bytes[0] !== 0x4e || bytes[1] !== 0x45 || bytes[2] !== 0x4e || bytes[3] !== 0x31) {
      return { status: 'corrupt', reason: 'magic' };
    }
    const version = bytes[4] ?? 0;
    if (version === 0) {
      return { status: 'corrupt', reason: 'version' };
    }
    if (version > CONTAINER_VERSION) {
      return { status: 'unsupported', reason: 'version' };
    }
    const kind = kindFromCode(bytes[5] ?? 0);
    if (kind === null) {
      return { status: 'unsupported', reason: 'kind' };
    }
    const codecCode = bytes[6] ?? 0;
    if (codecCode !== 0 && codecCode !== 1) {
      return { status: 'unsupported', reason: 'codec' };
    }
    if ((bytes[7] ?? 0) !== 0) {
      return { status: 'unsupported', reason: 'flags' };
    }
    const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      8,
      true,
    );
    if (
      headerLength > CONTAINER_MAX_HEADER_BYTES ||
      FIXED_HEADER_BYTES + headerLength > bytes.byteLength
    ) {
      return { status: 'corrupt', reason: 'headerLength' };
    }
    let rawHeader: unknown;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(
        bytes.subarray(FIXED_HEADER_BYTES, FIXED_HEADER_BYTES + headerLength),
      );
      rawHeader = JSON.parse(text);
    } catch {
      return { status: 'corrupt', reason: 'header' };
    }
    const header = parseContainerHeader(rawHeader, kind);
    if (header === null) {
      return { status: 'corrupt', reason: 'header' };
    }
    const stored = bytes.subarray(FIXED_HEADER_BYTES + headerLength);
    const maxPayload = limits.maxPayloadBytes ?? GUNZIP_MAX_BYTES;
    let payload: Uint8Array;
    if (codecCode === 1) {
      const inflated = await gunzipBounded(
        stored,
        kind === 'version' ? Math.min(maxPayload, VERSION_MANIFEST_MAX_BYTES) : maxPayload,
      );
      if (inflated === null) {
        return { status: 'corrupt', reason: 'gzip' };
      }
      payload = inflated;
    } else if (kind === 'version' && stored.byteLength > VERSION_MANIFEST_MAX_BYTES) {
      return { status: 'corrupt', reason: 'payload' };
    } else {
      payload = stored.slice();
    }
    if (!(kind === 'version' ? isManifest(payload) : scratchDecodes(payload))) {
      return { status: 'corrupt', reason: 'payload' };
    }
    return { status: 'ok', kind, header, payload };
  } catch {
    return { status: 'corrupt', reason: 'decode' };
  }
}

export interface VerifyExpectations {
  /** `appProperties.sha` of the Drive file. */
  readonly sha: string | undefined;
  /** Drive's `sha256Checksum` of the stored bytes. */
  readonly sha256Checksum: string | undefined;
  /** `appProperties.doc` and `appProperties.dev` the header must match. */
  readonly doc: string | undefined;
  readonly dev: string | undefined;
}

/**
 * §4/§7.3: a downloaded file is applied only when the SHA-256 of all stored bytes equals both the
 * `sha` appProperty and Drive's `sha256Checksum`, the container decodes, and the header's
 * `doc`/`dev` equal the appProperties.
 */
export async function verifyAndDecode(
  bytes: Uint8Array,
  expected: VerifyExpectations,
  limits?: DecodeLimits,
): Promise<DecodeResult> {
  const actual = await sha256Hex(bytes);
  if (expected.sha === undefined || actual !== expected.sha) {
    return { status: 'corrupt', reason: 'hash' };
  }
  if (expected.sha256Checksum !== undefined && actual !== expected.sha256Checksum) {
    return { status: 'corrupt', reason: 'checksum' };
  }
  const decoded = await decodeContainer(bytes, limits);
  if (decoded.status !== 'ok') {
    return decoded;
  }
  if (decoded.header.doc !== expected.doc || decoded.header.dev !== expected.dev) {
    return { status: 'corrupt', reason: 'mismatch' };
  }
  return decoded;
}
