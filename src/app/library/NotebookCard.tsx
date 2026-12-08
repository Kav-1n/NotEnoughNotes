import { createElement, useSyncExternalStore, type DragEvent, type MouseEvent } from 'react';
import type { NotebookEntry, TagRecord } from '@/model';
import { Icon, type IconName } from '@/ui/icons';
import { Button, IconButton, TagChip } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { formatNumber, formatRelativeTime } from '@/ui/strings/format';
import { formatRoute } from '../router';
import { readCover } from './covers';
import { thumbnailProvider } from './extensions';
import { CoverPreview } from './NewNotebookSheet';
import type { NotebookProblems } from './problems';
import { editedAt } from './projection';
import styles from './Library.module.css';

function relativeEdit(now: number, then: number): string {
  const minutes = Math.round((then - now) / 60_000);
  if (Math.abs(minutes) < 60) return formatRelativeTime(minutes, 'minute', { style: 'narrow' });
  if (Math.abs(minutes) < 1_440)
    return formatRelativeTime(Math.round(minutes / 60), 'hour', { style: 'narrow' });
  return formatRelativeTime(Math.round(minutes / 1_440), 'day', { style: 'narrow' });
}

export function NotebookCard({
  entry,
  tags,
  now,
  view,
  folderName,
  problems,
  recovered,
  selected,
  open,
  options,
  keep,
  move,
  quarantine,
  drag,
}: {
  readonly entry: NotebookEntry;
  readonly tags: ReadonlyMap<string, TagRecord>;
  readonly now: number;
  readonly view: 'grid' | 'list';
  readonly folderName?: string | undefined;
  readonly problems: NotebookProblems;
  readonly recovered: boolean;
  readonly selected?: boolean | undefined;
  readonly open: (event: MouseEvent) => void;
  readonly options: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly keep: () => void;
  readonly move?: (() => void) | undefined;
  readonly quarantine: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly drag?: ((event: DragEvent<HTMLElement>) => void) | undefined;
}) {
  const Thumbnail = useSyncExternalStore(thumbnailProvider.subscribe, thumbnailProvider.get);
  const cover = readCover(entry.cover);
  const pageCount =
    entry.pageCount === 1
      ? t('library.pageCountOne')
      : t('library.pageCount', { count: formatNumber(entry.pageCount) });
  const tagsOnCard = entry.tags.flatMap((id) => {
    const tag = tags.get(id);
    return tag === undefined ? [] : [tag];
  });
  const badges: {
    text: string;
    icon: IconName;
    tone: 'info' | 'warning' | 'danger';
    action?: (event: MouseEvent<HTMLButtonElement>) => void;
    title?: string;
  }[] = [];
  if (problems.readOnly)
    badges.push({
      text: t('library.badgeReadOnly'),
      icon: 'lock',
      tone: 'info',
      title: t('state.readOnlyBanner'),
    });
  if (problems.syncUpdate)
    badges.push({ text: t('library.badgeSyncUpdate'), icon: 'refresh-cw', tone: 'warning' });
  if (problems.quarantined)
    badges.push({
      text: t('library.badgeQuarantined'),
      icon: 'triangle-exclamation-point',
      tone: 'danger',
      action: quarantine,
    });
  if (recovered)
    badges.push({ text: t('library.recoveredBadge'), icon: 'cloud-backup', tone: 'info' });

  const label = [entry.title, pageCount, ...badges.map((badge) => badge.text)].join(', ');
  return (
    <article
      className={styles.card}
      data-view={view}
      data-selected={selected === true ? true : undefined}
      draggable={drag !== undefined}
      onDragStart={drag}
    >
      <div className={styles.preview}>
        {cover.kind === 'page1' && Thumbnail ? (
          createElement(Thumbnail, { notebookId: entry.id })
        ) : (
          <CoverPreview cover={cover} />
        )}
        {entry.starred && (
          <span className={styles.star} role="img" aria-label={t('nav.starred')}>
            <Icon name="star" size="sm" />
          </span>
        )}
      </div>
      <div className={styles.details}>
        <div className={styles.cardTitle}>
          {selected !== undefined ? (
            <button
              type="button"
              className={styles.openTarget}
              aria-pressed={selected}
              aria-label={label}
              onClick={open}
            >
              <Icon name={selected ? 'circle-check' : 'square'} size="sm" />
              {entry.title}
            </button>
          ) : (
            <a
              href={formatRoute({ kind: 'editor', notebookId: entry.id })}
              className={styles.openTarget}
              aria-label={label}
              onClick={open}
            >
              {entry.title}
            </a>
          )}
        </div>
        <div className={styles.meta}>
          {t('library.pageMeta', { pages: pageCount, edited: relativeEdit(now, editedAt(entry)) })}
        </div>
        {(view === 'list' && folderName) || tagsOnCard.length > 0 ? (
          <div className={styles.chips}>
            {view === 'list' && folderName && (
              <span className={styles.folderPill}>
                <Icon name="folder" size="sm" />
                {folderName}
              </span>
            )}
            {tagsOnCard.slice(0, 2).map((tag) => (
              <TagChip key={tag.id} label={tag.name} />
            ))}
            {tagsOnCard.length > 2 && (
              <span>{t('library.extraTags', { count: formatNumber(tagsOnCard.length - 2) })}</span>
            )}
          </div>
        ) : null}
        {badges.length > 0 && (
          <div className={styles.chips}>
            {badges.map((badge) =>
              badge.action ? (
                <button
                  key={badge.icon}
                  type="button"
                  className={styles.chipButton}
                  data-tone={badge.tone}
                  onClick={badge.action}
                >
                  <Icon name={badge.icon} size="sm" />
                  {badge.text}
                </button>
              ) : (
                <span
                  key={badge.icon}
                  className={styles.problemBadge}
                  data-tone={badge.tone}
                  title={badge.title}
                >
                  <Icon name={badge.icon} size="sm" />
                  {badge.text}
                </span>
              ),
            )}
          </div>
        )}
        {recovered && (
          <div className={styles.recovered}>
            <p>{t('library.recoveredBanner')}</p>
            <div className={styles.chips}>
              <Button onClick={keep}>{t('library.recoveredKeep')}</Button>
              {move && <Button onClick={move}>{t('library.moveToFolder')}</Button>}
            </div>
          </div>
        )}
      </div>
      {selected === undefined && (
        <IconButton
          icon="ellipsis"
          label={t('library.optionsFor', { title: entry.title })}
          className={styles.cardOptions}
          onClick={options}
        />
      )}
    </article>
  );
}
