import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PORT_MIN = 5310;
export const PORT_MAX = 5809;
const PORT_SPAN = PORT_MAX - PORT_MIN + 1; // 500 ports: 5310..5809

/**
 * Derives a deterministic port in 5310..5809 from a checkout directory path.
 * Normalizes path separators and Windows drive/path casing so equivalent paths hash identically.
 */
export function derivePortFromPath(checkoutPath: string): number {
  const normalized = path.resolve(checkoutPath).replaceAll('\\', '/').toLowerCase();
  const digest = createHash('sha256').update(normalized).digest();
  const value = digest.readUInt32BE(0);
  return PORT_MIN + (value % PORT_SPAN);
}

function parseOverridePort(raw: string, varName: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${varName} value "${raw}": expected an integer port (1024-65535).`);
  }
  const num = Number.parseInt(trimmed, 10);
  if (num < 1024 || num > 65535) {
    throw new Error(`Invalid ${varName} value "${raw}": port must be between 1024 and 65535.`);
  }
  return num;
}

/**
 * Resolves the active dev/preview/E2E port: E2E_PORT -> PORT -> hash of checkoutPath.
 */
export function resolvePort(
  env: NodeJS.ProcessEnv = process.env,
  checkoutPath: string = process.cwd(),
): number {
  if (env.E2E_PORT && env.E2E_PORT.trim() !== '') {
    return parseOverridePort(env.E2E_PORT, 'E2E_PORT');
  }
  if (env.PORT && env.PORT.trim() !== '') {
    return parseOverridePort(env.PORT, 'PORT');
  }
  return derivePortFromPath(checkoutPath);
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  process.stdout.write(`${String(resolvePort())}\n`);
}
