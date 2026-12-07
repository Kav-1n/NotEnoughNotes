import { type Clock, systemClock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import { createHlc, type Hlc, type HlcTimestamp, isHlc, maxHlc, type SeedBundle } from '@/model';
import { raiseMetaHlcInTx } from './deleteHelpers';
import type {
  DeviceMetaRecord,
  LocalStore,
  LocalTx,
  SeedMetaRecord,
  StorageProblem,
} from './types';

/**
 * Boot device/HLC hydration and idempotent Welcome seed application
 * (ADR-0003 §1 & §5 as amended A4 F2; ARCHITECTURE §5 steps 3–4; B2 §6).
 */

export interface DeviceInfo {
  readonly deviceId: string;
  readonly installedAt: number;
  readonly firstRun: boolean;
  readonly hlc: Hlc;
}

export interface LoadDeviceOptions {
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly loadSeed?: () => Promise<SeedBundle | null | undefined>;
  readonly onProblem?: (problem: StorageProblem) => void;
}

export interface ApplySeedOptions {
  readonly bundle: SeedBundle;
  readonly hlc: Hlc;
  readonly clock?: Clock;
}

function isDeviceMetaRecord(raw: unknown): raw is DeviceMetaRecord {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const rec = raw as { readonly deviceId?: unknown; readonly installedAt?: unknown };
  return (
    typeof rec.deviceId === 'string' &&
    rec.deviceId.length > 0 &&
    typeof rec.installedAt === 'number' &&
    Number.isFinite(rec.installedAt)
  );
}

function isSeedMetaRecord(raw: unknown): raw is SeedMetaRecord {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const rec = raw as { readonly id?: unknown; readonly appliedAt?: unknown };
  return typeof rec.id === 'string' && typeof rec.appliedAt === 'number';
}

async function readMaxStoredHlcInTx(tx: LocalTx): Promise<HlcTimestamp | null> {
  const rawMetaHlc = await tx.objectStore('meta').get('hlc');
  let best: HlcTimestamp | null = isHlc(rawMetaHlc) ? rawMetaHlc : null;

  let cursor = await tx.objectStore('ops').openCursor();
  while (cursor !== null) {
    const op = cursor.value;
    if (isHlc(op.at)) {
      best = maxHlc(best, op.at);
    }
    cursor = await cursor.continue();
  }
  return best;
}

async function applySeedInTx(
  tx: LocalTx<'readwrite'>,
  bundle: SeedBundle,
  hlc: Hlc,
  nowMs: number,
): Promise<boolean> {
  const markerKey = `seed.${bundle.id}`;
  const metaStore = tx.objectStore('meta');
  const existingMarker = await metaStore.get(markerKey);
  if (isSeedMetaRecord(existingMarker)) {
    return false;
  }

  const opsStore = tx.objectStore('ops');
  let latestAt: HlcTimestamp | null = null;
  for (const item of bundle.updates) {
    const at = hlc.now();
    latestAt = at;
    await opsStore.add({
      docId: item.docId,
      u: new Uint8Array(item.updateV2),
      local: false,
      userEdit: false,
      at,
    });
  }

  const marker: SeedMetaRecord = {
    id: bundle.id,
    appliedAt: nowMs,
  };
  await metaStore.put(marker, markerKey);
  await raiseMetaHlcInTx(tx, latestAt ?? hlc.current());
  return true;
}

/**
 * Applies a frozen `SeedBundle` idempotently (ADR-0003 §1 A4 F2, B2 §6).
 * Writes `ops` rows with `local: false, userEdit: false` plus `meta['seed.<id>']`,
 * never dirtying any doc for Drive push and never advancing `lastLocalAt`.
 */
export async function applySeed(
  store: LocalStore,
  options: ApplySeedOptions,
): Promise<{ readonly applied: boolean }> {
  const { bundle, hlc } = options;
  const clock = options.clock ?? systemClock;

  const applied = await store.tx(
    ['meta', 'ops'],
    'readwrite',
    async (tx) => applySeedInTx(tx, bundle, hlc, clock.now()),
    { durability: 'strict' },
  );

  return { applied };
}

/**
 * Loads (or creates on first run) the device identity and resumes the monotonic HLC
 * at `maxHlc(meta.hlc, newestOpsAt)` (ARCHITECTURE §5 steps 3–4, B2 §6).
 * On first run, awaits `loadSeed()` outside IndexedDB (reporting and continuing unseeded on error),
 * then commits the device record and seed in **one** `strict` transaction.
 */
export async function loadDevice(
  store: LocalStore,
  options: LoadDeviceOptions,
): Promise<DeviceInfo> {
  const { clock, ids } = options;

  const initialState = await store.tx(['meta', 'ops'], 'readonly', async (tx) => {
    const rawDevice = await tx.objectStore('meta').get('device');
    const maxAt = await readMaxStoredHlcInTx(tx);
    return {
      existingDevice: isDeviceMetaRecord(rawDevice) ? rawDevice : null,
      maxAt,
    };
  });

  if (initialState.existingDevice !== null) {
    const hlc = createHlc({
      clock,
      ...(initialState.maxAt !== null ? { initial: initialState.maxAt } : {}),
    });
    return {
      deviceId: initialState.existingDevice.deviceId,
      installedAt: initialState.existingDevice.installedAt,
      firstRun: false,
      hlc,
    };
  }

  let seedBundle: SeedBundle | null = null;
  if (options.loadSeed !== undefined) {
    try {
      const loaded = await options.loadSeed();
      seedBundle = loaded ?? null;
    } catch (error: unknown) {
      options.onProblem?.({ code: 'storage.seedFailed', error });
      seedBundle = null;
    }
  }

  const candidateDeviceId = ids.newId();
  const candidateInstalledAt = clock.now();

  return store.tx(
    ['meta', 'ops'],
    'readwrite',
    async (tx) => {
      const metaStore = tx.objectStore('meta');
      const rawExisting = await metaStore.get('device');
      const maxAt = await readMaxStoredHlcInTx(tx);

      const hlc = createHlc({
        clock,
        ...(maxAt !== null ? { initial: maxAt } : {}),
      });

      if (isDeviceMetaRecord(rawExisting)) {
        return {
          deviceId: rawExisting.deviceId,
          installedAt: rawExisting.installedAt,
          firstRun: false,
          hlc,
        };
      }

      const deviceRecord: DeviceMetaRecord = {
        deviceId: candidateDeviceId,
        installedAt: candidateInstalledAt,
      };
      await metaStore.put(deviceRecord, 'device');

      if (seedBundle !== null) {
        await applySeedInTx(tx, seedBundle, hlc, candidateInstalledAt);
      } else {
        await raiseMetaHlcInTx(tx, hlc.current());
      }

      return {
        deviceId: deviceRecord.deviceId,
        installedAt: deviceRecord.installedAt,
        firstRun: true,
        hlc,
      };
    },
    { durability: 'strict' },
  );
}
