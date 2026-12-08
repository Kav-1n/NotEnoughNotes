import { useEffect, useState, type JSX } from 'react';
import { getPersistence, requestPersistence } from '@/storage';
import { announce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { Badge, Button } from '@/ui/primitives';
import { formatBytes, t } from '@/ui/strings';
import { InstallCoachMark, useInstallHint } from '../../pwa/installHint';
import { pwaStatus, type PwaUpdateCheckResult } from '../../pwaEvents';
import { useServices } from '../../services';
import { SyncSettingsSection, useSyncAvailable } from '../../sync';
import { SettingsCard, SettingsRow } from '../primitives';
import styles from '../Settings.module.css';
import { showSettingsToast, tSettings } from '../strings';

interface StorageEstimateState {
  readonly usage: number | null;
  readonly quota: number | null;
}

const UPDATE_RESULT_STRINGS: Readonly<Record<PwaUpdateCheckResult, () => string>> = {
  updateFound: () => tSettings('settings.updateFound'),
  upToDate: () => tSettings('settings.updateUpToDate'),
  offline: () => tSettings('settings.updateOffline'),
  unsupported: () => tSettings('settings.updateUnsupported'),
};

export default function SyncSection(): JSX.Element {
  const services = useServices();
  const syncAvailable = useSyncAvailable();
  const [estimate, setEstimate] = useState<StorageEstimateState>({ usage: null, quota: null });
  const [persisted, setPersisted] = useState<boolean>(false);
  const [requesting, setRequesting] = useState<boolean>(false);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateMessage, setUpdateMessage] = useState<string>('');

  const installHint = useInstallHint({
    bridge: services.bridge,
    device: services.device,
    idle: services.idle,
    clock: services.clock,
  });

  useEffect(() => {
    let active = true;

    void services.bridge
      .storageEstimate()
      .then((res) => {
        if (!active) return;
        setEstimate({
          usage: res?.usage ?? null,
          quota: res?.quota ?? null,
        });
      })
      .catch(() => {
        if (!active) return;
        setEstimate({ usage: null, quota: null });
      });

    void getPersistence(services.store)
      .then((rec) => {
        if (!active) return;
        if (rec !== null) {
          setPersisted(rec.granted);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [services]);

  const handleRequestProtection = async (): Promise<void> => {
    if (requesting) return;
    setRequesting(true);
    try {
      const result = await requestPersistence({
        store: services.store,
        persist: () => services.bridge.persistStorage(),
        clock: services.clock,
      });
      setPersisted(result.granted);
      showSettingsToast({
        key: result.granted
          ? 'settings.protectionGrantedToast'
          : 'settings.protectionDeniedToast',
        tone: result.granted ? 'success' : 'warning',
      });
    } catch {
      announce(tSettings('settings.protectionError'));
    } finally {
      setRequesting(false);
    }
  };

  const handleCheckUpdates = async (): Promise<void> => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const result = await pwaStatus.checkForUpdate();
      setUpdateMessage(UPDATE_RESULT_STRINGS[result]());
    } catch {
      const errText = tSettings('settings.updateError');
      setUpdateMessage(errText);
      announce(errText);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const usage = estimate.usage;
  const quota = estimate.quota;
  const hasEstimate = usage !== null && quota !== null && quota > 0;
  const percentUsed = hasEstimate
    ? Math.min(100, Math.max(0, Math.round((usage / quota) * 100)))
    : 0;
  const usageSummary = hasEstimate
    ? tSettings('settings.storageUsageValue', {
        used: formatBytes(usage),
        quota: formatBytes(quota),
      })
    : tSettings('settings.storageUsageUnavailable');

  return (
    <div className={styles.sectionStack}>
      {syncAvailable ? <SyncSettingsSection /> : null}

      <SettingsCard heading={t('settings.ipadStorageTitle')} testId="settings-local-storage">
        <SettingsRow
          title={tSettings('settings.storageUsageLabel')}
          subtitle={usageSummary}
          stacked
          testId="settings-storage-usage"
        >
          {hasEstimate ? (
            <div
              className={styles.meterTrack}
              role="meter"
              aria-label={tSettings('settings.storageUsageLabel')}
              aria-valuenow={percentUsed}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuetext={usageSummary}
            >
              <div className={styles.meterFill} style={{ width: `${String(percentUsed)}%` }} />
            </div>
          ) : null}
        </SettingsRow>

        <SettingsRow
          title={tSettings('settings.storageProtectionLabel')}
          subtitle={
            persisted ? t('settings.storageProtectedSub') : t('settings.storageMayClearSub')
          }
          testId="settings-storage-protection"
        >
          <div className={styles.statusRow}>
            <Badge
              tone={persisted ? 'success' : 'warning'}
              icon={persisted ? 'shield-check' : 'triangle-exclamation-point'}
            >
              {persisted ? t('settings.storageProtected') : t('settings.storageMayClear')}
            </Badge>
            {!persisted ? (
              <Button
                variant="secondary"
                disabled={requesting}
                data-testid="settings-request-protection"
                onClick={() => {
                  void handleRequestProtection();
                }}
              >
                {t('settings.requestProtection')}
              </Button>
            ) : null}
          </div>
        </SettingsRow>

        {installHint.visible ? (
          <div className={styles.cardPadded}>
            <InstallCoachMark hint={installHint} />
          </div>
        ) : null}
      </SettingsCard>

      <SettingsCard heading={tSettings('settings.appUpdatesHeading')} testId="settings-app-updates">
        <SettingsRow
          title={tSettings('settings.checkForUpdates')}
          testId="settings-row-check-updates"
        >
          <Button
            variant="secondary"
            disabled={checkingUpdate}
            data-testid="settings-check-updates"
            onClick={() => {
              void handleCheckUpdates();
            }}
          >
            <Icon name="refresh-cw" size="sm" />
            <span>{tSettings('settings.checkForUpdates')}</span>
          </Button>
        </SettingsRow>
        <div className={styles.row}>
          <p
            className={styles.liveStatus}
            role="status"
            aria-live="polite"
            data-testid="settings-update-status"
          >
            {updateMessage}
          </p>
        </div>
      </SettingsCard>
    </div>
  );
}
