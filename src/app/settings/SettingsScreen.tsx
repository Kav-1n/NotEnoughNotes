import { lazy, Suspense, useEffect, useState, type JSX } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import { ProgressIndicator } from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { useWidthClass } from '../layout';
import { SETTINGS_SECTIONS, type ScreenComponentProps, type SettingsSection } from '../router';
import { useServices } from '../services';
import { registerSyncSettingsLink } from '../sync';
import styles from './Settings.module.css';
import { SettingsSectionSlot, useHasSettingsFill } from './slot';
import { tSettings } from './strings';

function cx(...names: (string | undefined)[]): string {
  return names.filter((n) => n !== undefined && n !== '').join(' ');
}

const GeneralSection = lazy(() => import('./sections/General'));
const PencilSection = lazy(() => import('./sections/Pencil'));
const GesturesSection = lazy(() => import('./sections/Gestures'));
const ToolbarSection = lazy(() => import('./sections/Toolbar'));
const SyncSection = lazy(() => import('./sections/Sync'));
const RecognitionSection = lazy(() => import('./sections/Recognition'));
const HelpSection = lazy(() => import('./sections/Help'));
const AboutSection = lazy(() => import('./sections/About'));

export interface SettingsSectionMeta {
  readonly id: SettingsSection;
  readonly icon: IconName;
  readonly label: () => string;
}

export const SETTINGS_SECTION_META: readonly SettingsSectionMeta[] = [
  { id: 'general', icon: 'settings', label: () => t('settings.general') },
  { id: 'pencil', icon: 'pencil', label: () => t('settings.pencil') },
  { id: 'gestures', icon: 'sparkles', label: () => t('settings.gestures') },
  { id: 'toolbar', icon: 'layout-grid', label: () => t('settings.toolbar') },
  { id: 'sync', icon: 'cloud-check', label: () => t('settings.syncStorage') },
  { id: 'recognition', icon: 'search', label: () => t('settings.recognition') },
  { id: 'help', icon: 'circle-question-mark', label: () => tSettings('settings.helpSection') },
  { id: 'about', icon: 'info', label: () => t('settings.about') },
];

export function resolveSettingsSection(
  rawSection: string | undefined,
  hasRecognitionFill: boolean,
  lastSection?: SettingsSection,
): SettingsSection {
  if (rawSection === undefined || rawSection.length === 0) {
    if (
      lastSection !== undefined &&
      SETTINGS_SECTIONS.includes(lastSection) &&
      (lastSection !== 'recognition' || hasRecognitionFill)
    ) {
      return lastSection;
    }
    return 'general';
  }
  if (!SETTINGS_SECTIONS.includes(rawSection as SettingsSection)) {
    return 'general';
  }
  const candidate = rawSection as SettingsSection;
  if (candidate === 'recognition' && !hasRecognitionFill) {
    return 'general';
  }
  return candidate;
}

export function visibleSettingsSections(
  hasRecognitionFill: boolean,
): readonly SettingsSectionMeta[] {
  return SETTINGS_SECTION_META.filter((entry) => entry.id !== 'recognition' || hasRecognitionFill);
}

let syncLinkRegistered = false;
let unregisterSyncLink: (() => void) | null = null;

export function resetSyncSettingsLinkRegistration(): void {
  unregisterSyncLink?.();
  unregisterSyncLink = null;
  syncLinkRegistered = false;
}

function renderSectionBody(
  section: SettingsSection,
  router: ScreenComponentProps['router'],
): JSX.Element {
  switch (section) {
    case 'general':
      return <GeneralSection />;
    case 'pencil':
      return <PencilSection />;
    case 'gestures':
      return <GesturesSection />;
    case 'toolbar':
      return <ToolbarSection />;
    case 'sync':
      return <SyncSection />;
    case 'recognition':
      return <RecognitionSection />;
    case 'help':
      return <HelpSection router={router} />;
    case 'about':
      return <AboutSection />;
  }
}

export function SettingsScreen({ route, router }: ScreenComponentProps): JSX.Element | null {
  const services = useServices();
  const widthClass = useWidthClass();
  const hasRecognitionFill = useHasSettingsFill('recognition');
  const isSheet = widthClass !== 'compact' && widthClass !== 'medium';
  const [stackView, setStackView] = useState<'list' | 'detail'>(() =>
    route.kind === 'settings' && route.section !== 'general' ? 'detail' : 'list',
  );

  // Register B11w's Sync popover -> Settings link once on first load (B13 §7 item 1).
  useEffect(() => {
    if (!syncLinkRegistered) {
      syncLinkRegistered = true;
      unregisterSyncLink = registerSyncSettingsLink(() => {
        router.navigate({ kind: 'settings', section: 'sync' });
      });
    }
  }, [router]);

  const rawSection = route.kind === 'settings' ? route.section : undefined;
  const activeSection = resolveSettingsSection(
    rawSection,
    hasRecognitionFill,
    services.device.get('settings.lastSection'),
  );

  useEffect(() => {
    if (route.kind !== 'settings') return;
    if (route.section !== activeSection) {
      router.navigate({ kind: 'settings', section: activeSection }, { replace: true });
      return;
    }
    void services.device.set('settings.lastSection', activeSection);
  }, [route, activeSection, router, services.device]);

  if (route.kind !== 'settings') {
    return null;
  }

  const sections = visibleSettingsSections(hasRecognitionFill);
  const activeMeta = sections.find((item) => item.id === activeSection) ??
    SETTINGS_SECTION_META[0] ?? {
      id: 'general' as const,
      icon: 'settings' as const,
      label: () => t('settings.general'),
    };

  const selectSection = (section: SettingsSection): void => {
    void services.device.set('settings.lastSection', section);
    router.navigate({ kind: 'settings', section }, { replace: true });
    if (!isSheet) {
      setStackView('detail');
    }
  };

  const handleDone = (): void => {
    router.back();
  };

  const sectionContent = (
    <Suspense fallback={<ProgressIndicator label={t('a11y.loading' as StringKeyWithoutParams)} />}>
      {renderSectionBody(activeSection, router)}
      <SettingsSectionSlot section={activeSection} />
    </Suspense>
  );

  if (isSheet) {
    return (
      <div
        id="nen-main"
        tabIndex={-1}
        className={widthClass === 'regular' ? cx(styles.sheet, styles.sheetRegular) : styles.sheet}
        data-testid="settings-sheet"
      >
        <aside className={styles.sidebar}>
          <div className={styles.sidebarHeader}>
            <h1 className={styles.title}>{t('settings.title')}</h1>
          </div>
          <nav className={styles.navList} aria-label={tSettings('settings.navLabel')}>
            {sections.map((item) => {
              const selected = item.id === activeSection;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={selected ? cx(styles.navItem, styles.navItemActive) : styles.navItem}
                  aria-current={selected ? 'page' : undefined}
                  data-testid={`settings-nav-${item.id}`}
                  onClick={() => {
                    selectSection(item.id);
                  }}
                >
                  <span className={styles.navIconBadge} aria-hidden="true">
                    <Icon name={item.icon} size="sm" />
                  </span>
                  <span>{item.label()}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <main className={styles.detailPane} aria-label={activeMeta.label()}>
          <header className={styles.detailHeader}>
            <h2 className={styles.detailTitle}>{activeMeta.label()}</h2>
            <Button variant="primary" pill onClick={handleDone} data-testid="settings-done">
              {t('common.done')}
            </Button>
          </header>
          <div className={styles.detailBody} data-testid={`settings-pane-${activeSection}`}>
            {sectionContent}
          </div>
        </main>
      </div>
    );
  }

  // Compact / medium (< 744 pt) single-column navigation stack
  return (
    <div id="nen-main" tabIndex={-1} className={styles.stackShell} data-testid="settings-stack">
      <header className={styles.stackHeader}>
        {stackView === 'detail' ? (
          <>
            <button
              type="button"
              className={styles.backButton}
              data-testid="settings-stack-back"
              onClick={() => {
                setStackView('list');
              }}
            >
              <Icon name="chevron-left" size="sm" />
              <span>{tSettings('settings.back')}</span>
            </button>
            <h1 className={styles.srOnly}>{t('settings.title')}</h1>
            <h2 className={styles.detailTitle}>{activeMeta.label()}</h2>
          </>
        ) : (
          <h1 className={styles.title}>{t('settings.title')}</h1>
        )}
        <Button variant="primary" pill onClick={handleDone} data-testid="settings-done">
          {t('common.done')}
        </Button>
      </header>

      {stackView === 'list' ? (
        <nav className={styles.stackBody} aria-label={tSettings('settings.navLabel')}>
          <div className={styles.card}>
            {sections.map((item) => {
              const selected = item.id === activeSection;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={styles.actionRowButton}
                  aria-current={selected ? 'page' : undefined}
                  data-testid={`settings-nav-${item.id}`}
                  onClick={() => {
                    selectSection(item.id);
                  }}
                >
                  <span className={styles.actionRowLead}>
                    <span className={styles.navIconBadge} aria-hidden="true">
                      <Icon name={item.icon} size="sm" />
                    </span>
                    <span>{item.label()}</span>
                  </span>
                  <Icon name="chevron-right" size="sm" className={styles.navChevron ?? ''} />
                </button>
              );
            })}
          </div>
        </nav>
      ) : (
        <main
          className={styles.stackBody}
          aria-label={activeMeta.label()}
          data-testid={`settings-pane-${activeSection}`}
        >
          {sectionContent}
        </main>
      )}
    </div>
  );
}

export default SettingsScreen;
