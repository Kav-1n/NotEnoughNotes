import { useState, useSyncExternalStore, type JSX } from 'react';
import { Dialog, NotificationsPortal, ToastPill } from '@/ui/overlays';
import { TextField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import {
  pdfHostStore,
  type PdfErrorNotice,
  type PdfHostState,
  type PdfPasswordAsk,
  type PdfProgressState,
} from '../hostStore';
import styles from './PdfHost.module.css';

const subscribeHost = (listener: () => void): (() => void) => pdfHostStore.subscribe(listener);
const hostState = (): PdfHostState => pdfHostStore.get();
/** The progress pill stays until its operation ends: its timeout and its action do not hide it. */
const keepOpen = (): void => undefined;
const dismissError = (): void => {
  pdfHostStore.dismissError();
};

/**
 * The PDF host UI (B7 items 2 and 3, S17): the password dialog and the import pills. The pills sit one row above the
 * app's toast position (they update in place, which the app's toast queue cannot do) so both stay readable.
 */
export function PdfHostUi(): JSX.Element {
  const state = useSyncExternalStore(subscribeHost, hostState, hostState);
  return (
    <>
      {state.password !== null ? (
        <PasswordDialog key={state.password.id} ask={state.password} />
      ) : null}
      {state.progress !== null || state.error !== null ? (
        <NotificationsPortal>
          <div className={styles.pills} data-testid="pdf-host-pills">
            {state.progress !== null ? <ProgressPill progress={state.progress} /> : null}
            {state.error !== null ? <ErrorPill key={state.error.id} notice={state.error} /> : null}
          </div>
        </NotificationsPortal>
      ) : null}
    </>
  );
}

function PasswordDialog({ ask }: { readonly ask: PdfPasswordAsk }): JSX.Element {
  const [password, setPassword] = useState('');
  const submit = (): void => {
    ask.answer(password);
  };
  const cancel = (): void => {
    ask.answer(null);
  };
  return (
    <Dialog
      open
      onClose={cancel}
      onConfirm={submit}
      title={t('state.pdfPasswordTitle')}
      confirmLabel={t('state.pdfUnlock')}
      cancelLabel={t('common.cancel')}
      body={
        <form
          className={styles.passwordForm}
          data-testid="pdf-password-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {ask.filename !== null ? <p className={styles.filename}>{ask.filename}</p> : null}
          <p className={styles.note}>{t('state.pdfPasswordNote')}</p>
          <TextField
            type="password"
            name="pdf-password"
            label={t('state.pdfPasswordField')}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={password}
            onChange={(event) => {
              setPassword(event.currentTarget.value);
            }}
            {...(ask.wrong ? { error: t('state.pdfPasswordWrong') } : {})}
          />
        </form>
      }
    />
  );
}

function ProgressPill({ progress }: { readonly progress: PdfProgressState }): JSX.Element {
  const cancel = progress.cancel;
  return (
    <ToastPill
      open
      inline
      className={styles.pill ?? ''}
      icon="file-text"
      message={t('state.importProgress', { done: progress.done, total: progress.total })}
      {...(cancel !== null ? { action: { label: t('common.cancel'), onAction: cancel } } : {})}
      durationMs={0}
      onDismiss={keepOpen}
    />
  );
}

function ErrorPill({ notice }: { readonly notice: PdfErrorNotice }): JSX.Element {
  const retry = notice.retry;
  return (
    <ToastPill
      open
      inline
      className={styles.pill ?? ''}
      tone="danger"
      message={t('state.importError', { filename: notice.filename })}
      {...(retry !== null
        ? { action: { label: t('state.chooseAnotherFile'), onAction: retry } }
        : {})}
      onDismiss={dismissError}
    />
  );
}
