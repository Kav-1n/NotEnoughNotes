/**
 * The device file `sync/v1/devices/<deviceId>.json` (ADR-0004 §3, §15). Rewritten in place (media
 * PATCH) at most hourly and on an app-version change; it is one of the two kinds of Drive file
 * that is ever rewritten (S2).
 */

export interface DeviceFile {
  readonly deviceId: string;
  readonly name: string;
  readonly platform: string;
  readonly appVersion: string;
  /** Doc schema versions this build writes (`CURRENT_SCHEMA`). */
  readonly schemas: Readonly<Record<string, number>>;
  /** Container version this build writes. */
  readonly container: number;
  readonly createdAt: number;
  readonly lastSeen: number;
}

const MAX_TEXT = 200;

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT;
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function encodeDeviceFile(file: DeviceFile): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(file));
}

export function decodeDeviceFile(bytes: Uint8Array): DeviceFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    !isText(r.deviceId) ||
    r.deviceId.length === 0 ||
    !isText(r.name) ||
    !isText(r.platform) ||
    !isText(r.appVersion) ||
    !isTime(r.container) ||
    !isTime(r.createdAt) ||
    !isTime(r.lastSeen)
  ) {
    return null;
  }
  if (typeof r.schemas !== 'object' || r.schemas === null || Array.isArray(r.schemas)) {
    return null;
  }
  const schemas: Record<string, number> = {};
  for (const [key, value] of Object.entries(r.schemas as Record<string, unknown>)) {
    if (!isTime(value)) {
      return null;
    }
    schemas[key] = value;
  }
  return {
    deviceId: r.deviceId,
    name: r.name,
    platform: r.platform,
    appVersion: r.appVersion,
    schemas,
    container: r.container,
    createdAt: r.createdAt,
    lastSeen: r.lastSeen,
  };
}
