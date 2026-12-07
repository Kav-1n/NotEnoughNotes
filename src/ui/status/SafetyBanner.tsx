import { useEffect, type JSX } from 'react';
import { announce } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import { Button, type ButtonVariant } from '@/ui/primitives';
import { formatBytes, t } from '@/ui/strings';
import styles from './Status.module.css';

export type SafetyBannerNoticeTone = 'info' | 'warning' | 'danger';

export interface SafetyBannerNoticeAction {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonVariant | undefined;
}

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
    }
  | {
      readonly kind: 'notice';
      /** Stable identifier for tests and `data-notice-id` (e.g. `'b8.resume'`). */
      readonly id: string;
      readonly tone: SafetyBannerNoticeTone;
      readonly icon: IconName;
      /** Caller-translated title; `SafetyBanner` never calls `t()` for `notice` content. */
      readonly title: string;
      /** Optional caller-translated body. */
      readonly body?: string | undefined;
      /** Zero, one, or two actions (first defaults to `primary`/`dangerSolid`, second to `ghost`). */
      readonly actions?:
        | readonly [SafetyBannerNoticeAction]
        | readonly [SafetyBannerNoticeAction, SafetyBannerNoticeAction]
        | undefined;
      /**
       * Announcement & ARIA role (default `'status'`).
       * `'alert'` renders `role="alert"` without calling `announce()` and is reserved for data-loss risk.
       */
      readonly role?: 'status' | 'alert' | undefined;
    };

export interface SafetyBannerProps {
  readonly variant: SafetyBannerVariant;
  readonly className?: string;
}

interface BannerMeta {
  readonly icon: IconName;
  readonly toneClass: string;
  readonly title: string;
  readonly body?: string | undefined;
  readonly isAlert: boolean;
}

function resolveNoticeToneClass(tone: SafetyBannerNoticeTone): string {
  switch (tone) {
    case 'info':
      return styles.bannerInfo ?? '';
    case 'warning':
      return styles.bannerWarning ?? '';
    case 'danger':
      return styles.bannerDanger ?? '';
    default: {
      const exhaustive: never = tone;
      return exhaustive;
    }
  }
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
    case 'notice':
      return {
        icon: variant.icon,
        toneClass: resolveNoticeToneClass(variant.tone),
        title: variant.title,
        body: variant.body,
        isAlert: variant.role === 'alert',
      };
    default: {
      const exhaustive: never = variant;
      return exhaustive;
    }
  }
}

function renderActions(variant: SafetyBannerVariant): readonly JSX.Element[] {
  switch (variant.kind) {
    case 'cantSave': {
      const nodes: JSX.Element[] = [];
      if (variant.onExportNotebook) {
        nodes.push(
          <Button key="export" variant="dangerSolid" onClick={variant.onExportNotebook}>
            {t('state.exportFromMemory')}
          </Button>,
        );
      }
      if (variant.onRetry) {
        nodes.push(
          <Button key="retry" variant="secondary" onClick={variant.onRetry}>
            {t('state.retry')}
          </Button>,
        );
      }
      return nodes;
    }
    case 'storageAlmostFull': {
      const nodes: JSX.Element[] = [];
      if (variant.onManageStorage) {
        nodes.push(
          <Button key="manage" variant="primary" onClick={variant.onManageStorage}>
            {t('state.manageStorage')}
          </Button>,
        );
      }
      if (variant.onDismiss) {
        nodes.push(
          <Button key="dismiss" variant="ghost" onClick={variant.onDismiss}>
            {t('common.dismiss')}
          </Button>,
        );
      }
      return nodes;
    }
    case 'updateReady':
      return [
        <Button key="reload" variant="primary" onClick={variant.onReload}>
          {t('state.reload')}
        </Button>,
        <Button key="later" variant="ghost" onClick={variant.onLater}>
          {t('state.later')}
        </Button>,
      ];
    case 'readOnly':
      return variant.onExportPdf
        ? [
            <Button key="exportPdf" variant="secondary" onClick={variant.onExportPdf}>
              {t('state.exportPdf')}
            </Button>,
          ]
        : [];
    case 'anotherTab':
      return [
        <Button key="reload" variant="primary" onClick={variant.onReload}>
          {t('state.reload')}
        </Button>,
      ];
    case 'notice': {
      if (!variant.actions) {
        return [];
      }
      return variant.actions.map((action, index) => {
        const defaultVariant: ButtonVariant =
          index === 0 ? (variant.tone === 'danger' ? 'dangerSolid' : 'primary') : 'ghost';
        return (
          <Button
            key={`${String(index)}:${action.label}`}
            variant={action.variant ?? defaultVariant}
            onClick={action.onPress}
          >
            {action.label}
          </Button>
        );
      });
    }
    default: {
      const exhaustive: never = variant;
      return exhaustive;
    }
  }
}

/**
 * Critical & system SafetyBanner (components.md D2.4, ARCH §8, D2f R1/R2).
 * - Fixed variants (`cantSave`, `storageAlmostFull`, `updateReady`, `readOnly`, `anotherTab`) own
 *   their catalog copy and icon.
 * - `notice` renders feature-owned slot banners (`editor.banner` fills such as B8 resume recording
 *   or B11w sync notices) with caller-translated strings, zero to two actions, and `data-notice-id`.
 * - `role="alert"` (used by `cantSave` and `notice` with `role: 'alert'`) is reserved for data-loss
 *   risk and does not call `announce()`; all other variants use `role="region"` + polite `announce()`.
 */
export function SafetyBanner({ variant, className }: SafetyBannerProps): JSX.Element {
  const meta = resolveMeta(variant);
  const actions = renderActions(variant);

  useEffect(() => {
    if (!meta.isAlert) {
      announce(meta.title);
    }
  }, [meta.isAlert, meta.title]);

  return (
    <div
      data-safety-banner={variant.kind}
      data-notice-id={variant.kind === 'notice' ? variant.id : undefined}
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

      {actions.length > 0 ? <div className={styles.bannerActions}>{actions}</div> : null}
    </div>
  );
}
