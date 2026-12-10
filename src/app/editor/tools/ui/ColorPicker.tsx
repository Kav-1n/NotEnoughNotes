/**
 * Ink Color Picker (INK-4; components.md §1.4; 03-tool-options §2.1 & §2.2; B3 items 9 & 10).
 *
 * - Pen mode: Curated (12) / Color-blind safe (8, never labelled Okabe-Ito) / Custom (saved + OKLCH + hex + pipette).
 * - Highlighter mode: Curated (6) / Custom.
 * - Previews go through B1a `resolvePenInk`, `adaptCustomInk`, `resolveHighlighterInk`; stored hex never changes.
 * - Custom colours are written ONLY via `prefs.setPaletteColor` / `prefs.deletePaletteColor`.
 */
import { useLayoutEffect, useRef, useState, type JSX, type PointerEvent } from 'react';
import {
  DEFAULT_DARK_PAPER,
  HIGHLIGHTER_PALETTE,
  OKABE_ITO_PALETTE,
  PEN_PALETTE,
  oklchToHexClamped,
  relativeLuminance,
  resolveHighlighterInk,
  resolvePenInk,
  srgbToOklch,
} from '@/ink';
import { normalizeHex8 } from '@/engine/tools/prefs';
import type { PaletteSwatch } from '@/model';
import { Button, ColorSwatch, IconButton, SegmentedControl, Slider } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './ToolsUi.module.css';

type ColorTab = 'curated' | 'cbSafe' | 'custom';

const PEN_COLOR_KEYS = {
  obsidian: 'color.obsidian',
  graphite: 'color.graphite',
  lavender: 'color.lavender',
  indigo: 'color.indigo',
  cobalt: 'color.cobalt',
  teal: 'color.teal',
  forest: 'color.forest',
  ochre: 'color.ochre',
  sienna: 'color.sienna',
  crimson: 'color.crimson',
  plum: 'color.plum',
  espresso: 'color.espresso',
} as const;

const CB_COLOR_KEYS = {
  black: 'color.black',
  orange: 'color.orange',
  skyBlue: 'color.skyBlue',
  bluishGreen: 'color.bluishGreen',
  yellow: 'color.yellow',
  blue: 'color.blue',
  vermilion: 'color.vermilion',
  reddishPurple: 'color.reddishPurple',
} as const;

const HIGHLIGHTER_COLOR_KEYS = {
  yellow: 'color.highlighterYellow',
  lavender: 'color.highlighterLavender',
  mint: 'color.mint',
  sky: 'color.sky',
  peach: 'color.peach',
  rose: 'color.rose',
} as const;

function stripOkabePrefix(name: string): string {
  return name.startsWith('OI ') ? name.slice(3) : name;
}

const SQUARE_BOTTOM_L = 0.15;
const SQUARE_TOP_LEFT_L = 0.93;
const SQUARE_TOP_RIGHT_L = 0.65;
const SQUARE_TOP_RIGHT_C = 0.24;

interface RgbTuple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

interface SquareStops {
  readonly bottomHex: string;
  readonly topLeftHex: string;
  readonly topRightHex: string;
}

function hex6ToRgb(hex6: string): RgbTuple {
  return {
    r: Number.parseInt(hex6.slice(1, 3), 16) || 0,
    g: Number.parseInt(hex6.slice(3, 5), 16) || 0,
    b: Number.parseInt(hex6.slice(5, 7), 16) || 0,
  };
}

function rgbToHex6(r: number, g: number, b: number): string {
  const clampByte = (n: number): string =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${clampByte(r)}${clampByte(g)}${clampByte(b)}`;
}

function getSquareStops(hue: number): SquareStops {
  return {
    bottomHex: oklchToHexClamped(SQUARE_BOTTOM_L, 0, hue),
    topLeftHex: oklchToHexClamped(SQUARE_TOP_LEFT_L, 0, hue),
    topRightHex: oklchToHexClamped(SQUARE_TOP_RIGHT_L, SQUARE_TOP_RIGHT_C, hue),
  };
}

/**
 * Sample the exact sRGB colour composited by `.colorSquare`'s two stacked CSS linear gradients:
 *   top layer:    linear-gradient(to top, bottomHex, transparent)
 *   bottom layer: linear-gradient(to right, topLeftHex, topRightHex)
 * In premultiplied sRGB source-over: C(u, v) = (1 - v) * B + v * ((1 - u) * TL + u * TR).
 */
function sampleColorSquare(u: number, v: number, stops: SquareStops): string {
  const b = hex6ToRgb(stops.bottomHex);
  const tl = hex6ToRgb(stops.topLeftHex);
  const tr = hex6ToRgb(stops.topRightHex);
  const baseR = (1 - u) * tl.r + u * tr.r;
  const baseG = (1 - u) * tl.g + u * tr.g;
  const baseB = (1 - u) * tl.b + u * tr.b;
  return rgbToHex6((1 - v) * b.r + v * baseR, (1 - v) * b.g + v * baseG, (1 - v) * b.b + v * baseB);
}

/**
 * Invert `sampleColorSquare` via 2×2 linear least-squares on `C - B = p * (TL - B) + q * (TR - B)`
 * where `p = v * (1 - u)` and `q = v * u`, returning clamped `(u, v) ∈ [0, 1]²`.
 */
function projectHexToSquare(hex6: string, stops: SquareStops): { u: number; v: number } {
  const c = hex6ToRgb(hex6);
  const b = hex6ToRgb(stops.bottomHex);
  const tl = hex6ToRgb(stops.topLeftHex);
  const tr = hex6ToRgb(stops.topRightHex);

  const d1r = tl.r - b.r;
  const d1g = tl.g - b.g;
  const d1b = tl.b - b.b;
  const d2r = tr.r - b.r;
  const d2g = tr.g - b.g;
  const d2b = tr.b - b.b;
  const dr = c.r - b.r;
  const dg = c.g - b.g;
  const db = c.b - b.b;

  const a11 = d1r * d1r + d1g * d1g + d1b * d1b;
  const a12 = d1r * d2r + d1g * d2g + d1b * d2b;
  const a22 = d2r * d2r + d2g * d2g + d2b * d2b;
  const b1 = d1r * dr + d1g * dg + d1b * db;
  const b2 = d2r * dr + d2g * dg + d2b * db;
  const det = a11 * a22 - a12 * a12;

  let p: number;
  let q: number;
  if (det > 1e-6) {
    p = (a22 * b1 - a12 * b2) / det;
    q = (a11 * b2 - a12 * b1) / det;
  } else {
    p = a11 > 1e-6 ? b1 / a11 : 0;
    q = 0;
  }

  const rawSum = p + q;
  const v = Math.min(1, Math.max(0, rawSum));
  const u = rawSum > 1e-4 ? Math.min(1, Math.max(0, q / rawSum)) : 0;
  return { u, v };
}

function checkToneFor(hex6: string): 'light' | 'dark' {
  return relativeLuminance(hex6) > 0.35 ? 'dark' : 'light';
}

export interface ColorPickerProps {
  readonly mode: 'pen' | 'highlighter';
  /** Stored canonical light-paper hex (`#RRGGBBAA`). */
  readonly value: string;
  readonly customColors: readonly PaletteSwatch[];
  readonly onChange: (hex8: string) => void;
  readonly onAddCustomColor: (hex6: string) => void;
  readonly onDeleteCustomColor: (id: string) => void;
  readonly onStartPipette?: () => void;
  readonly compact?: boolean;
}

export function ColorPicker({
  mode,
  value,
  customColors,
  onChange,
  onAddCustomColor,
  onDeleteCustomColor,
  onStartPipette,
  compact = false,
}: ColorPickerProps): JSX.Element {
  const [tab, setTab] = useState<ColorTab>('curated');
  const currentHex6 = value.slice(0, 7).toUpperCase();
  const [hexDraft, setHexDraft] = useState(currentHex6);

  const [pickerPos, setPickerPos] = useState<{ hue: number; u: number; v: number }>(() => {
    const [, initC, initH] = srgbToOklch(currentHex6);
    const initialHue = Number.isFinite(initH) && initC > 0.002 ? initH : 260;
    const pos = projectHexToSquare(currentHex6, getSquareStops(initialHue));
    return { hue: initialHue, u: pos.u, v: pos.v };
  });
  const lastSquareHex6Ref = useRef<string | null>(currentHex6);

  useLayoutEffect(() => {
    if (lastSquareHex6Ref.current === currentHex6) return;
    lastSquareHex6Ref.current = null;
    const [, nextC, rawH] = srgbToOklch(currentHex6);
    setPickerPos((prev) => {
      const nextHue = Number.isFinite(rawH) && nextC > 0.002 ? rawH : prev.hue;
      const pos = projectHexToSquare(currentHex6, getSquareStops(nextHue));
      return { hue: nextHue, u: pos.u, v: pos.v };
    });
    setHexDraft((draft) => {
      const trimmed = draft.trim().toUpperCase();
      return trimmed === currentHex6 || trimmed === value.toUpperCase() ? draft : currentHex6;
    });
  }, [currentHex6, value]);

  const { hue } = pickerPos;
  const squarePos = { u: pickerPos.u, v: pickerPos.v };
  const squareStops = getSquareStops(hue);

  const lightPreview =
    mode === 'highlighter'
      ? resolveHighlighterInk(value, 'light')
      : resolvePenInk(value, 'light', DEFAULT_DARK_PAPER);
  const darkPreview =
    mode === 'highlighter'
      ? resolveHighlighterInk(value, 'dark')
      : resolvePenInk(value, 'dark', DEFAULT_DARK_PAPER);

  const selectHex6 = (hex6: string, fromSquare = false): void => {
    const existingAlpha = value.length === 9 ? value.slice(7, 9).toUpperCase() : 'FF';
    const norm = normalizeHex8(`${hex6.slice(0, 7).toUpperCase()}${existingAlpha}`, value);
    lastSquareHex6Ref.current = fromSquare ? norm.slice(0, 7) : null;
    setHexDraft(norm.slice(0, 7));
    onChange(norm);
  };

  const applySquare = (nextU: number, nextV: number, nextH: number): void => {
    setPickerPos({ hue: nextH, u: nextU, v: nextV });
    const hex6 = sampleColorSquare(nextU, nextV, getSquareStops(nextH));
    selectHex6(hex6, true);
  };

  const handleSquarePointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    handleSquarePointer(e);
  };

  const handleSquarePointer = (e: PointerEvent<HTMLDivElement>): void => {
    const captured =
      typeof e.currentTarget.hasPointerCapture === 'function' &&
      e.currentTarget.hasPointerCapture(e.pointerId);
    if (e.buttons === 0 && e.type === 'pointermove' && !captured) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const u = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
    applySquare(u, v, hue);
  };

  if (compact) {
    return (
      <div
        className={styles.swatchRowCompact}
        role="radiogroup"
        aria-label={t('editor.colorPalette')}
      >
        {PEN_PALETTE.slice(0, 6).map((sw) => {
          const selected = sw.light.toUpperCase() === currentHex6;
          const key = PEN_COLOR_KEYS[sw.id as keyof typeof PEN_COLOR_KEYS] as
            (typeof PEN_COLOR_KEYS)[keyof typeof PEN_COLOR_KEYS] | undefined;
          return (
            <ColorSwatch
              key={sw.id}
              color={sw.light}
              label={key ? t(key) : sw.id}
              selected={selected}
              checkTone={checkToneFor(sw.light)}
              roleMode="radio"
              onSelect={() => {
                selectHex6(sw.light);
              }}
            />
          );
        })}
      </div>
    );
  }

  const tabOptions =
    mode === 'highlighter'
      ? [
          { value: 'curated' as const, label: t('toolOptions.curatedColors') },
          { value: 'custom' as const, label: t('toolOptions.customColor') },
        ]
      : [
          { value: 'curated' as const, label: t('toolOptions.curatedColors') },
          { value: 'cbSafe' as const, label: t('toolOptions.colorBlindSafe') },
          { value: 'custom' as const, label: t('toolOptions.customColor') },
        ];

  return (
    <div className={styles.section}>
      <SegmentedControl
        options={tabOptions}
        value={tab}
        onChange={setTab}
        label={t('editor.colorPalette')}
        roleMode="tablist"
        className={styles.colorTabStrip ?? ''}
      />

      {tab === 'curated' && mode === 'pen' && (
        <div role="tabpanel" aria-label={t('toolOptions.curatedColors')}>
          <div
            className={styles.swatchGrid}
            role="radiogroup"
            aria-label={t('toolOptions.curatedColors')}
          >
            {PEN_PALETTE.map((sw) => {
              const selected = sw.light.toUpperCase() === currentHex6;
              const key = PEN_COLOR_KEYS[sw.id as keyof typeof PEN_COLOR_KEYS] as
                (typeof PEN_COLOR_KEYS)[keyof typeof PEN_COLOR_KEYS] | undefined;
              return (
                <ColorSwatch
                  key={sw.id}
                  color={sw.light}
                  label={key ? t(key) : sw.id}
                  selected={selected}
                  checkTone={checkToneFor(sw.light)}
                  roleMode="radio"
                  onSelect={() => {
                    selectHex6(sw.light);
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {tab === 'curated' && mode === 'highlighter' && (
        <div role="tabpanel" aria-label={t('toolOptions.curatedColors')}>
          <div
            className={styles.swatchGrid}
            role="radiogroup"
            aria-label={t('toolOptions.curatedColors')}
          >
            {HIGHLIGHTER_PALETTE.map((sw) => {
              const selected = sw.light.toUpperCase() === currentHex6;
              const key = HIGHLIGHTER_COLOR_KEYS[sw.id as keyof typeof HIGHLIGHTER_COLOR_KEYS] as
                (typeof HIGHLIGHTER_COLOR_KEYS)[keyof typeof HIGHLIGHTER_COLOR_KEYS] | undefined;
              return (
                <ColorSwatch
                  key={sw.id}
                  color={sw.light}
                  label={key ? t(key) : sw.id}
                  selected={selected}
                  checkTone={checkToneFor(sw.light)}
                  roleMode="radio"
                  onSelect={() => {
                    selectHex6(sw.light);
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {tab === 'cbSafe' && mode === 'pen' && (
        <div role="tabpanel" aria-label={t('toolOptions.colorBlindSafe')}>
          <div
            className={styles.swatchGrid}
            role="radiogroup"
            aria-label={t('toolOptions.colorBlindSafe')}
          >
            {OKABE_ITO_PALETTE.map((sw) => {
              const selected = sw.light.toUpperCase() === currentHex6;
              const key = CB_COLOR_KEYS[sw.id as keyof typeof CB_COLOR_KEYS] as
                (typeof CB_COLOR_KEYS)[keyof typeof CB_COLOR_KEYS] | undefined;
              const label = key ? stripOkabePrefix(t(key)) : sw.id;
              return (
                <ColorSwatch
                  key={sw.id}
                  color={sw.light}
                  label={label}
                  selected={selected}
                  checkTone={checkToneFor(sw.light)}
                  roleMode="radio"
                  onSelect={() => {
                    selectHex6(sw.light);
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {tab === 'custom' && (
        <div
          role="tabpanel"
          aria-label={t('toolOptions.customColor')}
          className={styles.customControls}
        >
          {customColors.length > 0 && (
            <div
              className={styles.swatchRowCompact}
              role="radiogroup"
              aria-label={t('toolOptions.customColor')}
            >
              {customColors.map((sw) => {
                const swHex6 = sw.hex.slice(0, 7).toUpperCase();
                return (
                  <ColorSwatch
                    key={sw.id}
                    color={swHex6}
                    label={`${t('toolOptions.customColor')} ${swHex6}`}
                    selected={swHex6 === currentHex6}
                    checkTone={checkToneFor(swHex6)}
                    roleMode="radio"
                    onSelect={() => {
                      selectHex6(swHex6);
                    }}
                  />
                );
              })}
            </div>
          )}

          <div
            className={styles.colorSquare}
            role="group"
            aria-label={t('toolOptions.colorSquare')}
            style={{
              background: `linear-gradient(to top, ${squareStops.bottomHex}, transparent), linear-gradient(to right, ${squareStops.topLeftHex}, ${squareStops.topRightHex})`,
            }}
            onPointerDown={handleSquarePointerDown}
            onPointerMove={handleSquarePointer}
          >
            <span
              className={styles.colorSquareThumb}
              style={{
                left: `${String(Math.min(100, Math.max(0, squarePos.u * 100)))}%`,
                top: `${String(Math.min(100, Math.max(0, (1 - squarePos.v) * 100)))}%`,
                background: currentHex6,
              }}
            />
          </div>

          <Slider
            label={t('toolOptions.colorHue')}
            min={0}
            max={360}
            step={1}
            value={Math.round(hue)}
            displayValue={`${String(Math.round(hue))}°`}
            onChange={(h) => {
              applySquare(squarePos.u, squarePos.v, h);
            }}
          />

          <div className={styles.hexRow}>
            <input
              type="text"
              className={styles.hexInput}
              aria-label={t('toolOptions.hexLabel')}
              value={hexDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setHexDraft(raw);
                const trimmed = raw.trim().toUpperCase();
                if (/^#[0-9A-F]{6}$/.test(trimmed)) {
                  const existingAlpha = value.length === 9 ? value.slice(7, 9).toUpperCase() : 'FF';
                  lastSquareHex6Ref.current = null;
                  onChange(`${trimmed}${existingAlpha}`);
                } else if (/^#[0-9A-F]{8}$/.test(trimmed)) {
                  lastSquareHex6Ref.current = null;
                  onChange(trimmed);
                }
              }}
            />
            {onStartPipette && (
              <IconButton
                icon="pipette"
                label={t('toolOptions.pipette')}
                onClick={onStartPipette}
              />
            )}
            <Button
              variant="secondary"
              className={styles.hexSaveBtn}
              onClick={() => {
                onAddCustomColor(currentHex6);
              }}
            >
              {t('toolOptions.addCustomColor')}
            </Button>
          </div>

          {customColors.length > 0 &&
            (() => {
              const savedMatch = customColors.find(
                (sw) => sw.hex.slice(0, 7).toUpperCase() === currentHex6,
              );
              return (
                <div className={styles.rowBetween}>
                  <span className={styles.caption}>{t('toolOptions.customColor')}</span>
                  <Button
                    variant="ghost"
                    disabled={savedMatch === undefined}
                    onClick={() => {
                      if (savedMatch) onDeleteCustomColor(savedMatch.id);
                    }}
                  >
                    {t('common.delete')}
                  </Button>
                </div>
              );
            })()}
        </div>
      )}

      <div
        className={styles.previewChip}
        role="group"
        aria-label={t('toolOptions.adaptivePreview')}
      >
        <div className={styles.previewHalfLight}>
          <span
            className={styles.previewDot}
            style={{ background: lightPreview.slice(0, 7) }}
            aria-hidden="true"
          />
          <span>{t('toolOptions.previewLight')}</span>
        </div>
        <div className={styles.previewHalfDark}>
          <span
            className={styles.previewDot}
            style={{ background: darkPreview.slice(0, 7) }}
            aria-hidden="true"
          />
          <span>{t('toolOptions.previewDark')}</span>
        </div>
      </div>
    </div>
  );
}
