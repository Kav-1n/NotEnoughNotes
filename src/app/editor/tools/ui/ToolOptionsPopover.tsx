/**
 * Tool Options Popover (03-tool-options §1–§2.5, §4; B3 items 10, 11).
 *
 * Composes U1 `Popover` (which auto-switches to bottom `Sheet` at compact < 507 pt with Done).
 * Panels for non-B3 tools (lasso, text) render through `<Slot name="editor.toolOptionsPanel" />`.
 */
import { useState, type JSX } from 'react';
import {
  DEFAULT_ERASER_OPTIONS,
  DEFAULT_PEN_STYLE,
  DEFAULT_TOOL_LOCKS,
  DEFAULT_TOOLS_STATE,
  ERASER_QUICK_SIZES,
  ERASER_SIZE_RANGE,
  HIGHLIGHTER_QUICK_WIDTHS,
  HIGHLIGHTER_WIDTH_RANGE,
  PEN_QUICK_WIDTHS,
  PEN_WIDTH_RANGE,
  TOOL_ID_TO_CODE,
  isPenToolId,
  type EraserMode,
  type PenToolId,
  type StoredPreset,
} from '@/engine/tools/prefs';
import type { ToolSettingsSnapshot } from '@/engine/types';
import { orderBetween, type PaletteSwatch } from '@/model';
import { Slot } from '@/app/slots';
import { Icon } from '@/ui/icons';
import { Popover, type AnchorRect, type WritingHand } from '@/ui/overlays';
import { Button, IconButton, SegmentedControl, Slider, Switch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { LazyColorPicker } from './LazyColorPicker';
import styles from './ToolsUi.module.css';
import { WidthPicker } from './WidthPicker';
// region C6
import { lineStyleOf, type LineStyle } from '@/ink';
import { LineStyleRow, presetLineStyle } from './LineStyleRow';
// endregion C6

export interface ToolOptionsPopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly toolId: string;
  readonly anchorRect: AnchorRect | null;
  readonly hand: WritingHand;
  readonly compact: boolean;
  readonly snapshot: ToolSettingsSnapshot;
  readonly snapEnabled: boolean;
  readonly onPenTypeChange: (penType: PenToolId) => void;
  readonly onStyleChange: (
    toolId: string,
    patch: {
      readonly color?: string;
      readonly width?: number;
      readonly stabiliser?: number;
      readonly nibAngle?: number | 'auto';
    },
  ) => void;
  readonly onEraserChange: (patch: {
    readonly mode?: EraserMode;
    readonly size?: number;
    readonly highlighterOnly?: boolean;
    readonly autoDeselect?: boolean;
  }) => void;
  readonly onHighlighterStraightChange: (enabled: boolean) => void;
  readonly onShapeHoldSnapChange: (enabled: boolean) => void;
  readonly onShapeAngleLockChange: (enabled: boolean) => void;
  // region C6
  /** Auto-fill closed shapes (03-tool-options §2.5); the switch shows only when this is passed. */
  readonly onShapeAutoFillChange?: (enabled: boolean) => void;
  /** Line style of a dashable pen (C6 item 9); the rows show only when this is passed. */
  readonly onLineStyleChange?: (toolId: PenToolId, lineStyle: LineStyle) => void;
  // endregion C6
  readonly onShapeLockChange?: (locked: boolean) => void;
  readonly onSavePreset: () => void;
  readonly onReorderPreset: (id: string, newOrder: string) => void;
  readonly onDeletePreset: (id: string) => void;
  readonly onAddCustomColor: (hex6: string) => void;
  readonly onDeleteCustomColor: (id: string) => void;
  readonly onStartPipette: () => void;
  readonly onClearPage: () => void;
  readonly canClearPage: boolean;
}

function titleForTool(toolId: string): string {
  if (isPenToolId(toolId) || toolId === 'pen') return t('toolOptions.penTitle');
  if (toolId === 'highlighter') return t('toolOptions.highlighterTitle');
  if (toolId === 'eraser') return t('toolOptions.eraserTitle');
  if (toolId === 'shape') return t('toolOptions.shapesTitle');
  // B3x: tape options title
  if (toolId === 'tape') return t('editor.toolTape');
  return t('editor.toolOptions');
}

export function ToolOptionsPopover({
  open,
  onClose,
  toolId,
  anchorRect,
  hand,
  compact,
  snapshot,
  snapEnabled,
  onPenTypeChange,
  onStyleChange,
  onEraserChange,
  onHighlighterStraightChange,
  onShapeHoldSnapChange,
  onShapeAngleLockChange,
  // region C6
  onShapeAutoFillChange,
  onLineStyleChange,
  // endregion C6
  onShapeLockChange,
  onSavePreset,
  onReorderPreset,
  onDeletePreset,
  onAddCustomColor,
  onDeleteCustomColor,
  onStartPipette,
  onClearPage,
  canClearPage,
}: ToolOptionsPopoverProps): JSX.Element {
  const [managePresetsOpen, setManagePresetsOpen] = useState(false);

  const penType: PenToolId = snapshot.penType ?? 'ballpoint';
  const activePenId: PenToolId = penType;
  const penStyle = snapshot.styles[activePenId] ?? DEFAULT_PEN_STYLE;
  const hlStyle = snapshot.styles.highlighter ?? DEFAULT_PEN_STYLE;
  const eraser = snapshot.eraser ?? DEFAULT_ERASER_OPTIONS;
  const presets: readonly StoredPreset[] = snapshot.presets ?? [];
  const customColors: readonly PaletteSwatch[] = snapshot.customColors ?? [];
  const highlighterStraight =
    snapshot.highlighterStraight ?? DEFAULT_TOOLS_STATE.highlighterStraight;
  const shapeAngleLock = snapshot.shapeAngleLock ?? DEFAULT_TOOLS_STATE.shapeAngleLock;
  const shapeLocked = snapshot.toolLocks?.shape ?? DEFAULT_TOOL_LOCKS.shape;
  // region C6
  const shapeAutoFill = snapshot.shapeAutoFill ?? DEFAULT_TOOLS_STATE.shapeAutoFill;
  const penLineStyle = lineStyleOf({ tool: TOOL_ID_TO_CODE[activePenId] ?? 1, style: penStyle });
  const lineStyleRow = onLineStyleChange ? (
    <LineStyleRow
      penType={activePenId}
      style={penStyle}
      onChange={(lineStyle) => {
        onLineStyleChange(activePenId, lineStyle);
      }}
    />
  ) : null;
  // endregion C6

  const isPen = isPenToolId(toolId) || toolId === 'pen';
  const isHighlighter = toolId === 'highlighter';
  const isEraser = toolId === 'eraser';
  const isShape = toolId === 'shape';

  const movePreset = (index: number, delta: -1 | 1): void => {
    const target = presets[index];
    const swapIdx = index + delta;
    if (!target || swapIdx < 0 || swapIdx >= presets.length) return;
    const before = delta === -1 ? presets[swapIdx - 1]?.order : presets[swapIdx]?.order;
    const after = delta === -1 ? presets[swapIdx]?.order : presets[swapIdx + 1]?.order;
    onReorderPreset(target.id, orderBetween(before, after));
  };

  const penTypeOptions = [
    {
      value: 'ballpoint' as const,
      label: t('editor.toolBallpoint'),
      icon: 'ballpoint-pen' as const,
    },
    { value: 'fountain' as const, label: t('editor.toolFountain'), icon: 'fountain-pen' as const },
    { value: 'fineliner' as const, label: t('editor.toolFineliner'), icon: 'pen-tool' as const },
    // region B3x
    // B3x named exception 2: fourth Pen Type segment (Pencil) goes here.
    { value: 'pencil' as const, label: t('editor.toolPencil'), icon: 'pencil-line' as const },
    // endregion B3x
  ];

  return (
    <Popover
      open={open}
      onClose={onClose}
      title={titleForTool(toolId)}
      anchorRect={anchorRect}
      hand={hand}
      compact={compact}
      showHeader
    >
      <div className={styles.panel}>
        {isPen && (
          <>
            <div className={styles.section}>
              <SegmentedControl<PenToolId>
                label={t('toolOptions.penType')}
                value={penType}
                onChange={onPenTypeChange}
                options={penTypeOptions}
                className={styles.penTypeControl ?? ''}
              />
              {snapshot.usbcPressureSeen && (
                <p className={styles.caption}>{t('toolOptions.usbcPressure')}</p>
              )}
            </div>

            <LazyColorPicker
              mode="pen"
              value={penStyle.color}
              customColors={customColors}
              onChange={(color) => {
                onStyleChange(activePenId, { color });
              }}
              onAddCustomColor={onAddCustomColor}
              onDeleteCustomColor={onDeleteCustomColor}
              onStartPipette={onStartPipette}
            />

            <WidthPicker
              label={t('toolOptions.width')}
              value={penStyle.width}
              min={PEN_WIDTH_RANGE.min}
              max={PEN_WIDTH_RANGE.max}
              step={0.5}
              quickWidths={PEN_QUICK_WIDTHS}
              color={penStyle.color}
              mode="pen"
              // region C6
              lineStyle={penLineStyle}
              // endregion C6
              onChange={(width) => {
                onStyleChange(activePenId, { width });
              }}
            />

            {/* region C6 */}
            {lineStyleRow}
            {/* endregion C6 */}
            <Slider
              label={t('toolOptions.penSmoothing')}
              min={0}
              max={100}
              step={1}
              value={penStyle.stabiliser}
              displayValue={`${String(penStyle.stabiliser)}%`}
              valueText={`${String(penStyle.stabiliser)}%`}
              onChange={(stabiliser) => {
                onStyleChange(activePenId, { stabiliser });
              }}
            />

            {penType === 'fountain' && (
              <div className={styles.section}>
                <div className={styles.rowBetween}>
                  <span className={styles.rowLabel}>{t('toolOptions.nibAuto')}</span>
                  <Switch
                    checked={penStyle.nibAngle === 'auto'}
                    label={t('toolOptions.nibAuto')}
                    onChange={(auto) => {
                      onStyleChange(activePenId, { nibAngle: auto ? 'auto' : 45 });
                    }}
                  />
                </div>
                {penStyle.nibAngle !== 'auto' && (
                  <Slider
                    label={t('toolOptions.nibAngle')}
                    min={0}
                    max={179}
                    step={1}
                    value={Math.round(penStyle.nibAngle)}
                    displayValue={`${String(Math.round(penStyle.nibAngle))}°`}
                    onChange={(angle) => {
                      onStyleChange(activePenId, { nibAngle: angle });
                    }}
                  />
                )}
              </div>
            )}

            <div className={styles.section}>
              <p className={styles.sectionTitle}>{t('toolOptions.favoritePresets')}</p>
              <div className={styles.quickRow}>
                <Button variant="secondary" onClick={onSavePreset}>
                  {t('toolOptions.savePreset')}
                </Button>
                {presets.length > 0 && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setManagePresetsOpen((prev) => !prev);
                    }}
                  >
                    {t('toolOptions.managePresets')}
                  </Button>
                )}
              </div>

              {managePresetsOpen && presets.length > 0 && (
                <div className={styles.section}>
                  {presets.map((preset, idx) => (
                    <div key={preset.id} className={styles.presetRow}>
                      <div className={styles.presetRowMeta}>
                        <span
                          className={styles.previewDot}
                          style={{ background: preset.color.slice(0, 7) }}
                          aria-hidden="true"
                        />
                        <span className={styles.presetRowName}>
                          {preset.name ??
                            `${t('toolOptions.presetLabel', { n: idx + 1 })} · ${preset.width.toFixed(1)} pt`}
                        </span>
                      </div>
                      <IconButton
                        icon="chevron-up"
                        label={t('toolOptions.moveUp')}
                        disabled={idx === 0}
                        onClick={() => {
                          movePreset(idx, -1);
                        }}
                      />
                      <IconButton
                        icon="chevron-down"
                        label={t('toolOptions.moveDown')}
                        disabled={idx === presets.length - 1}
                        onClick={() => {
                          movePreset(idx, 1);
                        }}
                      />
                      <IconButton
                        icon="trash"
                        label={t('toolOptions.presetRemove')}
                        onClick={() => {
                          onDeletePreset(preset.id);
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {isHighlighter && (
          <>
            <p className={styles.caption}>{t('toolOptions.drawsBehindInk')}</p>

            <LazyColorPicker
              mode="highlighter"
              value={hlStyle.color}
              customColors={customColors}
              onChange={(color) => {
                onStyleChange('highlighter', { color });
              }}
              onAddCustomColor={onAddCustomColor}
              onDeleteCustomColor={onDeleteCustomColor}
              onStartPipette={onStartPipette}
            />

            <WidthPicker
              label={t('toolOptions.width')}
              value={hlStyle.width}
              min={HIGHLIGHTER_WIDTH_RANGE.min}
              max={HIGHLIGHTER_WIDTH_RANGE.max}
              step={1}
              quickWidths={HIGHLIGHTER_QUICK_WIDTHS}
              color={hlStyle.color}
              mode="highlighter"
              onChange={(width) => {
                onStyleChange('highlighter', { width });
              }}
            />

            <div className={styles.rowBetween}>
              <span className={styles.rowLabel}>{t('toolOptions.highlighterStraight')}</span>
              <Switch
                checked={highlighterStraight}
                label={t('toolOptions.highlighterStraight')}
                onChange={onHighlighterStraightChange}
              />
            </div>
          </>
        )}

        {isEraser && (
          <>
            <SegmentedControl<EraserMode>
              label={t('toolOptions.eraserTitle')}
              value={eraser.mode}
              onChange={(mode) => {
                onEraserChange({ mode });
              }}
              options={[
                { value: 'stroke', label: t('toolOptions.eraserStroke'), icon: 'stroke-eraser' },
                { value: 'precise', label: t('toolOptions.eraserPrecise'), icon: 'partial-eraser' },
              ]}
            />

            <WidthPicker
              label={t('toolOptions.eraserSize')}
              value={eraser.size}
              min={ERASER_SIZE_RANGE.min}
              max={ERASER_SIZE_RANGE.max}
              step={1}
              quickWidths={ERASER_QUICK_SIZES}
              mode="eraser"
              onChange={(size) => {
                onEraserChange({ size });
              }}
            />

            <div className={styles.rowBetween}>
              <span className={styles.rowLabel}>{t('toolOptions.eraserHighlighterOnly')}</span>
              <Switch
                checked={eraser.highlighterOnly}
                label={t('toolOptions.eraserHighlighterOnly')}
                onChange={(highlighterOnly) => {
                  onEraserChange({ highlighterOnly });
                }}
              />
            </div>

            <div className={styles.rowBetween}>
              <span className={styles.rowLabel}>{t('toolOptions.eraserAutoDeselect')}</span>
              <Switch
                checked={eraser.autoDeselect}
                label={t('toolOptions.eraserAutoDeselect')}
                onChange={(autoDeselect) => {
                  onEraserChange({ autoDeselect });
                }}
              />
            </div>

            <button
              type="button"
              className={styles.dangerBtn}
              disabled={!canClearPage}
              onClick={() => {
                onClose();
                onClearPage();
              }}
            >
              <Icon name="trash" size={16} />
              <span>{t('toolOptions.clearPage')}</span>
            </button>
          </>
        )}

        {isShape && (
          <>
            <div className={styles.rowBetween}>
              <span className={styles.rowLabel}>{t('toolOptions.shapeHoldSnap')}</span>
              <Switch
                checked={snapEnabled}
                label={t('toolOptions.shapeHoldSnap')}
                onChange={onShapeHoldSnapChange}
              />
            </div>
            {/* region C6 */}
            {onShapeAutoFillChange && (
              <div className={styles.rowBetween}>
                <span className={styles.rowLabel}>{t('toolOptions.shapeAutoFill')}</span>
                <Switch
                  checked={shapeAutoFill}
                  label={t('toolOptions.shapeAutoFill')}
                  onChange={onShapeAutoFillChange}
                />
              </div>
            )}
            {/* endregion C6 */}

            <div className={styles.rowBetween}>
              <span className={styles.rowLabel}>{t('toolOptions.shapeAngleLock')}</span>
              <Switch
                checked={shapeAngleLock}
                label={t('toolOptions.shapeAngleLock')}
                onChange={onShapeAngleLockChange}
              />
            </div>

            {onShapeLockChange && (
              <div className={styles.rowBetween}>
                <span className={styles.rowLabel}>{t('editor.toggleToolLock')}</span>
                <Switch
                  checked={shapeLocked}
                  label={t('editor.toggleToolLock')}
                  onChange={onShapeLockChange}
                />
              </div>
            )}

            <LazyColorPicker
              mode="pen"
              compact
              value={penStyle.color}
              customColors={customColors}
              onChange={(color) => {
                onStyleChange(activePenId, { color });
              }}
              onAddCustomColor={onAddCustomColor}
              onDeleteCustomColor={onDeleteCustomColor}
            />

            <WidthPicker
              label={t('toolOptions.width')}
              compact
              value={penStyle.width}
              min={PEN_WIDTH_RANGE.min}
              max={PEN_WIDTH_RANGE.max}
              step={0.5}
              quickWidths={PEN_QUICK_WIDTHS}
              color={penStyle.color}
              mode="pen"
              onChange={(width) => {
                onStyleChange(activePenId, { width });
              }}
            />
            {/* region C6 */}
            {lineStyleRow}
            {/* endregion C6 */}
          </>
        )}

        {!isPen && !isHighlighter && !isEraser && !isShape && (
          <Slot name="editor.toolOptionsPanel" toolId={toolId} close={onClose} />
        )}
      </div>
    </Popover>
  );
}

/** Helper to build a PresetValue from the current active pen/highlighter style. */
export function buildPresetValueFromCurrent(snapshot: ToolSettingsSnapshot, activeToolId: string) {
  const penType = snapshot.penType ?? 'ballpoint';
  const targetId = activeToolId === 'highlighter' ? 'highlighter' : penType;
  const style = snapshot.styles[targetId] ?? DEFAULT_PEN_STYLE;
  const tool = TOOL_ID_TO_CODE[targetId] ?? 1;
  return {
    tool,
    color: style.color,
    width: style.width,
    stabiliser: style.stabiliser,
    ...(targetId === 'fountain' ? { nibAngle: style.nibAngle } : {}),
    // region C6
    ...presetLineStyle(tool, style),
    // endregion C6
  };
}
