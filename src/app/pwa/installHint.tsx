import { useCallback, useEffect, useState, type JSX } from 'react';
import type { Clock } from '@/lib/clock';
import type { PlatformBridge } from '@/platform';
import { Button, IconButton } from '@/ui/primitives';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import type { DeviceSettingsStore } from '../services/device';
import type { IdleGate } from './idleGate';
import styles from './installHint.module.css';

/** `Remind later` snoozes the coach mark for 7 days. */
export const INSTALL_REMIND_LATER_MS = 7 * 86_400_000;

export interface UseInstallHintOptions {
  readonly bridge: Pick<PlatformBridge, 'caps'>;
  readonly device: Pick<DeviceSettingsStore, 'get' | 'set'>;
  readonly idle: Pick<IdleGate, 'isIdle' | 'subscribe'>;
  readonly clock?: Pick<Clock, 'now'>;
}

export interface InstallHint {
  readonly visible: boolean;
  /** Snoozes for 7 days. */
  remindLater(): void;
  /** Persists `pwa.installDismissed = true`. */
  dontShowAgain(): void;
  /** Hides it for this session only. */
  close(): void;
}

/**
 * Decides when the Safari "Add to Home Screen" coach mark shows (B14 §5, `10-onboarding.md` §4).
 * It appears only at an idle moment, never inside the installed app, and once shown it stays until the user
 * picks one of its 3 actions, so touching the screen never makes it flicker away. B13 mounts it.
 */
export function useInstallHint(options: UseInstallHintOptions): InstallHint {
  const { bridge, device, idle } = options;
  const now = options.clock?.now ?? Date.now;
  const [shown, setShown] = useState(false);
  const [closed, setClosed] = useState(false);
  const standalone = bridge.caps.standalone;

  const eligible = useCallback((): boolean => {
    if (standalone) return false;
    if (device.get('pwa.installDismissed')) return false;
    const remindAfter = device.get('pwa.installRemindAfter');
    return remindAfter === null || now() >= remindAfter;
  }, [standalone, device, now]);

  useEffect(() => {
    if (closed || shown || !eligible()) return;
    const reveal = (): boolean => {
      if (!idle.isIdle()) return false;
      setShown(true);
      return true;
    };
    if (reveal()) return;
    const off = idle.subscribe(() => {
      if (reveal()) off();
    });
    return off;
  }, [closed, shown, eligible, idle]);

  const hide = useCallback((): void => {
    setShown(false);
    setClosed(true);
  }, []);

  return {
    visible: shown && !closed && !standalone,
    remindLater() {
      void device.set('pwa.installRemindAfter', now() + INSTALL_REMIND_LATER_MS);
      hide();
    },
    dontShowAgain() {
      void device.set('pwa.installDismissed', true);
      hide();
    },
    close: hide,
  };
}

export interface InstallCoachMarkProps {
  readonly hint: InstallHint;
}

/** Non-modal Lavender Glass card; the caller decides where it mounts (B13). Renders nothing while hidden. */
export function InstallCoachMark({ hint }: InstallCoachMarkProps): JSX.Element | null {
  if (!hint.visible) return null;
  return (
    <section
      className={styles.card}
      aria-labelledby="nen-install-title"
      data-testid="nen-install-coach"
    >
      <div className={styles.head}>
        <h2 id="nen-install-title" className={styles.title}>
          {t('onboarding.installTitle')}
        </h2>
        <IconButton
          icon="x"
          label={t('common.close')}
          onClick={() => {
            hint.close();
          }}
        />
      </div>
      <p className={styles.body}>{t('onboarding.installBody')}</p>
      <ul className={styles.benefits}>
        <li>
          <strong>{t('onboarding.installBenefitStorageTitle')}</strong>{' '}
          {t('onboarding.installBenefitStorageBody')}
        </li>
        <li>
          <strong>{t('onboarding.installBenefitFullTitle')}</strong>{' '}
          {t('onboarding.installBenefitFullBody')}
        </li>
      </ul>
      <ol className={styles.steps}>
        <li>
          <Icon name="share" size={18} />
          <span>{t('onboarding.installStep1')}</span>
        </li>
        <li>
          <Icon name="plus" size={18} />
          <span>{t('onboarding.installStep2')}</span>
        </li>
      </ol>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          onClick={() => {
            hint.remindLater();
          }}
        >
          {t('onboarding.remindLater')}
        </Button>
        <Button
          variant="ghostAccent"
          onClick={() => {
            hint.dontShowAgain();
          }}
        >
          {t('onboarding.dontShowAgain')}
        </Button>
      </div>
    </section>
  );
}
