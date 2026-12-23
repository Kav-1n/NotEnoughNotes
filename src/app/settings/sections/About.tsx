import { useMemo, useState, type JSX } from 'react';
import { Icon } from '@/ui/icons';
import { Button, SearchField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { SettingsCard } from '../primitives';
import styles from '../Settings.module.css';
import { tSettings } from '../strings';
import { getAppVersion } from '../version';

export interface LicensePackageEntry {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly textKey: string;
}

export interface LicensesBundle {
  readonly generatedFrom: string;
  readonly packages: readonly LicensePackageEntry[];
  readonly texts: Readonly<Record<string, string>>;
}

export default function AboutSection(): JSX.Element {
  const version = getAppVersion();
  const [viewerOpen, setViewerOpen] = useState(false);
  const [bundle, setBundle] = useState<LicensesBundle | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');

  const loadLicenses = (): void => {
    setLoadError(false);
    void import('../licenses.json')
      .then((mod) => {
        setBundle(mod.default);
      })
      .catch(() => {
        setLoadError(true);
      });
  };

  const handleToggleLicenses = (): void => {
    const nextOpen = !viewerOpen;
    setViewerOpen(nextOpen);
    if (nextOpen && bundle === null) {
      loadLicenses();
    }
  };

  const filtered = useMemo(() => {
    if (bundle === null) return [];
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return bundle.packages;
    return bundle.packages.filter(
      (pkg) =>
        pkg.name.toLowerCase().includes(needle) ||
        pkg.license.toLowerCase().includes(needle) ||
        pkg.version.toLowerCase().includes(needle),
    );
  }, [bundle, query]);

  return (
    <div className={styles.sectionStack}>
      <SettingsCard testId="settings-about-hero">
        <div className={styles.aboutHero}>
          <img
            src={`${import.meta.env.BASE_URL}icons/icon-192.png`}
            alt=""
            width={64}
            height={64}
            className={styles.aboutIcon}
          />
          <h3 className={styles.aboutName}>{t('brand.name')}</h3>
          <p className={styles.aboutSub}>{t('brand.subtitle')}</p>
          <p className={styles.aboutVersion} data-testid="settings-about-version">
            {tSettings('settings.version', { version })}
          </p>
          <p className={styles.aboutTagline}>{t('settings.aboutTagline')}</p>
        </div>
      </SettingsCard>

      <SettingsCard testId="settings-about-licenses">
        <button
          type="button"
          className={styles.actionRowButton}
          aria-expanded={viewerOpen}
          data-testid="settings-licenses-toggle"
          onClick={handleToggleLicenses}
        >
          <span className={styles.actionRowLead}>
            <Icon name="file-text" size="sm" />
            <span>{t('settings.licenses')}</span>
          </span>
          <Icon
            name={viewerOpen ? 'chevron-down' : 'chevron-right'}
            size="sm"
            className={styles.navChevron ?? ''}
          />
        </button>

        {viewerOpen ? (
          <div data-testid="settings-licenses-viewer">
            <div className={styles.licenseSearchWrap}>
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder={tSettings('settings.licensesSearch')}
                label={tSettings('settings.licensesSearch')}
                onKeyDown={(event) => {
                  // Escape empties the search and stays; with nothing to empty it runs Done (Settings ruling 15).
                  if (event.key === 'Escape' && query) {
                    event.stopPropagation();
                    event.preventDefault();
                    setQuery('');
                  }
                }}
              />
            </div>

            {loadError ? (
              <div className={styles.row} data-testid="settings-licenses-error">
                <span className={styles.errorText} role="alert">
                  {tSettings('settings.licensesLoadError')}
                </span>
                <Button
                  variant="secondary"
                  data-testid="settings-licenses-retry"
                  onClick={loadLicenses}
                >
                  {tSettings('settings.licensesRetry')}
                </Button>
              </div>
            ) : bundle === null ? (
              <div className={styles.row}>
                <span className={styles.rowSubtitle}>{t('a11y.loading')}</span>
              </div>
            ) : filtered.length === 0 ? (
              <div className={styles.row} data-testid="settings-licenses-empty">
                <span className={styles.rowSubtitle}>
                  {tSettings('settings.noLicenses', { query })}
                </span>
              </div>
            ) : (
              <ul
                className={styles.licenseList}
                role="list"
                aria-label={t('settings.licenses')}
                data-testid="settings-licenses-list"
              >
                {filtered.map((pkg) => {
                  const fullText = bundle.texts[pkg.textKey] ?? pkg.license;
                  return (
                    <li
                      key={`${pkg.name}@${pkg.version}`}
                      className={styles.licenseItem}
                      role="listitem"
                    >
                      <details>
                        <summary className={styles.licenseSummary}>
                          <span className={styles.licenseName}>{pkg.name}</span>
                          <span className={styles.licenseMeta}>
                            {pkg.version} · {pkg.license}
                          </span>
                        </summary>
                        <pre className={styles.licenseText}>{fullText}</pre>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}
      </SettingsCard>
    </div>
  );
}
