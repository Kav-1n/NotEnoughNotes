/**
 * The lasso's tool-options panel (B3s item 14; B3s-fix rulings 11 and 17; 03-tool-options §2.4): which kinds of
 * content a lasso picks up.
 * - The switches read and write the `selection.lassoFilters` device setting through `services.device` (`get`, `set`
 *   and `subscribe`, read with `useSyncExternalStore`). The engine follows the same key, so a change in another tab
 *   or from the engine side shows here at once and nothing is copied into local state.
 * - The switch rows form one `role="group"` named by the "Include in selection" title; each switch is named by its
 *   visible row label.
 */
import { useCallback, useId, useSyncExternalStore, type JSX } from 'react';
import type { DeviceSettingValue } from '@/app/services';
import { useServices } from '@/app/services/context';
import type { SlotMap } from '@/app/slots';
import { Switch } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import styles from './LassoOptionsPanel.module.css';

const KEY = 'selection.lassoFilters';

type LassoFilters = DeviceSettingValue<typeof KEY>;

interface FilterRow {
  readonly key: keyof LassoFilters;
  readonly labelKey: StringKeyWithoutParams;
}

/** 03-tool-options §2.4, in order (Study Tape joins when study tape exists). */
export const LASSO_FILTER_ROWS: readonly FilterRow[] = [
  { key: 'handwriting', labelKey: 'toolOptions.lassoHandwriting' },
  { key: 'typedText', labelKey: 'toolOptions.lassoTypedText' },
  { key: 'images', labelKey: 'toolOptions.lassoImages' },
];

export function LassoOptionsPanel({
  toolId,
}: SlotMap['editor.toolOptionsPanel']): JSX.Element | null {
  const { device } = useServices();
  const titleId = useId();
  const subscribe = useCallback((cb: () => void) => device.subscribe(KEY, cb), [device]);
  const read = useCallback((): LassoFilters => device.get(KEY), [device]);
  const filters = useSyncExternalStore(subscribe, read);
  if (toolId !== 'lasso') return null;

  const setFilter = (key: keyof LassoFilters, value: boolean): void => {
    device.set(KEY, { ...filters, [key]: value }).catch((error: unknown) => {
      console.error('[editor] failed to save the lasso filters', error);
    });
  };

  return (
    <section className={styles.panel} aria-label={t('toolOptions.lassoTitle')}>
      <h3 className={styles.title}>{t('toolOptions.lassoTitle')}</h3>
      <p className={styles.description}>{t('toolOptions.lassoDescription')}</p>
      <p id={titleId} className={styles.filterTitle}>
        {t('toolOptions.lassoFilterTitle')}
      </p>
      <div role="group" aria-labelledby={titleId} className={styles.rows}>
        {LASSO_FILTER_ROWS.map((row) => {
          const labelId = `${titleId}-${row.key}`;
          return (
            <div key={row.key} className={styles.row}>
              <span id={labelId}>{t(row.labelKey)}</span>
              <Switch
                checked={filters[row.key]}
                labelledBy={labelId}
                onChange={(value) => {
                  setFilter(row.key, value);
                }}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
