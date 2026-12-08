import type { DriveFile } from '../drive/client';
import { Q } from '../drive/query';
import { parseAppProperties } from '../format/appProperties';
import { decodeDeviceFile } from '../format/deviceFile';
import type { Ctx } from './context';
import { byCreated } from './folders';

/**
 * The device a missing blob waits for, for *Not uploaded yet from {device}* (ADR-0004 §9, B11-fix
 * ruling 10). Only the device that added a picture or PDF holds its bytes until it uploads them,
 * and the editor stamps a device's local edits in the library (`NotebookEntry.modified`, one time
 * per device). So the device is the other one that last changed a notebook holding the blob, and
 * its name is the one in its device file `devices/<deviceId>.json`. Without a row, a stamp from
 * another device or a readable device file the answer is `undefined` (B6/B7 then show the
 * placeholder without a name). Best effort: a failure here never changes why the blob is missing.
 */

/** A device file holds a few short fields; anything far larger is not one. */
const DEVICE_FILE_MAX_BYTES = 64 * 1024;

/** The other device that last changed one of `owners`, from the library's per-device stamps. */
function lastOtherWriter(ctx: Ctx, owners: readonly string[]): string | null {
  const library = ctx.deps.library();
  let best: { readonly device: string; readonly at: number } | null = null;
  for (const owner of owners) {
    const entry = library.notebooks.get(owner);
    if (entry === null) {
      continue;
    }
    for (const [device, at] of Object.entries(entry.modified)) {
      if (device !== ctx.deps.deviceId && (best === null || at > best.at)) {
        best = { device, at };
      }
    }
  }
  return best?.device ?? null;
}

function sizeOf(file: DriveFile): number | undefined {
  const size = file.size === undefined ? Number.NaN : Number(file.size);
  return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

/** The name in `deviceId`'s device file; files in the active root's devices folder first. */
async function readDeviceName(ctx: Ctx, deviceId: string): Promise<string | null> {
  const { value: files } = await ctx.drive.list(
    Q.and(Q.appProp('k', 'dev'), Q.appProp('dev', deviceId), Q.trashed(false)),
    { signal: ctx.signal },
  );
  const active = ctx.folders.ids?.devices;
  const inActive = (file: DriveFile): number =>
    (file.parents ?? []).includes(active ?? '') ? 0 : 1;
  const candidates = files
    .filter((file) => {
      const props = parseAppProperties(file.appProperties);
      const size = sizeOf(file);
      return (
        props?.k === 'dev' &&
        props.dev === deviceId &&
        file.trashed !== true &&
        (size === undefined || size <= DEVICE_FILE_MAX_BYTES)
      );
    })
    .sort((a, b) => inActive(a) - inActive(b) || byCreated(a, b));
  for (const file of candidates) {
    const { value: bytes } = await ctx.drive.getMedia(file.id, {
      signal: ctx.signal,
      expectedBytes: sizeOf(file),
    });
    const decoded = decodeDeviceFile(bytes);
    const name = decoded?.name.trim() ?? '';
    if (decoded?.deviceId === deviceId && name.length > 0) {
      return name;
    }
  }
  return null;
}

/**
 * The name of the device `sha` waits for, or `undefined` when it is not known. `names` caches the
 * names found this session (a device not found yet is looked up again next time: its first device
 * file may still be on its way).
 */
export async function blobWaitsFor(
  ctx: Ctx,
  sha: string,
  names: Map<string, string>,
): Promise<string | undefined> {
  try {
    const row = await ctx.deps.store.tx(['blobSync'], 'readonly', (t) =>
      t.objectStore('blobSync').get(sha),
    );
    const device = row === undefined ? null : lastOtherWriter(ctx, row.owners);
    if (device === null) {
      return undefined;
    }
    const known = names.get(device);
    if (known !== undefined) {
      return known;
    }
    const name = await readDeviceName(ctx, device);
    if (name === null) {
      return undefined;
    }
    names.set(device, name);
    return name;
  } catch (error) {
    ctx.diag('sync.blobDeviceUnknown', {
      error: error instanceof Error ? error.name : 'unknown',
    });
    return undefined;
  }
}
