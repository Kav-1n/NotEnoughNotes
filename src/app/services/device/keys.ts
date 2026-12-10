import { parseLastView } from '@/engine/camera/lastView';
import type { ToolsState } from '@/engine/types';

/**
 * Device-only settings schema, defaults, ranges, and per-task owner blocks
 * (`src/app/services/device/keys.ts`; ADR-0003 §9, ADR-0006 §2 & §10, B2w §5).
 *
 * Defaults live exclusively in code and are NEVER written to IndexedDB.
 * Numeric settings are clamped to their ADR-0006 `[min, max]` range on read;
 * non-finite or wrong-typed values fall back to the default.
 */

export type OneFingerMode = 'scroll' | 'draw' | 'nothing';
export type EdgeProtectionMode = 'none' | 'bottom' | 'all';
export type Handedness = 'left' | 'right';

export interface NumericRangeSpec {
  readonly defaultValue: number;
  readonly min: number;
  readonly max: number;
}

export interface DeviceKeySpec<T> {
  readonly defaultValue: T;
  readonly min?: number;
  readonly max?: number;
  parse(raw: unknown): T;
}

function isOneOf<const T extends readonly [string, ...string[]]>(
  allowed: T,
  raw: unknown,
): raw is T[number] {
  if (typeof raw !== 'string') {
    return false;
  }
  for (const item of allowed) {
    if (item === raw) {
      return true;
    }
  }
  return false;
}

function enumSpec<const T extends readonly [string, ...string[]]>(
  allowed: T,
  defaultValue: T[number],
): DeviceKeySpec<T[number]> {
  return {
    defaultValue,
    parse(raw: unknown): T[number] {
      return isOneOf(allowed, raw) ? raw : defaultValue;
    },
  };
}

function booleanSpec(defaultValue: boolean): DeviceKeySpec<boolean> {
  return {
    defaultValue,
    parse(raw: unknown): boolean {
      return typeof raw === 'boolean' ? raw : defaultValue;
    },
  };
}

function clampedNumberSpec(defaultValue: number, min: number, max: number): DeviceKeySpec<number> {
  return {
    defaultValue,
    min,
    max,
    parse(raw: unknown): number {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return defaultValue;
      }
      return Math.min(max, Math.max(min, raw));
    },
  };
}

/**
 * ADR-0006 §2 palm-shield tunable defaults and `[min, max]` ranges.
 * Exported so B1b/B12's `engine/input/config.ts` parity test can assert equality.
 */
export const PALM_KEY_RANGES = {
  'palm.contactSizePt': { defaultValue: 88, min: 64, max: 112 },
  'palm.penLockoutMs': { defaultValue: 300, min: 100, max: 600 },
  'palm.grazingMs': { defaultValue: 50, min: 0, max: 120 },
  'palm.penArrivalMs': { defaultValue: 750, min: 300, max: 1500 },
  'palm.cancelShortMs': { defaultValue: 80, min: 40, max: 200 },
  'palm.cornerPt': { defaultValue: 48, min: 24, max: 96 },
  'palm.edgeGuardPt': { defaultValue: 24, min: 16, max: 32 },
  'palm.handoverMs': { defaultValue: 250, min: 150, max: 400 },
} as const satisfies Readonly<Record<string, NumericRangeSpec>>;

export const DEVICE_KEY_SPECS = {
  oneFingerMode: enumSpec(['scroll', 'draw', 'nothing'] as const, 'scroll'),
  'palm.contactSizePt': clampedNumberSpec(
    PALM_KEY_RANGES['palm.contactSizePt'].defaultValue,
    PALM_KEY_RANGES['palm.contactSizePt'].min,
    PALM_KEY_RANGES['palm.contactSizePt'].max,
  ),
  'palm.penLockoutMs': clampedNumberSpec(
    PALM_KEY_RANGES['palm.penLockoutMs'].defaultValue,
    PALM_KEY_RANGES['palm.penLockoutMs'].min,
    PALM_KEY_RANGES['palm.penLockoutMs'].max,
  ),
  'palm.grazingMs': clampedNumberSpec(
    PALM_KEY_RANGES['palm.grazingMs'].defaultValue,
    PALM_KEY_RANGES['palm.grazingMs'].min,
    PALM_KEY_RANGES['palm.grazingMs'].max,
  ),
  'palm.penArrivalMs': clampedNumberSpec(
    PALM_KEY_RANGES['palm.penArrivalMs'].defaultValue,
    PALM_KEY_RANGES['palm.penArrivalMs'].min,
    PALM_KEY_RANGES['palm.penArrivalMs'].max,
  ),
  'palm.cancelShortMs': clampedNumberSpec(
    PALM_KEY_RANGES['palm.cancelShortMs'].defaultValue,
    PALM_KEY_RANGES['palm.cancelShortMs'].min,
    PALM_KEY_RANGES['palm.cancelShortMs'].max,
  ),
  'palm.cornerPt': clampedNumberSpec(
    PALM_KEY_RANGES['palm.cornerPt'].defaultValue,
    PALM_KEY_RANGES['palm.cornerPt'].min,
    PALM_KEY_RANGES['palm.cornerPt'].max,
  ),
  'palm.edgeGuardPt': clampedNumberSpec(
    PALM_KEY_RANGES['palm.edgeGuardPt'].defaultValue,
    PALM_KEY_RANGES['palm.edgeGuardPt'].min,
    PALM_KEY_RANGES['palm.edgeGuardPt'].max,
  ),
  'palm.handoverMs': clampedNumberSpec(
    PALM_KEY_RANGES['palm.handoverMs'].defaultValue,
    PALM_KEY_RANGES['palm.handoverMs'].min,
    PALM_KEY_RANGES['palm.handoverMs'].max,
  ),
  hoverPreview: booleanSpec(true),
  edgeProtection: enumSpec(['none', 'bottom', 'all'] as const, 'bottom'),
  handedness: enumSpec(['left', 'right'] as const, 'right'),
  penSeen: booleanSpec(false),

  // --- Per-task owner blocks (add keys only inside your task's block; _build-common.md) ---
  // region B1b
  'editor.lastView': { defaultValue: {}, parse: parseLastView },
  // endregion B1b
  // region B3
  'tools.state': {
    defaultValue: undefined as ToolsState | undefined,
    parse(raw: unknown): ToolsState | undefined {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
      const r = raw as Record<string, unknown>;
      if (
        typeof r.activeId !== 'string' ||
        typeof r.penType !== 'string' ||
        typeof r.styles !== 'object' ||
        r.styles === null
      ) {
        return undefined;
      }
      return raw as ToolsState;
    },
  },
  'toolbar.puckCorner': enumSpec(
    ['auto', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const,
    'auto',
  ),
  // endregion B3
  // region B3s
  'selection.lassoFilters': {
    defaultValue: { handwriting: true, typedText: true, images: true },
    parse(raw: unknown): { handwriting: boolean; typedText: boolean; images: boolean } {
      const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const flag = (v: unknown): boolean => (typeof v === 'boolean' ? v : true);
      return {
        handwriting: flag(o.handwriting),
        typedText: flag(o.typedText),
        images: flag(o.images),
      };
    },
  },
  // endregion B3s
  // region B4
  'pages.navigatorTab': enumSpec(['pages', 'outlines', 'bookmarks'] as const, 'pages'),
  'pages.customTemplates': (() => {
    interface CustomTemplateDeviceRecord {
      readonly id: string;
      readonly name: string;
      readonly blob: string;
      readonly mime: string;
      readonly bytes: number;
      readonly sourceKind: 'image' | 'pdf';
      readonly naturalSize: { readonly w: number; readonly h: number };
      readonly createdAt: number;
    }
    const HEX64_RE = /^[0-9a-f]{64}$/i;
    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const spec: DeviceKeySpec<readonly CustomTemplateDeviceRecord[]> = {
      defaultValue: [],
      parse(raw: unknown): readonly CustomTemplateDeviceRecord[] {
        if (!Array.isArray(raw)) return [];
        const out: CustomTemplateDeviceRecord[] = [];
        const seen = new Set<string>();
        for (const entry of raw as unknown[]) {
          if (typeof entry !== 'object' || entry === null) continue;
          const r = entry as Record<string, unknown>;
          const ns = r.naturalSize as Record<string, unknown> | null | undefined;
          if (
            typeof r.id !== 'string' ||
            !r.id ||
            seen.has(r.id) ||
            typeof r.name !== 'string' ||
            typeof r.blob !== 'string' ||
            !HEX64_RE.test(r.blob) ||
            typeof r.mime !== 'string' ||
            !fin(r.bytes) ||
            r.bytes < 0 ||
            (r.sourceKind !== 'image' && r.sourceKind !== 'pdf') ||
            !fin(r.createdAt) ||
            typeof ns !== 'object' ||
            ns === null ||
            !fin(ns.w) ||
            ns.w <= 0 ||
            !fin(ns.h) ||
            ns.h <= 0
          ) {
            continue;
          }
          seen.add(r.id);
          out.push({
            id: r.id,
            name: r.name,
            blob: r.blob,
            mime: r.mime,
            bytes: r.bytes,
            sourceKind: r.sourceKind,
            naturalSize: { w: ns.w, h: ns.h },
            createdAt: r.createdAt,
          });
        }
        return out;
      },
    };
    return spec;
  })(),
  // endregion B4
  // region B5
  // B5: none yet
  // endregion B5
  // region B8
  'audio.playbackRate': {
    defaultValue: 1,
    parse(raw: unknown): 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2 {
      return raw === 0.5 || raw === 0.75 || raw === 1 || raw === 1.25 || raw === 1.5 || raw === 2
        ? raw
        : 1;
    },
  },
  // endregion B8
  // region B9
  'library.view': enumSpec(['grid', 'list'], 'grid'),
  'library.sort': {
    defaultValue: { by: 'edited', dir: 'desc' },
    parse(raw: unknown): { by: 'edited' | 'created' | 'title'; dir: 'asc' | 'desc' } {
      if (
        typeof raw === 'object' &&
        raw !== null &&
        'by' in raw &&
        'dir' in raw &&
        isOneOf(['edited', 'created', 'title'], raw.by) &&
        isOneOf(['asc', 'desc'], raw.dir)
      ) {
        return { by: raw.by, dir: raw.dir };
      }
      return { by: 'edited', dir: 'desc' };
    },
  },
  'library.sidebarCollapsed': booleanSpec(false),
  'library.recents': {
    defaultValue: [],
    parse(raw: unknown): readonly { notebookId: string; openedAt: number }[] {
      if (!Array.isArray(raw)) return [];
      const recents = new Map<string, number>();
      for (const entry of raw as unknown[]) {
        if (
          typeof entry !== 'object' ||
          entry === null ||
          !('notebookId' in entry) ||
          typeof entry.notebookId !== 'string' ||
          !('openedAt' in entry) ||
          typeof entry.openedAt !== 'number' ||
          !Number.isFinite(entry.openedAt)
        )
          continue;
        recents.set(entry.notebookId, Math.max(recents.get(entry.notebookId) ?? 0, entry.openedAt));
      }
      return [...recents]
        .map(([notebookId, openedAt]) => ({ notebookId, openedAt }))
        .sort((a, b) => b.openedAt - a.openedAt)
        .slice(0, 50);
    },
  },
  'library.recoveredDismissed': {
    defaultValue: [],
    parse(raw: unknown): readonly string[] {
      return Array.isArray(raw)
        ? [...new Set(raw.filter((id): id is string => typeof id === 'string'))]
        : [];
    },
  },
  // endregion B9
  // region B10
  // B10: the installed handwriting model (`null` until a verified download finishes; SRCH-2, ADR-0005 §6).
  'recognition.model': (() => {
    interface RecognitionModelDeviceRecord {
      readonly id: string;
      readonly revision: string;
      readonly bytes: number;
      readonly installedAt: number;
    }
    const spec: DeviceKeySpec<RecognitionModelDeviceRecord | null> = {
      defaultValue: null,
      parse(raw: unknown): RecognitionModelDeviceRecord | null {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
        const r = raw as Record<string, unknown>;
        if (
          typeof r.id !== 'string' ||
          r.id.length === 0 ||
          typeof r.revision !== 'string' ||
          r.revision.length === 0 ||
          typeof r.bytes !== 'number' ||
          !Number.isFinite(r.bytes) ||
          r.bytes < 0 ||
          typeof r.installedAt !== 'number' ||
          !Number.isFinite(r.installedAt)
        ) {
          return null;
        }
        return { id: r.id, revision: r.revision, bytes: r.bytes, installedAt: r.installedAt };
      },
    };
    return spec;
  })(),
  // endregion B10
  // region B12
  // B12: palm.fingerDrawTipShown (false), diagnostics.hud (false)
  'palm.fingerDrawTipShown': booleanSpec(false),
  'diagnostics.hud': booleanSpec(false),
  // endregion B12
  // region Q1
  // Q1: diagnostics.prediction (true; the Stroke prediction switch under the HUD switch, read only while the HUD shows)
  'diagnostics.prediction': booleanSpec(true),
  // endregion Q1
  // region B13
  // B13: settings / onboarding device-only state
  'appearance.theme': enumSpec(['system', 'light', 'dark'] as const, 'system'),
  'appearance.reduceTransparency': booleanSpec(false),
  'tips.enabled': booleanSpec(true),
  ...(() => {
    const list: DeviceKeySpec<readonly string[]> = {
      defaultValue: [],
      parse: (raw: unknown): readonly string[] =>
        Array.isArray(raw)
          ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))]
          : [],
    };
    return {
      'tips.shown': list,
      'onboarding.progress': list,
      'onboarding.completed': booleanSpec(false),
      'onboarding.welcomeCopies': list,
    };
  })(),
  // endregion B13
  // region B14
  'pwa.installDismissed': booleanSpec(false),
  'pwa.installRemindAfter': {
    defaultValue: null as number | null,
    parse(raw: unknown): number | null {
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    },
  },
  // endregion B14
  // region B3x
  // B3x: tape.lassoFilter, zoomBox.magnification, zoomBox.autoAdvance
  'tape.lassoFilter': booleanSpec(true),
  'zoomBox.magnification': clampedNumberSpec(2.5, 1.5, 4),
  'zoomBox.autoAdvance': booleanSpec(true),
  // endregion B3x
  // region B7
  // B7: PDF / export device-only state
  // 'pdf.pendingImports': the PDF import journal (fix round 1, B7-review #1). The journal itself
  // (src/features/pdf/pendingImports.ts) validates the rows, so the library entry carries only this
  // array check; the frozen default makes `set([])` delete the row.
  ...(() => {
    const none: readonly unknown[] = Object.freeze([]);
    return {
      'pdf.pendingImports': {
        defaultValue: none,
        parse: (raw: unknown): readonly unknown[] =>
          Array.isArray(raw) && raw.length > 0 ? (raw as readonly unknown[]) : none,
      },
    };
  })(),
  // endregion B7
  // region C4
  // C4: selection.smartGuides (boolean, default true)
  'selection.smartGuides': booleanSpec(true),
  // endregion C4
} as const satisfies Readonly<Record<string, DeviceKeySpec<unknown>>>;

export type DeviceSettingKey = keyof typeof DEVICE_KEY_SPECS;

export type DeviceSettingValueMap = {
  readonly [K in DeviceSettingKey]: ReturnType<(typeof DEVICE_KEY_SPECS)[K]['parse']>;
};

export type DeviceSettingValue<K extends DeviceSettingKey> = DeviceSettingValueMap[K];
