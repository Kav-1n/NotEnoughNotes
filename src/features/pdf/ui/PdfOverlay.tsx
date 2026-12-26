import { useMemo, useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { openSafeLink } from '@/features/text';
import { Icon, type IconName } from '@/ui/icons';
import { Popover } from '@/ui/overlays';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import {
  EMPTY_PDF_SNAPSHOT,
  pdfStateOf,
  type PdfBadge,
  type PdfBadgeKind,
  type PdfEditorState,
  type PdfLinkPrompt,
  type PdfSnapshot,
} from '../state';
import styles from './PdfOverlay.module.css';

const BADGE_ICON: Readonly<Record<PdfBadgeKind, IconName>> = {
  downloading: 'download',
  unavailable: 'cloud-off',
  notUploaded: 'upload',
  locked: 'lock',
};

const noSubscribe = (): (() => void) => () => undefined;
const emptySnapshot = (): PdfSnapshot => EMPTY_PDF_SNAPSHOT;

export function badgeLabel(badge: Pick<PdfBadge, 'kind' | 'device'>): string {
  switch (badge.kind) {
    case 'downloading':
      return t('blob.downloading');
    case 'unavailable':
      return t('blob.availableOnline');
    case 'notUploaded':
      return badge.device !== null
        ? t('blob.notUploadedYet', { device: badge.device })
        : t('blob.notUploadedYetUnknown');
    case 'locked':
      return t('state.pdfPasswordTitle');
  }
}

/**
 * The `b7.pdf` `'editor.overlay'` fill (B7 items 3, 4 and 6): a label on each visible PDF page whose document cannot
 * draw yet (downloading, offline, not uploaded), the unlock placeholder on locked pages and the external link chip.
 * Labels never take pointer input, so writing on those pages works as usual.
 */
export function PdfOverlay({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const state = pdfStateOf(engine);
  const subscribe = useMemo(
    () =>
      state === null
        ? noSubscribe
        : (listener: () => void): (() => void) => state.subscribe(listener),
    [state],
  );
  const getSnapshot = useMemo(
    () => (state === null ? emptySnapshot : (): PdfSnapshot => state.getSnapshot()),
    [state],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  if (state === null) return null;
  return (
    <>
      {snapshot.badges.map((badge) => (
        <PageBadge key={badge.pageId} badge={badge} state={state} />
      ))}
      {snapshot.linkPrompt !== null ? (
        <LinkPrompt prompt={snapshot.linkPrompt} state={state} />
      ) : null}
    </>
  );
}

function PageBadge({
  badge,
  state,
}: {
  readonly badge: PdfBadge;
  readonly state: PdfEditorState;
}): JSX.Element {
  const { rect } = badge;
  const label = badgeLabel(badge);
  return (
    <div
      className={styles.frame}
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      data-testid="pdf-page-badge"
      data-kind={badge.kind}
      data-page-id={badge.pageId}
      data-nen-follows-page=""
    >
      {badge.kind === 'locked' ? (
        <Button
          variant="secondary"
          pill
          icon="lock"
          className={styles.unlock}
          onClick={() => {
            void state.unlock(badge.hash);
          }}
        >
          {label}
        </Button>
      ) : (
        <span className={styles.label}>
          <Icon name={BADGE_ICON[badge.kind]} size="sm" />
          <span>{label}</span>
        </span>
      )}
    </div>
  );
}

function LinkPrompt({
  prompt,
  state,
}: {
  readonly prompt: PdfLinkPrompt;
  readonly state: PdfEditorState;
}): JSX.Element {
  const close = (): void => {
    state.closeLinkPrompt();
  };
  return (
    <Popover open onClose={close} title={t('text.linkPrompt')} anchorRect={prompt.anchor}>
      <div className={styles.linkBody}>
        <p className={styles.linkLabel} data-testid="pdf-link-label">
          {prompt.label}
        </p>
        <div className={styles.linkActions}>
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              // Inside the click: Safari opens the new tab only during the tap's user activation.
              openSafeLink(prompt.href);
              close();
            }}
          >
            {t('text.linkOpen')}
          </Button>
        </div>
      </div>
    </Popover>
  );
}
