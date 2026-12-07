import { useEffect, type JSX } from 'react';
import { announce } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import { formatBytes, t } from '@/ui/strings';
import styles from './Status.module.css';

export type SafetyBannerVariant =
  | {
      readonly kind: 'cantSave';
      readonly onExportNotebook?: () => void;
      readonly onRetry?: () => void;
    }
  | {
      readonly kind: 'storageAlmostFull';
      readonly freeBytes: number;
      readonly onManageStorage?: () => void;
      readonly onDismiss?: () => void;
    }
  | {
      readonly kind: 'updateReady';
      readonly onReload: () => void;
      readonly onLater: () => void;
    }
  | {
      readonly kind: 'readOnly';
      readonly onExportPdf?: () => void;
    }
  | {
      readonly kind: 'anotherTab';
      readonly onReload: () => void;
    };

export interface SafetyBannerProps {
  readonly variant: SafetyBannerVariant;
  readonly className?: string;
}

interface BannerMeta {
  readonly icon: IconName;
  readonly toneClass: string;
  readonly title: string;
  readonly body?: string;
  readonly isAlert: boolean;
}

function resolveMeta(variant: SafetyBannerVariant): BannerMeta {
  switch (variant.kind) {
    case 'cantSave':
      return {
        icon: 'triangle-exclamation-point',
        toneClass: styles.bannerDanger ?? '',
        title: t('state.cantSaveTitle'),
        body: t('state.cantSaveBody'),
        isAlert: true,
      };
    case 'storageAlmostFull':
      return {
        icon: 'triangle-exclamation-point',
        toneClass: styles.bannerWarning ?? '',
        title: t('state.storageAlmostFull', { free: formatBytes(variant.freeBytes) }),
        isAlert: false,
      };
    case 'updateReady':
      return {
        icon: 'refresh-cw',
        toneClass: styles.bannerGlass ?? '',
        title: t('state.updateReady'),
        body: t('state.updateReadyBody'),
        isAlert: false,
      };
    case 'readOnly':
      return {
        icon: 'lock',
        toneClass: styles.bannerInfo ?? '',
        title: t('state.readOnlyBanner'),
        body: t('state.readOnlyBody'),
        isAlert: false,
      };
    case 'anotherTab':
      return {
        icon: 'refresh-cw',
        toneClass: styles.bannerInfo ?? '',
        title: t('state.anotherTabUpdated'),
        body: t('state.anotherTabUpdatedBody'),
        isAlert: false,
      };
  }
}

/**
 * Critical & system SafetyBanner (components.md D2.4, ARCH §8, D2f R1/R2).
 * Only `cantSave` uses `role="alert"`; all other variants announce politely through the single live region.
 */
export function SafetyBanner({ variant, className }: SafetyBannerProps): JSX.Element {
  const meta = resolveMeta(variant);

  useEffect(() => {
    if (!meta.isAlert) {
      announce(meta.title);
    }
  }, [meta.isAlert, meta.title]);

  return (
    <div
      data-safety-banner={variant.kind}
      role={meta.isAlert ? 'alert' : 'region'}
      aria-label={meta.isAlert ? undefined : meta.title}
      className={[styles.banner, meta.toneClass, className ?? ''].filter(Boolean).join(' ')}
    >
      <div className={styles.bannerCopy}>
        <Icon name={meta.icon} size="md" />
        <div className={styles.bannerText}>
          <strong className={styles.bannerTitle}>{meta.title}</strong>
          {meta.body ? <span className={styles.bannerBody}>{meta.body}</span> : null}
        </div>
      </div>

      <div className={styles.bannerActions}>
        {variant.kind === 'cantSave' ? (
          <>
            {variant.onExportNotebook ? (
              <Button variant="dangerSolid" onClick={variant.onExportNotebook}>
                {t('state.exportFromMemory')}
              </Button>
            ) : null}
            {variant.onRetry ? (
              <Button variant="secondary" onClick={variant.onRetry}>
                {t('state.retry')}
              </Button>
            ) : null}
          </>
        ) : null}

        {variant.kind === 'storageAlmostFull' ? (
          <>
            {variant.onManageStorage ? (
              <Button variant="primary" onClick={variant.onManageStorage}>
                {t('state.manageStorage')}
              </Button>
            ) : null}
            {variant.onDismiss ? (
              <Button variant="ghost" onClick={variant.onDismiss}>
                {t('common.dismiss')}
              </Button>
            ) : null}
          </>
        ) : null}

        {variant.kind === 'updateReady' ? (
          <>
            <Button variant="primary" onClick={variant.onReload}>
              {t('state.reload')}
            </Button>
            <Button variant="ghost" onClick={variant.onLater}>
              {t('state.later')}
            </Button>
          </>
        ) : null}

        {variant.kind === 'readOnly' && variant.onExportPdf ? (
          <Button variant="secondary" onClick={variant.onExportPdf}>
            {t('state.exportPdf')}
          </Button>
        ) : null}

        {variant.kind === 'anotherTab' ? (
          <Button variant="primary" onClick={variant.onReload}>
            {t('state.reload')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
