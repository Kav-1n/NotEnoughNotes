/**
 * The Settings card for the English handwriting model (B10 item 11; 11-settings §2.6, SRCH-2, R9). It fills B13's
 * `'settings.recognition'` slot through `bindRecognitionCard`, uses U1 components and core strings only, and imports
 * nothing from `src/app/settings/**`. States: off (privacy note and Download), missing (the key's files are gone),
 * downloading (progress and Cancel), installed (with background progress, and Remove behind a destructive Dialog),
 * and a failed or offline download (Try again). Nothing is requested before Download.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type JSX } from 'react';
import { useAnnounce } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import { Dialog, ProgressIndicator } from '@/ui/overlays';
import { Badge, Button } from '@/ui/primitives';
import { formatNumber, t } from '@/ui/strings';
import type { RecognitionClient, RecognitionState } from '../types';
import { downloadProgress, sizeLabel } from './format';
import styles from './RecognitionCard.module.css';

export interface RecognitionCardProps {
  readonly client: Pick<
    RecognitionClient,
    'state' | 'subscribe' | 'progress' | 'downloadBytes' | 'download' | 'cancel' | 'remove'
  >;
}

function errorMessage(state: RecognitionState): string | null {
  if (state.kind !== 'error') return null;
  return t(
    state.reason === 'offline' ? 'recognition.downloadOffline' : 'recognition.downloadFailed',
  );
}

export function RecognitionCard({ client }: RecognitionCardProps): JSX.Element {
  const state = useSyncExternalStore(client.subscribe, client.state, client.state);
  const progress = useSyncExternalStore(client.subscribe, client.progress, client.progress);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const titleId = useId();
  const announce = useAnnounce();
  const actionRef = useRef<HTMLButtonElement>(null);
  /** The user acted here: once the state moves on, focus its new action (the old button is gone). */
  const refocus = useRef(false);
  const previous = useRef(state.kind);
  const size = sizeLabel(client.downloadBytes);

  useEffect(() => {
    const before = previous.current;
    previous.current = state.kind;
    if (before === state.kind) return;
    const message = errorMessage(state);
    if (message !== null) announce(message);
    else if (state.kind === 'ready' && before === 'downloading') {
      announce(t('settings.hwrInstalled', { size: sizeLabel(state.model.bytes) }));
    }
    if (refocus.current) {
      refocus.current = false;
      actionRef.current?.focus();
    }
  }, [state, announce]);

  const download = (): void => {
    refocus.current = true;
    client.download().catch(() => undefined);
  };

  let icon: IconName = 'shield-check';
  let status: JSX.Element;
  let action: JSX.Element;
  switch (state.kind) {
    case 'downloading': {
      const view = downloadProgress(state.done, state.total, client.downloadBytes);
      status = (
        <div className={styles.progress}>
          <p className={styles.text}>{view.label}</p>
          <ProgressIndicator label={view.label} value={view.percent} className={styles.bar ?? ''} />
        </div>
      );
      action = (
        <Button
          ref={actionRef}
          variant="secondary"
          pill
          onClick={() => {
            refocus.current = true;
            client.cancel();
          }}
        >
          {t('common.cancel')}
        </Button>
      );
      break;
    }
    case 'ready': {
      icon = 'circle-check';
      const recognising =
        progress.total > 0
          ? t('settings.hwrRecognizing', {
              done: formatNumber(progress.done),
              total: formatNumber(progress.total),
            })
          : null;
      status = (
        <div className={styles.progress}>
          <Badge icon="check" tone="success">
            {t('settings.hwrInstalled', { size: sizeLabel(state.model.bytes) })}
          </Badge>
          {recognising !== null ? (
            <>
              <p className={styles.text}>{recognising}</p>
              <ProgressIndicator
                label={recognising}
                value={(progress.done / progress.total) * 100}
                className={styles.bar ?? ''}
              />
            </>
          ) : null}
        </div>
      );
      action = (
        <Button
          ref={actionRef}
          variant="danger"
          pill
          icon="trash"
          aria-disabled={removing ? 'true' : undefined}
          onClick={() => {
            if (!removing) setConfirming(true);
          }}
        >
          {t('settings.hwrRemove')}
        </Button>
      );
      break;
    }
    case 'error': {
      icon = state.reason === 'offline' ? 'cloud-off' : 'triangle-exclamation-point';
      status = <p className={styles.error}>{errorMessage(state)}</p>;
      action = (
        <Button ref={actionRef} variant="primary" pill icon="refresh-cw" onClick={download}>
          {t('settings.hwrRetry')}
        </Button>
      );
      break;
    }
    case 'off': {
      icon = state.missing ? 'circle-exclamation-point' : 'shield-check';
      status = state.missing ? (
        <p className={styles.error}>{t('recognition.modelMissing')}</p>
      ) : (
        <></>
      );
      action = (
        <Button ref={actionRef} variant="primary" pill icon="download" onClick={download}>
          {t('settings.hwrDownload', { size })}
        </Button>
      );
      break;
    }
  }

  return (
    <section className={styles.card} aria-labelledby={titleId} data-state={state.kind}>
      <div className={styles.head}>
        <Icon name={icon} size="md" className={styles.icon ?? ''} />
        <div className={styles.heading}>
          <h3 id={titleId} className={styles.title}>
            {t('settings.hwrTitle')}
          </h3>
          {state.kind === 'ready' ? null : (
            <p className={styles.note}>{t('settings.hwrPrivacyNote', { size })}</p>
          )}
        </div>
      </div>
      {status}
      <div className={styles.actions}>{action}</div>
      <Dialog
        open={confirming}
        destructive
        title={t('recognition.removeTitle')}
        body={t('recognition.removeBody')}
        confirmLabel={t('settings.hwrRemove')}
        onClose={() => {
          setConfirming(false);
        }}
        onConfirm={() => {
          setConfirming(false);
          setRemoving(true);
          refocus.current = true;
          client
            .remove()
            .catch(() => undefined)
            .finally(() => {
              setRemoving(false);
            });
        }}
      />
    </section>
  );
}
