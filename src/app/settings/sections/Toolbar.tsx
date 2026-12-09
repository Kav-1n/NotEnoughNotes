import { lazy, Suspense, type JSX } from 'react';
import { loadTextUi } from '@/features/text';
import { ProgressIndicator } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { ToolbarPresetsSection } from '../../editor/tools/settings';
import { useServices } from '../../services';
import { SettingsCard } from '../primitives';
import styles from '../Settings.module.css';
import { tSettings } from '../strings';

const LazyTextToolOptions = lazy(() =>
  loadTextUi().then((mod) => ({ default: mod.TextToolOptions })),
);

export default function ToolbarSection(): JSX.Element {
  const services = useServices();
  return (
    <div className={styles.sectionStack}>
      <SettingsCard padded testId="settings-toolbar-presets">
        <ToolbarPresetsSection />
      </SettingsCard>
      <SettingsCard
        heading={tSettings('settings.textDefaultsHeading')}
        padded
        testId="settings-toolbar-text"
      >
        <Suspense fallback={<ProgressIndicator label={t('a11y.loading')} />}>
          <LazyTextToolOptions prefs={services.prefs.accessor} />
        </Suspense>
      </SettingsCard>
    </div>
  );
}
