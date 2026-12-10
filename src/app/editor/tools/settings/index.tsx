/**
 * B3 Settings exports mounted later by B13 (11-settings.md §2.2, §2.4; B3 item 17).
 *
 * Exports:
 * - `ToolbarPresetsSection`: Default dock, Visible toolbar tools (↑ / ↓ and switches),
 *   Favorite presets (Rename / Reorder / Delete), Focus puck corner, and Radial palette
 *   row group (6 rows with U1 menu of choices + Reset to defaults deleting `radialSlots`).
 * - `HoverPreviewRows`: Apple Pencil hover preview toggle (`device.hoverPreview`).
 * - `WritingHandRows`: Writing hand segmented control (`device.handedness`).
 */
import { useEffect, useReducer, useState, type JSX } from 'react';
import {
  DEFAULT_RADIAL_SLOTS,
  parsePresets,
  parseToolbarPrefs,
  type RadialSlotSpec,
  type ToolbarDock,
} from '@/engine/tools/prefs';
import { orderBetween } from '@/model';
import { useServices } from '@/app/services';
import { ContextMenu, Dialog } from '@/ui/overlays';
import { Button, IconButton, SegmentedControl, Switch, TextField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { TOOL_CLUSTER_SLOTS } from '../toolbarOrder';
type PuckCornerSetting = 'auto' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
import styles from '../ui/ToolsUi.module.css';

const TOOL_SLOT_LABELS = {
  pen: 'editor.toolPen',
  highlighter: 'editor.toolHighlighter',
  eraser: 'editor.toolEraser',
  lasso: 'editor.toolLasso',
  shapes: 'editor.toolShapes',
  text: 'editor.toolText',
  image: 'editor.toolImage',
} as const;

const RADIAL_FALLBACK_LABELS = {
  'tool.select:pen': 'editor.toolPen',
  'tool.select:highlighter': 'editor.toolHighlighter',
  'tool.select:eraser': 'editor.toolEraser',
  'tool.select:lasso': 'editor.toolLasso',
  'history.undo': 'editor.undo',
  'preset.next': 'editor.nextPreset',
} as const;

const ELIGIBLE_RADIAL_GROUPS = new Set(['tools', 'presets', 'history']);

export function HoverPreviewRows(): JSX.Element {
  const services = useServices();
  const [, refresh] = useReducer((v: number) => v + 1, 0);

  useEffect(() => services.device.subscribe('hoverPreview', refresh), [services]);

  const enabled = services.device.get('hoverPreview');
  return (
    <div className={styles.rowBetween}>
      <span className={styles.rowLabel}>{t('settings.hoverPreview')}</span>
      <Switch
        checked={enabled}
        label={t('settings.hoverPreview')}
        onChange={(next) => {
          void services.device.set('hoverPreview', next);
        }}
      />
    </div>
  );
}

export function WritingHandRows(): JSX.Element {
  const services = useServices();
  const [, refresh] = useReducer((v: number) => v + 1, 0);

  useEffect(() => services.device.subscribe('handedness', refresh), [services]);

  const hand = services.device.get('handedness');
  return (
    <div className={styles.section}>
      <p className={styles.sectionTitle}>{t('settings.handednessLabel')}</p>
      <SegmentedControl<'right' | 'left'>
        label={t('settings.handednessLabel')}
        value={hand}
        onChange={(next) => {
          void services.device.set('handedness', next);
        }}
        options={[
          { value: 'right', label: t('settings.handednessRight') },
          { value: 'left', label: t('settings.handednessLeft') },
        ]}
      />
    </div>
  );
}

export function ToolbarPresetsSection(): JSX.Element {
  const services = useServices();
  const [, refresh] = useReducer((v: number) => v + 1, 0);
  const [radialMenuIndex, setRadialMenuIndex] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    const unsubPrefs = services.prefs.accessor.observe(refresh);
    const unsubPuck = services.device.subscribe('toolbar.puckCorner', refresh);
    const unsubActions = services.actions.subscribe(refresh);
    return () => {
      unsubPrefs();
      unsubPuck();
      unsubActions();
    };
  }, [services]);

  const toolbarPrefs = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
  const presets = parsePresets(services.prefs.accessor.get('presets'));
  const puckCorner = services.device.get('toolbar.puckCorner');
  const radialSlots = toolbarPrefs.radialSlots ?? DEFAULT_RADIAL_SLOTS;

  const writeToolbar = (patch: Partial<typeof toolbarPrefs>, deleteRadialSlots = false): void => {
    const merged = {
      dock: patch.dock ?? toolbarPrefs.dock,
      order: patch.order ?? toolbarPrefs.order,
      hidden: patch.hidden ?? toolbarPrefs.hidden,
      ...(!deleteRadialSlots && (patch.radialSlots ?? toolbarPrefs.radialSlots) !== undefined
        ? { radialSlots: patch.radialSlots ?? toolbarPrefs.radialSlots }
        : {}),
    };
    services.prefs.accessor.set('toolbar', merged);
  };

  // Ordered list of all 7 tool cluster slots.
  const orderedTools: string[] = [];
  for (const s of toolbarPrefs.order) {
    if ((TOOL_CLUSTER_SLOTS as readonly string[]).includes(s) && !orderedTools.includes(s)) {
      orderedTools.push(s);
    }
  }
  for (const s of TOOL_CLUSTER_SLOTS) {
    if (!orderedTools.includes(s)) orderedTools.push(s);
  }
  const hiddenSet = new Set(toolbarPrefs.hidden);

  const moveTool = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= orderedTools.length) return;
    const next = [...orderedTools];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(target, 0, item);
    writeToolbar({ order: next });
  };

  const toggleToolVisible = (slot: string, visible: boolean): void => {
    const nextHidden = visible
      ? toolbarPrefs.hidden.filter((h) => h !== slot)
      : [...toolbarPrefs.hidden.filter((h) => h !== slot), slot];
    writeToolbar({ hidden: nextHidden });
  };

  const movePreset = (index: number, delta: -1 | 1): void => {
    const target = presets[index];
    const swapIdx = index + delta;
    if (!target || swapIdx < 0 || swapIdx >= presets.length) return;
    const before = delta === -1 ? presets[swapIdx - 1]?.order : presets[swapIdx]?.order;
    const after = delta === -1 ? presets[swapIdx]?.order : presets[swapIdx + 1]?.order;
    services.prefs.accessor.setPreset(
      target.id,
      {
        tool: target.tool,
        color: target.color,
        width: target.width,
        stabiliser: target.stabiliser,
        ...(target.nibAngle !== undefined ? { nibAngle: target.nibAngle } : {}),
        // region C6
        ...(target.lineStyle !== undefined ? { lineStyle: target.lineStyle } : {}),
        // endregion C6
        ...(target.name !== undefined ? { name: target.name } : {}),
      },
      orderBetween(before, after),
    );
  };

  const commitRename = (): void => {
    if (!renamingId) return;
    const existing = presets.find((p) => p.id === renamingId);
    if (existing) {
      const trimmed = renameDraft.trim();
      services.prefs.accessor.setPreset(
        existing.id,
        {
          tool: existing.tool,
          color: existing.color,
          width: existing.width,
          stabiliser: existing.stabiliser,
          ...(existing.nibAngle !== undefined ? { nibAngle: existing.nibAngle } : {}),
          // region C6
          ...(existing.lineStyle !== undefined ? { lineStyle: existing.lineStyle } : {}),
          // endregion C6
          ...(trimmed.length > 0 ? { name: trimmed } : {}),
        },
        existing.order,
      );
    }
    setRenamingId(null);
  };

  // Radial slot choices: the 6 defaults + every registered action in tools/presets/history
  // needing no args + tool.select:eraser { mode: 'stroke' }.
  const radialChoices: { readonly spec: RadialSlotSpec; readonly label: string }[] = [];
  const seenKey = new Set<string>();
  const addChoice = (spec: RadialSlotSpec): void => {
    const key = `${spec.actionId}:${JSON.stringify(spec.args ?? null)}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    const registered = services.actions.get(spec.actionId);
    const fallbackKey = RADIAL_FALLBACK_LABELS[
      spec.actionId as keyof typeof RADIAL_FALLBACK_LABELS
    ] as (typeof RADIAL_FALLBACK_LABELS)[keyof typeof RADIAL_FALLBACK_LABELS] | undefined;
    const fallbackLabel = fallbackKey ? t(fallbackKey) : spec.actionId;
    const label = registered
      ? registered.title
      : t('settings.radialUnavailable', { label: fallbackLabel });
    radialChoices.push({ spec, label });
  };
  for (const def of DEFAULT_RADIAL_SLOTS) addChoice(def);
  for (const action of services.actions.list()) {
    if (ELIGIBLE_RADIAL_GROUPS.has(action.group)) {
      addChoice({ actionId: action.id });
    }
  }
  addChoice({ actionId: 'tool.select:eraser', args: { mode: 'stroke' } });

  const labelForSlot = (spec: RadialSlotSpec): string => {
    const registered = services.actions.get(spec.actionId);
    if (registered) return registered.title;
    const fallbackKey = RADIAL_FALLBACK_LABELS[
      spec.actionId as keyof typeof RADIAL_FALLBACK_LABELS
    ] as (typeof RADIAL_FALLBACK_LABELS)[keyof typeof RADIAL_FALLBACK_LABELS] | undefined;
    const fallbackLabel = fallbackKey ? t(fallbackKey) : spec.actionId;
    return t('settings.radialUnavailable', { label: fallbackLabel });
  };

  return (
    <div className={styles.panel}>
      {/* Default dock */}
      <div className={styles.section}>
        <p className={styles.sectionTitle}>{t('settings.defaultDock')}</p>
        <SegmentedControl<ToolbarDock>
          label={t('settings.defaultDock')}
          value={toolbarPrefs.dock}
          onChange={(dock) => {
            writeToolbar({ dock });
          }}
          options={[
            { value: 'top', label: t('editor.dockTop') },
            { value: 'bottom', label: t('editor.dockBottom') },
            { value: 'left', label: t('editor.dockLeft') },
            { value: 'right', label: t('editor.dockRight') },
          ]}
        />
      </div>

      {/* Focus puck corner */}
      <div className={styles.section}>
        <p className={styles.sectionTitle}>{t('editor.puckCorner')}</p>
        <SegmentedControl<PuckCornerSetting>
          label={t('editor.puckCorner')}
          value={puckCorner}
          onChange={(val) => {
            void services.device.set('toolbar.puckCorner', val);
          }}
          options={[
            { value: 'auto', label: t('editor.puckCornerAuto') },
            { value: 'topLeft', label: t('editor.puckCornerTopLeft') },
            { value: 'topRight', label: t('editor.puckCornerTopRight') },
            { value: 'bottomLeft', label: t('editor.puckCornerBottomLeft') },
            { value: 'bottomRight', label: t('editor.puckCornerBottomRight') },
          ]}
        />
      </div>

      {/* Visible toolbar tools */}
      <div className={styles.section}>
        <p className={styles.sectionTitle}>{t('settings.visibleTools')}</p>
        {orderedTools.map((slot, idx) => {
          const labelKey = TOOL_SLOT_LABELS[slot as keyof typeof TOOL_SLOT_LABELS] as
            (typeof TOOL_SLOT_LABELS)[keyof typeof TOOL_SLOT_LABELS] | undefined;
          const label = labelKey ? t(labelKey) : slot;
          const visible = !hiddenSet.has(slot);
          return (
            <div key={slot} className={styles.presetRow}>
              <span className={styles.presetRowMeta}>
                <span className={styles.presetRowName}>{label}</span>
              </span>
              <IconButton
                icon="chevron-up"
                label={`${t('toolOptions.moveUp')} ${label}`}
                disabled={idx === 0}
                onClick={() => {
                  moveTool(idx, -1);
                }}
              />
              <IconButton
                icon="chevron-down"
                label={`${t('toolOptions.moveDown')} ${label}`}
                disabled={idx === orderedTools.length - 1}
                onClick={() => {
                  moveTool(idx, 1);
                }}
              />
              <Switch
                checked={visible}
                label={label}
                onChange={(next) => {
                  toggleToolVisible(slot, next);
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Favorite presets */}
      <div className={styles.section}>
        <p className={styles.sectionTitle}>{t('toolOptions.favoritePresets')}</p>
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
              icon="pencil"
              label={t('toolOptions.presetRename')}
              onClick={() => {
                setRenameDraft(preset.name ?? '');
                setRenamingId(preset.id);
              }}
            />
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
                services.prefs.accessor.deletePreset(preset.id);
              }}
            />
          </div>
        ))}
      </div>

      {/* Radial palette row group */}
      <div className={styles.section}>
        <div className={styles.rowBetween}>
          <p className={styles.sectionTitle}>{t('settings.radialPalette')}</p>
          <Button
            variant="ghost"
            onClick={() => {
              writeToolbar({}, true);
            }}
          >
            {t('settings.radialReset')}
          </Button>
        </div>

        {radialSlots.map((slot, idx) => (
          <div key={idx} className={styles.rowBetween}>
            <span className={styles.rowLabel}>{t('settings.radialSlot', { n: idx + 1 })}</span>
            <Button
              variant="secondary"
              onClick={() => {
                setRadialMenuIndex(idx);
              }}
            >
              {labelForSlot(slot)}
            </Button>
          </div>
        ))}
      </div>

      {radialMenuIndex !== null && (
        <ContextMenu
          open
          onClose={() => {
            setRadialMenuIndex(null);
          }}
          label={t('settings.radialSlot', { n: radialMenuIndex + 1 })}
          groups={[
            {
              id: 'radial-choices',
              items: radialChoices.map((choice, cIdx) => ({
                id: `${choice.spec.actionId}-${String(cIdx)}`,
                label: choice.label,
                active: (() => {
                  const slot = radialSlots[radialMenuIndex];
                  return (
                    slot?.actionId === choice.spec.actionId &&
                    JSON.stringify(slot.args ?? null) === JSON.stringify(choice.spec.args ?? null)
                  );
                })(),
                onSelect: () => {
                  const nextSlots = [...radialSlots];
                  nextSlots[radialMenuIndex] = choice.spec;
                  writeToolbar({ radialSlots: nextSlots });
                  setRadialMenuIndex(null);
                },
              })),
            },
          ]}
        />
      )}

      {renamingId !== null && (
        <Dialog
          open
          onClose={() => {
            setRenamingId(null);
          }}
          onConfirm={commitRename}
          title={t('toolOptions.presetRename')}
          confirmLabel={t('common.save')}
          body={
            <TextField
              label={t('toolOptions.presetRename')}
              value={renameDraft}
              onChange={(e) => {
                setRenameDraft(e.target.value);
              }}
            />
          }
        />
      )}
    </div>
  );
}
