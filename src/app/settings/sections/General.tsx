import { useEffect, useReducer, useState, type JSX } from 'react';
import type { PaperId } from '@/design/tokens';
import {
  detectPageSizePreset,
  PAPER_IDS,
  PAPER_LABEL_KEYS,
  PROCEDURAL_TEMPLATE_IDS,
  resolvePageSize,
  TEMPLATE_LABEL_KEYS,
  validateCustomPageSize,
  type PageSizePresetId,
  type ProceduralTemplateId,
} from '@/features/templates';
import { Button, type SegmentedOption } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useServices } from '../../services';
import { themeStore, useThemeStore, type ThemePreference } from '../../theme';
import {
  buildProceduralTemplateDefault,
  parseNewNotebookDefaults,
  writeNewNotebookDefaults,
} from '../defaults';
import { SettingsCard, SettingsRow, SettingsSegmentedRow, SettingsSwitchRow } from '../primitives';
import styles from '../Settings.module.css';
import { tSettings } from '../strings';

const SIZE_PRESET_LABELS: Readonly<Record<PageSizePresetId, () => string>> = {
  a4: () => t('pageSize.a4'),
  letter: () => t('pageSize.letter'),
  a5: () => t('pageSize.a5'),
  square: () => t('pageSize.square'),
  widescreen: () => t('pageSize.widescreen'),
  custom: () => t('pageSize.custom'),
};

const SIZE_PRESET_ORDER: readonly PageSizePresetId[] = [
  'a4',
  'letter',
  'a5',
  'square',
  'widescreen',
  'custom',
];

export default function GeneralSection(): JSX.Element {
  const services = useServices();
  const theme = useThemeStore((s) => s.theme);
  const reduceTransparency = useThemeStore((s) => s.reduceTransparency);
  const setTheme = (next: ThemePreference): void => {
    themeStore.getState().setTheme(next);
  };
  const setReduceTransparency = (next: boolean): void => {
    themeStore.getState().setReduceTransparency(next);
  };
  const [, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const onPrefsUpdate = (): void => {
      refresh();
    };
    services.prefs.doc.on('update', onPrefsUpdate);
    const unsubTips = services.device.subscribe('tips.enabled', refresh);
    return () => {
      services.prefs.doc.off('update', onPrefsUpdate);
      unsubTips();
    };
  }, [services]);

  const defaults = parseNewNotebookDefaults(services.prefs.accessor.get('defaults'));
  const readOnly = services.model.isReadOnly('prefs');
  const detectedPreset = detectPageSizePreset(defaults.size).preset;
  const [customMode, setCustomMode] = useState(detectedPreset === 'custom');
  const [customW, setCustomW] = useState(() => String(Math.round(defaults.size.w)));
  const [customH, setCustomH] = useState(() => String(Math.round(defaults.size.h)));
  const [sizeError, setSizeError] = useState<string | null>(null);

  const selectedSizePreset: PageSizePresetId = customMode ? 'custom' : detectedPreset;
  const currentTemplateKind: ProceduralTemplateId =
    defaults.template.kind === 'custom' ? 'lined' : defaults.template.kind;

  const themeOptions: readonly SegmentedOption<ThemePreference>[] = [
    { value: 'system', label: tSettings('settings.themeSystem') },
    { value: 'light', label: tSettings('settings.themeLight') },
    { value: 'dark', label: tSettings('settings.themeDark') },
  ];

  const handleSizePresetChange = (nextPreset: PageSizePresetId): void => {
    if (readOnly) return;
    setSizeError(null);
    if (nextPreset === 'custom') {
      setCustomMode(true);
      setCustomW(String(Math.round(defaults.size.w)));
      setCustomH(String(Math.round(defaults.size.h)));
      return;
    }
    setCustomMode(false);
    const orientation = nextPreset === 'widescreen' ? 'landscape' : 'portrait';
    const nextSize = resolvePageSize(nextPreset, orientation);
    writeNewNotebookDefaults(services.prefs.accessor, {
      ...defaults,
      size: nextSize,
    });
    refresh();
  };

  const handleApplyCustomSize = (): void => {
    if (readOnly) return;
    const w = Number(customW);
    const h = Number(customH);
    const validation = validateCustomPageSize({ width: w, height: h, unit: 'pt' });
    if (!validation.ok) {
      setSizeError(t('pageSize.invalidDimension'));
      return;
    }
    setSizeError(null);
    writeNewNotebookDefaults(services.prefs.accessor, {
      ...defaults,
      size: validation.size,
    });
    refresh();
  };

  const handleTemplateChange = (kind: ProceduralTemplateId): void => {
    if (readOnly) return;
    writeNewNotebookDefaults(services.prefs.accessor, {
      ...defaults,
      template: buildProceduralTemplateDefault(kind),
    });
    refresh();
  };

  const handlePaperChange = (paper: PaperId): void => {
    if (readOnly) return;
    writeNewNotebookDefaults(services.prefs.accessor, {
      ...defaults,
      paper,
    });
    refresh();
  };

  const tipsEnabled = services.device.get('tips.enabled');

  return (
    <div className={styles.sectionStack}>
      <SettingsCard heading={t('settings.themeLabel')} testId="settings-general-appearance">
        <SettingsSegmentedRow<ThemePreference>
          title={t('settings.themeLabel')}
          value={theme}
          options={themeOptions}
          testId="settings-row-theme"
          onChange={setTheme}
        />
        <SettingsSwitchRow
          title={t('settings.reduceTransparency')}
          subtitle={tSettings('settings.reduceTransparencySub')}
          checked={reduceTransparency}
          testId="settings-row-reduce-transparency"
          onChange={setReduceTransparency}
        />
      </SettingsCard>

      <SettingsCard
        heading={tSettings('settings.newNotebookDefaults')}
        testId="settings-general-defaults"
      >
        <SettingsRow title={tSettings('settings.defaultSize')} testId="settings-row-default-size">
          <select
            aria-label={tSettings('settings.defaultSize')}
            className={styles.selectInput}
            value={selectedSizePreset}
            disabled={readOnly}
            data-testid="settings-default-size-select"
            onChange={(e) => {
              handleSizePresetChange(e.target.value as PageSizePresetId);
            }}
          >
            {SIZE_PRESET_ORDER.map((preset) => (
              <option key={preset} value={preset}>
                {SIZE_PRESET_LABELS[preset]()}
              </option>
            ))}
          </select>
        </SettingsRow>

        {selectedSizePreset === 'custom' ? (
          <div className={styles.customSizeRow} data-testid="settings-custom-size-controls">
            <label className={styles.customSizeField}>
              <span className={styles.customSizeLabel}>
                {t('pageSize.widthLabel')} ({t('pageSize.unitPt')})
              </span>
              <input
                type="number"
                className={styles.customSizeInput}
                value={customW}
                disabled={readOnly}
                min={72}
                max={2880}
                onChange={(e) => {
                  setCustomW(e.target.value);
                }}
              />
            </label>
            <label className={styles.customSizeField}>
              <span className={styles.customSizeLabel}>
                {t('pageSize.heightLabel')} ({t('pageSize.unitPt')})
              </span>
              <input
                type="number"
                className={styles.customSizeInput}
                value={customH}
                disabled={readOnly}
                min={72}
                max={2880}
                onChange={(e) => {
                  setCustomH(e.target.value);
                }}
              />
            </label>
            <Button
              variant="secondary"
              disabled={readOnly}
              onClick={handleApplyCustomSize}
              data-testid="settings-custom-size-apply"
            >
              {tSettings('settings.customSizeApply')}
            </Button>
            {sizeError !== null ? (
              <p className={styles.errorText} role="alert">
                {sizeError}
              </p>
            ) : null}
          </div>
        ) : null}

        <SettingsRow
          title={tSettings('settings.defaultTemplate')}
          testId="settings-row-default-template"
        >
          <select
            aria-label={tSettings('settings.defaultTemplate')}
            className={styles.selectInput}
            value={currentTemplateKind}
            disabled={readOnly}
            data-testid="settings-default-template-select"
            onChange={(e) => {
              handleTemplateChange(e.target.value as ProceduralTemplateId);
            }}
          >
            {PROCEDURAL_TEMPLATE_IDS.map((tplId) => (
              <option key={tplId} value={tplId}>
                {t(TEMPLATE_LABEL_KEYS[tplId])}
              </option>
            ))}
          </select>
        </SettingsRow>

        <SettingsRow title={tSettings('settings.defaultPaper')} testId="settings-row-default-paper">
          <select
            aria-label={tSettings('settings.defaultPaper')}
            className={styles.selectInput}
            value={defaults.paper}
            disabled={readOnly}
            data-testid="settings-default-paper-select"
            onChange={(e) => {
              handlePaperChange(e.target.value as PaperId);
            }}
          >
            {PAPER_IDS.map((paperId) => (
              <option key={paperId} value={paperId}>
                {t(PAPER_LABEL_KEYS[paperId])}
              </option>
            ))}
          </select>
        </SettingsRow>
      </SettingsCard>

      <SettingsCard testId="settings-general-tips">
        <SettingsSwitchRow
          title={tSettings('settings.tipsSwitch')}
          subtitle={tSettings('settings.tipsSwitchSub')}
          checked={tipsEnabled}
          testId="settings-row-tips"
          onChange={(next) => {
            void services.device.set('tips.enabled', next);
          }}
        />
      </SettingsCard>
    </div>
  );
}
