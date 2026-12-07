import type * as Y from 'yjs';
import type { Unsubscribe } from '@/lib/emitter';
import { assertWritable, type ModelContext } from './context';
import { compareOrderAndId, isValidOrderKey, orderBetween } from './order';
import { LOCAL_ORIGIN, type OriginKind, type WriteOrigin } from './origins';
import {
  getTransactionChangedKeys,
  hasTransactionChanged,
  isPlainObject,
  setMapFieldIfChanged,
} from './yHelpers';

/**
 * Synced preferences accessor (`prefs` doc, ADR-0003 §2, ADR-0006 §5, ARCHITECTURE §3 & §6.2).
 * - Uses top-level `Y.Map`s for `presets`, `gestures`, and `palette` so concurrent per-entry
 *   edits merge without LWW loss, and `doc.getMap('prefs')` for LWW JSON keys (`toolbar`, `pencil`, `defaults`).
 * - Returns validated defaults for missing/invalid values and NEVER writes defaults; `reset(key)` deletes stored keys.
 */

export const PREFS_KEYS = [
  'presets',
  'toolbar',
  'gestures',
  'pencil',
  'palette',
  'defaults',
  'textDefaults',
] as const;

export type PrefsKey = (typeof PREFS_KEYS)[number];

export interface PaletteSwatch {
  readonly id: string;
  readonly hex: string;
  readonly order: string;
}

export interface PresetEntry {
  readonly id: string;
  readonly order: string;
  readonly value: unknown;
}

export interface GestureSettings {
  readonly 'touch.tap2': string;
  readonly 'touch.tap3': string;
  readonly 'touch.doubleTap2': string;
  readonly 'touch.doubleTap3': string;
  readonly 'touch.hold2': string;
  readonly 'touch.hold3': string;
  readonly 'touch.longPress1': string;
  readonly 'touch.tap4': string;
  readonly 'hold.delayMs': number;
  readonly 'snap.enabled': boolean;
  readonly 'snap.delayMs': number;
  readonly 'scribbleErase.enabled': boolean;
  readonly 'pinch.snapFit': boolean;
}

export const DEFAULT_GESTURES: GestureSettings = {
  'touch.tap2': 'history.undo',
  'touch.tap3': 'history.redo',
  'touch.doubleTap2': 'none',
  'touch.doubleTap3': 'none',
  'touch.hold2': 'history.undo',
  'touch.hold3': 'history.redo',
  'touch.longPress1': 'menu.context',
  'touch.tap4': 'none',
  'hold.delayMs': 600,
  'snap.enabled': true,
  'snap.delayMs': 450,
  'scribbleErase.enabled': true,
  'pinch.snapFit': true,
};

export interface GestureRange {
  readonly min: number;
  readonly max: number;
}

export const GESTURE_RANGES = {
  'hold.delayMs': { min: 400, max: 1200 },
  'snap.delayMs': { min: 300, max: 1000 },
} as const satisfies Readonly<Record<'hold.delayMs' | 'snap.delayMs', GestureRange>>;

export const GESTURE_ACTION_KEYS = [
  'touch.tap2',
  'touch.tap3',
  'touch.doubleTap2',
  'touch.doubleTap3',
  'touch.hold2',
  'touch.hold3',
  'touch.longPress1',
  'touch.tap4',
] as const;

export type GestureActionKey = (typeof GESTURE_ACTION_KEYS)[number];

export interface PrefsValueMap {
  readonly presets: readonly PresetEntry[];
  readonly toolbar: unknown;
  readonly gestures: GestureSettings;
  readonly pencil: unknown;
  readonly palette: readonly PaletteSwatch[];
  readonly defaults: unknown;
  readonly textDefaults: unknown;
}

export interface PrefsChange {
  readonly keys: readonly PrefsKey[];
  readonly origin: OriginKind;
}

export interface PrefsAccessor {
  get<K extends PrefsKey>(key: K): PrefsValueMap[K];
  set(key: PrefsKey, value: unknown, origin?: WriteOrigin): void;
  setPreset(id: string, value: unknown, order?: string, origin?: WriteOrigin): void;
  deletePreset(id: string, origin?: WriteOrigin): void;
  setGesture<K extends keyof GestureSettings>(
    key: K,
    value: GestureSettings[K],
    origin?: WriteOrigin,
  ): void;
  setPaletteColor(
    id: string,
    swatch: { readonly hex: string; readonly order?: string },
    origin?: WriteOrigin,
  ): void;
  deletePaletteColor(id: string, origin?: WriteOrigin): void;
  reset(key: PrefsKey, origin?: WriteOrigin): void;
  observe(cb: (change: PrefsChange) => void): Unsubscribe;
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?$/;

function readRangeNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) {
    return fallback;
  }
  return raw;
}

export function prefsOf(doc: Y.Doc, ctx: ModelContext): PrefsAccessor {
  const DOC_ID = 'prefs' as const;
  const valuesMap = doc.getMap<unknown>('prefs');
  const presetsMap = doc.getMap<unknown>('presets');
  const gesturesMap = doc.getMap<unknown>('gestures');
  const paletteMap = doc.getMap<unknown>('palette');

  function readPresets(): PresetEntry[] {
    const entries: PresetEntry[] = [];
    presetsMap.forEach((raw, id) => {
      if (!isPlainObject(raw)) {
        return;
      }
      const order = isValidOrderKey(raw.order) ? raw.order : 'a0';
      entries.push({ id, order, value: raw });
    });
    entries.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
    return entries;
  }

  function readGestures(): GestureSettings {
    const actionMap: Record<string, string> = {};
    for (const k of GESTURE_ACTION_KEYS) {
      const v = gesturesMap.get(k);
      actionMap[k] = typeof v === 'string' && v.length > 0 ? v : DEFAULT_GESTURES[k];
    }

    const snapEnabled = gesturesMap.get('snap.enabled');
    const scribbleEnabled = gesturesMap.get('scribbleErase.enabled');
    const pinchSnap = gesturesMap.get('pinch.snapFit');

    return {
      'touch.tap2': actionMap['touch.tap2'] ?? DEFAULT_GESTURES['touch.tap2'],
      'touch.tap3': actionMap['touch.tap3'] ?? DEFAULT_GESTURES['touch.tap3'],
      'touch.doubleTap2': actionMap['touch.doubleTap2'] ?? DEFAULT_GESTURES['touch.doubleTap2'],
      'touch.doubleTap3': actionMap['touch.doubleTap3'] ?? DEFAULT_GESTURES['touch.doubleTap3'],
      'touch.hold2': actionMap['touch.hold2'] ?? DEFAULT_GESTURES['touch.hold2'],
      'touch.hold3': actionMap['touch.hold3'] ?? DEFAULT_GESTURES['touch.hold3'],
      'touch.longPress1': actionMap['touch.longPress1'] ?? DEFAULT_GESTURES['touch.longPress1'],
      'touch.tap4': actionMap['touch.tap4'] ?? DEFAULT_GESTURES['touch.tap4'],
      'hold.delayMs': readRangeNumber(
        gesturesMap.get('hold.delayMs'),
        GESTURE_RANGES['hold.delayMs'].min,
        GESTURE_RANGES['hold.delayMs'].max,
        DEFAULT_GESTURES['hold.delayMs'],
      ),
      'snap.enabled':
        typeof snapEnabled === 'boolean' ? snapEnabled : DEFAULT_GESTURES['snap.enabled'],
      'snap.delayMs': readRangeNumber(
        gesturesMap.get('snap.delayMs'),
        GESTURE_RANGES['snap.delayMs'].min,
        GESTURE_RANGES['snap.delayMs'].max,
        DEFAULT_GESTURES['snap.delayMs'],
      ),
      'scribbleErase.enabled':
        typeof scribbleEnabled === 'boolean'
          ? scribbleEnabled
          : DEFAULT_GESTURES['scribbleErase.enabled'],
      'pinch.snapFit':
        typeof pinchSnap === 'boolean' ? pinchSnap : DEFAULT_GESTURES['pinch.snapFit'],
    };
  }

  function readPalette(): PaletteSwatch[] {
    const swatches: PaletteSwatch[] = [];
    paletteMap.forEach((raw, id) => {
      if (!isPlainObject(raw) || typeof raw.hex !== 'string' || !HEX_COLOR_RE.test(raw.hex)) {
        return;
      }
      const order = isValidOrderKey(raw.order) ? raw.order : 'a0';
      swatches.push({ id, hex: raw.hex, order });
    });
    swatches.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
    return swatches;
  }

  function readJsonSetting(key: 'toolbar' | 'pencil' | 'defaults' | 'textDefaults'): unknown {
    if (!valuesMap.has(key)) {
      return null;
    }
    const val = valuesMap.get(key);
    return isPlainObject(val) ? val : null;
  }

  return {
    get<K extends PrefsKey>(key: K): PrefsValueMap[K] {
      switch (key) {
        case 'presets':
          return readPresets() as PrefsValueMap[K];
        case 'gestures':
          return readGestures() as PrefsValueMap[K];
        case 'palette':
          return readPalette() as PrefsValueMap[K];
        case 'toolbar':
        case 'pencil':
        case 'defaults':
        case 'textDefaults':
          return readJsonSetting(key) as PrefsValueMap[K];
      }
    },

    set(key: PrefsKey, value: unknown, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      if (key === 'toolbar' || key === 'pencil' || key === 'defaults' || key === 'textDefaults') {
        doc.transact(() => {
          setMapFieldIfChanged(valuesMap, key, value);
        }, origin);
        return;
      }

      if (key === 'gestures') {
        if (!isPlainObject(value)) {
          return;
        }
        doc.transact(() => {
          for (const [gk, gv] of Object.entries(value)) {
            setMapFieldIfChanged(gesturesMap, gk, gv);
          }
        }, origin);
        return;
      }

      if (key === 'presets') {
        if (!isPlainObject(value)) {
          return;
        }
        doc.transact(() => {
          for (const existingKey of [...presetsMap.keys()]) {
            if (!Object.prototype.hasOwnProperty.call(value, existingKey)) {
              presetsMap.delete(existingKey);
            }
          }
          for (const [id, entry] of Object.entries(value)) {
            if (isPlainObject(entry)) {
              const order = isValidOrderKey(entry.order) ? entry.order : 'a0';
              setMapFieldIfChanged(presetsMap, id, { ...entry, order });
            }
          }
        }, origin);
        return;
      }

      if (!isPlainObject(value)) {
        return;
      }
      doc.transact(() => {
        for (const existingKey of [...paletteMap.keys()]) {
          if (!Object.prototype.hasOwnProperty.call(value, existingKey)) {
            paletteMap.delete(existingKey);
          }
        }
        for (const [id, entry] of Object.entries(value)) {
          if (isPlainObject(entry) && typeof entry.hex === 'string') {
            const order = isValidOrderKey(entry.order) ? entry.order : 'a0';
            setMapFieldIfChanged(paletteMap, id, { hex: entry.hex, order });
          }
        }
      }, origin);
    },

    setPreset(
      id: string,
      value: unknown,
      order?: string,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): void {
      assertWritable(ctx, DOC_ID);
      const list = readPresets();
      const lastOrder = list[list.length - 1]?.order ?? null;
      const baseObj = isPlainObject(value) ? value : { value };
      const finalOrder =
        order ?? (isValidOrderKey(baseObj.order) ? baseObj.order : orderBetween(lastOrder, null));

      doc.transact(() => {
        setMapFieldIfChanged(presetsMap, id, { ...baseObj, order: finalOrder });
      }, origin);
    },

    deletePreset(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      if (!presetsMap.has(id)) return;
      doc.transact(() => {
        presetsMap.delete(id);
      }, origin);
    },

    setGesture<K extends keyof GestureSettings>(
      key: K,
      value: GestureSettings[K],
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): void {
      assertWritable(ctx, DOC_ID);
      doc.transact(() => {
        setMapFieldIfChanged(gesturesMap, key, value);
      }, origin);
    },

    setPaletteColor(
      id: string,
      swatch: { readonly hex: string; readonly order?: string },
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): void {
      assertWritable(ctx, DOC_ID);
      const list = readPalette();
      const lastOrder = list[list.length - 1]?.order ?? null;
      const finalOrder = swatch.order ?? orderBetween(lastOrder, null);
      doc.transact(() => {
        setMapFieldIfChanged(paletteMap, id, { hex: swatch.hex, order: finalOrder });
      }, origin);
    },

    deletePaletteColor(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      if (!paletteMap.has(id)) return;
      doc.transact(() => {
        paletteMap.delete(id);
      }, origin);
    },

    reset(key: PrefsKey, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      doc.transact(() => {
        switch (key) {
          case 'presets':
            for (const k of [...presetsMap.keys()]) {
              presetsMap.delete(k);
            }
            break;
          case 'gestures':
            for (const k of [...gesturesMap.keys()]) {
              gesturesMap.delete(k);
            }
            break;
          case 'palette':
            for (const k of [...paletteMap.keys()]) {
              paletteMap.delete(k);
            }
            break;
          case 'toolbar':
          case 'pencil':
          case 'defaults':
          case 'textDefaults':
            if (valuesMap.has(key)) {
              valuesMap.delete(key);
            }
            break;
        }
      }, origin);
    },

    observe(cb: (change: PrefsChange) => void): Unsubscribe {
      const onAfterTx = (tr: Y.Transaction): void => {
        const changedKeys = new Set<PrefsKey>();
        if (hasTransactionChanged(tr, presetsMap)) {
          changedKeys.add('presets');
        }
        if (hasTransactionChanged(tr, gesturesMap)) {
          changedKeys.add('gestures');
        }
        if (hasTransactionChanged(tr, paletteMap)) {
          changedKeys.add('palette');
        }
        const valChanged = getTransactionChangedKeys(tr, valuesMap);
        if (valChanged !== undefined) {
          for (const k of ['toolbar', 'pencil', 'defaults', 'textDefaults'] as const) {
            if (valChanged.has(k)) {
              changedKeys.add(k);
            }
          }
        }
        if (changedKeys.size === 0) {
          return;
        }
        cb({
          keys: [...changedKeys],
          origin: ctx.origins.classify(tr.origin),
        });
      };

      doc.on('afterTransaction', onAfterTx);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        doc.off('afterTransaction', onAfterTx);
      };
    },
  };
}
