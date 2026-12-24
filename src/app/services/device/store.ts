import { createEmitter, type Emitter, type Unsubscribe } from '@/lib/emitter';
import type { LocalStore, StorageProblem } from '@/storage';
import { createDeviceBroadcast, type DeviceBroadcast } from './broadcast';
import {
  DEVICE_KEY_SPECS,
  PALM_KEY_RANGES,
  type DeviceKeySpec,
  type DeviceSettingKey,
  type DeviceSettingValue,
} from './keys';

export type DeviceStorageProblem =
  | StorageProblem
  | { readonly code: 'device.writeFailed'; readonly key: string; readonly error: unknown }
  | { readonly code: 'device.broadcastInvalid'; readonly reason: string };

export interface DeviceSettingsStore {
  get<K extends DeviceSettingKey>(key: K): DeviceSettingValue<K>;
  /** A failed write is reported to `onProblem` and keeps the value in memory; `strict` also rejects. */
  set<K extends DeviceSettingKey>(
    key: K,
    value: DeviceSettingValue<K>,
    options?: { readonly strict?: boolean },
  ): Promise<void>;
  reset(key: DeviceSettingKey): Promise<void>;
  subscribe(key: DeviceSettingKey, cb: () => void): Unsubscribe;
}

export interface OpenDeviceSettingsResult {
  readonly device: DeviceSettingsStore;
  readonly broadcast: DeviceBroadcast;
  dispose(): void;
}

export interface OpenDeviceSettingsOptions {
  readonly store: LocalStore;
  readonly broadcast?: DeviceBroadcast;
  readonly onProblem?: (problem: DeviceStorageProblem) => void;
}

function isKnownDeviceKey(key: string): key is DeviceSettingKey {
  return Object.prototype.hasOwnProperty.call(DEVICE_KEY_SPECS, key);
}

function getSpec<K extends DeviceSettingKey>(key: K): DeviceKeySpec<DeviceSettingValue<K>> {
  return DEVICE_KEY_SPECS[key] as unknown as DeviceKeySpec<DeviceSettingValue<K>>;
}

/**
 * Loads all rows of the IDB `prefs` store once (step 7), validates/clamps every value on read,
 * never writes defaults, updates memory + subscribers before strict `prefs` writes, and syncs
 * key changes across tabs over `nen-device` (ADR-0003 §9, ADR-0006 §10, B2w §5).
 */
export async function openDeviceSettings(
  options: OpenDeviceSettingsOptions,
): Promise<OpenDeviceSettingsResult> {
  const { store, onProblem } = options;
  const values = new Map<DeviceSettingKey, unknown>();
  const keyEmitters = new Map<DeviceSettingKey, Emitter>();
  const keyGenerations = new Map<DeviceSettingKey, number>();
  /** Own writes still to land, for each key. */
  const pendingWrites = new Map<DeviceSettingKey, number>();
  /** Keys another tab announced while own writes were still to land. */
  const missedAnnouncements = new Set<DeviceSettingKey>();
  let disposed = false;
  const isStopped = (): boolean => disposed || store.closed;

  const bumpGeneration = (key: DeviceSettingKey): number => {
    const next = (keyGenerations.get(key) ?? 0) + 1;
    keyGenerations.set(key, next);
    return next;
  };

  const notifyKey = (key: DeviceSettingKey): void => {
    if (disposed) return;
    keyEmitters.get(key)?.emit();
  };

  /** Legacy pre-HF1 `palm.contactSizePt` rows (32–56) are below the current 64 pt minimum and are dropped on load. */
  const isLegacyContactSize = (key: DeviceSettingKey, raw: unknown): boolean =>
    key === 'palm.contactSizePt' &&
    typeof raw === 'number' &&
    Number.isFinite(raw) &&
    raw < PALM_KEY_RANGES['palm.contactSizePt'].min;

  // Step 7 initial load: read every row in `prefs` once via cursor (out-of-line keys).
  const dropLegacyContactSize = await store.tx(['prefs'], 'readonly', async (tx) => {
    let foundLegacy = false;
    let cursor = await tx.objectStore('prefs').openCursor();
    while (cursor !== null) {
      const rawKey = cursor.key;
      if (typeof rawKey === 'string' && isKnownDeviceKey(rawKey)) {
        if (isLegacyContactSize(rawKey, cursor.value)) {
          foundLegacy = true;
        } else {
          const parsed = getSpec(rawKey).parse(cursor.value);
          values.set(rawKey, parsed);
        }
      }
      cursor = await cursor.continue();
    }
    return foundLegacy;
  });

  if (dropLegacyContactSize) {
    try {
      await store.tx(
        ['prefs'],
        'readwrite',
        async (tx) => {
          await tx.objectStore('prefs').delete('palm.contactSizePt');
        },
        { durability: 'strict' },
      );
    } catch {
      // Best-effort cleanup: the in-memory default (88) still applies for this session.
    }
  }

  const broadcast: DeviceBroadcast =
    options.broadcast ??
    createDeviceBroadcast('nen-device', {
      onInvalidMessage(reason) {
        onProblem?.({ code: 'device.broadcastInvalid', reason });
      },
    });

  const reloadKeyFromStore = async (key: DeviceSettingKey): Promise<void> => {
    if (isStopped()) {
      return;
    }
    // A key with a write of our own still to land keeps the value that write will store.
    if (pendingWrites.has(key)) {
      missedAnnouncements.add(key);
      return;
    }
    const genAtStart = keyGenerations.get(key) ?? 0;
    try {
      const raw = await store.tx(['prefs'], 'readonly', async (tx) =>
        tx.objectStore('prefs').get(key),
      );
      if (isStopped() || (keyGenerations.get(key) ?? 0) !== genAtStart) {
        return;
      }
      const spec = getSpec(key);
      const prevEffective = values.has(key)
        ? (values.get(key) as DeviceSettingValue<typeof key>)
        : spec.defaultValue;

      let nextEffective: DeviceSettingValue<typeof key>;
      if (raw === undefined || isLegacyContactSize(key, raw)) {
        values.delete(key);
        nextEffective = spec.defaultValue;
      } else {
        nextEffective = spec.parse(raw);
        values.set(key, nextEffective);
      }

      if (!Object.is(prevEffective, nextEffective)) {
        notifyKey(key);
      }
    } catch (error: unknown) {
      if (!isStopped()) {
        onProblem?.({ code: 'device.writeFailed', key, error });
      }
    }
  };

  const unsubBroadcast = broadcast.subscribe((msg) => {
    if (disposed || !isKnownDeviceKey(msg.key)) {
      return;
    }
    void reloadKeyFromStore(msg.key);
  });

  /**
   * Stores the key's value in memory (no value: deletes the row). `values` is read inside the transaction, so every
   * retry in `LocalStore.tx` stores the newest value: a late retry cannot replace a newer one. Other tabs are told
   * only after a write has landed.
   */
  const writeKey = async (key: DeviceSettingKey): Promise<void> => {
    pendingWrites.set(key, (pendingWrites.get(key) ?? 0) + 1);
    let landed = false;
    try {
      await store.tx(
        ['prefs'],
        'readwrite',
        async (tx) => {
          if (values.has(key)) {
            await tx.objectStore('prefs').put(values.get(key), key);
          } else {
            await tx.objectStore('prefs').delete(key);
          }
        },
        { durability: 'strict' },
      );
      landed = true;
      broadcast.post({ key });
    } finally {
      const left = (pendingWrites.get(key) ?? 1) - 1;
      if (left > 0) {
        pendingWrites.set(key, left);
      } else {
        pendingWrites.delete(key);
        // The last write was refused, so disk may hold the value another tab announced.
        if (missedAnnouncements.delete(key) && !landed) void reloadKeyFromStore(key);
      }
    }
  };

  const device: DeviceSettingsStore = {
    get<K extends DeviceSettingKey>(key: K): DeviceSettingValue<K> {
      const spec = getSpec(key);
      if (values.has(key)) {
        return values.get(key) as DeviceSettingValue<K>;
      }
      return spec.defaultValue;
    },

    async set<K extends DeviceSettingKey>(
      key: K,
      value: DeviceSettingValue<K>,
      options?: { readonly strict?: boolean },
    ): Promise<void> {
      const spec = getSpec(key);
      const validated = spec.parse(value);
      const isDefault = Object.is(validated, spec.defaultValue);
      const prevEffective = values.has(key)
        ? (values.get(key) as DeviceSettingValue<K>)
        : spec.defaultValue;

      bumpGeneration(key);
      if (isDefault) {
        values.delete(key);
      } else {
        values.set(key, validated);
      }
      if (!Object.is(prevEffective, validated)) {
        notifyKey(key);
      }

      try {
        await writeKey(key);
      } catch (error: unknown) {
        onProblem?.({ code: 'device.writeFailed', key, error });
        if (options?.strict === true) throw error;
      }
    },

    async reset(key: DeviceSettingKey): Promise<void> {
      const spec = getSpec(key);
      const prevEffective = values.has(key)
        ? (values.get(key) as DeviceSettingValue<typeof key>)
        : spec.defaultValue;

      bumpGeneration(key);
      values.delete(key);
      if (!Object.is(prevEffective, spec.defaultValue)) {
        notifyKey(key);
      }

      try {
        await writeKey(key);
      } catch (error: unknown) {
        onProblem?.({ code: 'device.writeFailed', key, error });
      }
    },

    subscribe(key: DeviceSettingKey, cb: () => void): Unsubscribe {
      let emitter = keyEmitters.get(key);
      if (emitter === undefined) {
        emitter = createEmitter();
        keyEmitters.set(key, emitter);
      }
      return emitter.subscribe(cb);
    },
  };

  return {
    device,
    broadcast,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      unsubBroadcast();
      for (const emitter of keyEmitters.values()) {
        emitter.clear();
      }
      keyEmitters.clear();
    },
  };
}
