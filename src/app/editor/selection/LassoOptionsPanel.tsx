/** The lasso's tool-options panel: which kinds of content a lasso picks up (B3s item 14). */
import { useId, useState, type JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { useServices } from '@/app/services/context';
import { Switch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './LassoOptionsPanel.module.css';

interface Filters {
  handwriting: boolean;
  typedText: boolean;
  images: boolean;
}

export function LassoOptionsPanel({
  toolId,
}: SlotMap['editor.toolOptionsPanel']): JSX.Element | null {
  const services = useServices();
  const titleId = useId();
  const [filters, setFilters] = useState<Filters>(() => ({
    ...services.device.get('selection.lassoFilters'),
  }));
  if (toolId !== 'lasso') return null;
  const set = (patch: Partial<Filters>): void => {
    const next = { ...filters, ...patch };
    setFilters(next);
    void services.actions.invoke(
      'selection.setLassoFilters',
      { screen: 'editor', source: 'toolbar' },
      next,
    );
  };
  const rows: { key: keyof Filters; label: string }[] = [
    { key: 'handwriting', label: t('toolOptions.lassoHandwriting') },
    { key: 'typedText', label: t('toolOptions.lassoTypedText') },
    { key: 'images', label: t('toolOptions.lassoImages') },
  ];
  return (
    <section className={styles.panel} aria-label={t('toolOptions.lassoTitle')}>
      <h3 className={styles.title}>{t('toolOptions.lassoTitle')}</h3>
      <p className={styles.description}>{t('toolOptions.lassoDescription')}</p>
      <p id={titleId} className={styles.filterTitle}>
        {t('toolOptions.lassoFilterTitle')}
      </p>
      {rows.map((r) => (
        <div key={r.key} className={styles.row}>
          <span>{r.label}</span>
          <Switch
            checked={filters[r.key]}
            label={r.label}
            onChange={(v) => {
              set({ [r.key]: v });
            }}
          />
        </div>
      ))}
    </section>
  );
}
