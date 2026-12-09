/**
 * Ink Color Picker (INK-4; components.md §1.4; 03-tool-options §2.1 & §2.2; B3 items 9 & 10).
 *
 * - Pen mode: Curated (12) / Color-blind safe (8, never labelled Okabe-Ito) / Custom (saved + OKLCH + hex + pipette).
 * - Highlighter mode: Curated (6) / Custom.
 * - Previews go through B1a `resolvePenInk`, `adaptCustomInk`, `resolveHighlighterInk`; stored hex never changes.
 * - Custom colours are written ONLY via `prefs.setPaletteColor` / `prefs.deletePaletteColor`.
 */
import { useState, type JSX, type PointerEvent } from 'react';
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

  const [initL, initC, initH] = srgbToOklch(currentHex6);
  const [hue, setHue] = useState<number>(() => (Number.isFinite(initH) ? initH : 260));
  const [lightness, setLightness] = useState<number>(() => initL);
  const [chroma, setChroma] = useState<number>(() => initC);

  const lightPreview =
    mode === 'highlighter'
      ? resolveHighlighterInk(value, 'light')
      : resolvePenInk(value, 'light', DEFAULT_DARK_PAPER);
  const darkPreview =
    mode === 'highlighter'
      ? resolveHighlighterInk(value, 'dark')
      : resolvePenInk(value, 'dark', DEFAULT_DARK_PAPER);

  const selectHex6 = (hex6: string): void => {
    const existingAlpha = value.length === 9 ? value.slice(7, 9).toUpperCase() : 'FF';
    const norm = normalizeHex8(`${hex6.slice(0, 7).toUpperCase()}${existingAlpha}`, value);
    setHexDraft(norm.slice(0, 7));
    onChange(norm);
  };

  const applyOklch = (nextL: number, nextC: number, nextH: number): void => {
    setLightness(nextL);
    setChroma(nextC);
    setHue(nextH);
    const hex6 = oklchToHexClamped(nextL, nextC, nextH);
    selectHex6(hex6);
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
    applyOklch(0.15 + v * 0.78, u * 0.28, hue);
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
              background: `linear-gradient(to top, ${oklchToHexClamped(0.15, 0, hue)}, transparent), linear-gradient(to right, ${oklchToHexClamped(0.93, 0, hue)}, ${oklchToHexClamped(0.65, 0.24, hue)})`,
            }}
            onPointerDown={handleSquarePointerDown}
            onPointerMove={handleSquarePointer}
          >
            <span
              className={styles.colorSquareThumb}
              style={{
                left: `${String(Math.min(100, Math.max(0, (chroma / 0.28) * 100)))}%`,
                top: `${String(Math.min(100, Math.max(0, (1 - (lightness - 0.15) / 0.78) * 100)))}%`,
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
              applyOklch(lightness, chroma, h);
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
                  onChange(`${trimmed}${existingAlpha}`);
                } else if (/^#[0-9A-F]{8}$/.test(trimmed)) {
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
