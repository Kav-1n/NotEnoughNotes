import { useState, type JSX } from 'react';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import { reopenWelcome } from '../../onboarding/reopen';
import type { Router } from '../../router';
import { useServices } from '../../services';
import { SettingsCard } from '../primitives';
import styles from '../Settings.module.css';

export interface HelpSectionProps {
  readonly router: Router;
}

export default function HelpSection({ router }: HelpSectionProps): JSX.Element {
  const services = useServices();
  const [reopening, setReopening] = useState(false);

  const handleOpenShortcuts = (): void => {
    void services.actions.invoke('help.shortcuts', { screen: 'settings', source: 'toolbar' });
  };

  const handleReopenWelcome = (): void => {
    if (reopening) return;
    setReopening(true);
    void reopenWelcome(services, router).finally(() => {
      setReopening(false);
    });
  };

  return (
    <div className={styles.sectionStack}>
      <SettingsCard testId="settings-help-actions">
        <button
          type="button"
          className={styles.actionRowButton}
          data-testid="settings-help-shortcuts"
          onClick={handleOpenShortcuts}
        >
          <span className={styles.actionRowLead}>
            <Icon name="keyboard" size="sm" />
            <span>{t('settings.help')}</span>
          </span>
          <Icon name="chevron-right" size="sm" className={styles.navChevron ?? ''} />
        </button>

        <button
          type="button"
          className={styles.actionRowButton}
          aria-disabled={reopening ? 'true' : undefined}
          data-testid="settings-help-reopen-welcome"
          onClick={handleReopenWelcome}
        >
          <span className={styles.actionRowLead}>
            <Icon name="notebook-pen" size="sm" />
            <span>{t('settings.reopenWelcome')}</span>
          </span>
          <Icon name="chevron-right" size="sm" className={styles.navChevron ?? ''} />
        </button>
      </SettingsCard>
    </div>
  );
}
