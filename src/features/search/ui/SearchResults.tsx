/**
 * Library search results (B10 item 5; 07-search §1, §3). Rendered by B9's provider seam in place of the collection
 * while the Library search field holds a query. Uses core strings and icons only: it loads from the Library, so it
 * never imports the editor catalogue.
 */
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type JSX,
  type MouseEvent,
} from 'react';
import { useAnnounce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { EmptyState, ProgressIndicator } from '@/ui/overlays';
import { Button, SegmentedControl } from '@/ui/primitives';
import { formatBytes, formatNumber, t, tPlural } from '@/ui/strings';
import { setPendingReveal } from '../reveal';
import type {
  QueryResult,
  SearchFilter,
  SearchHit,
  SearchResultsDeps,
  SearchResultsProps,
  TextRange,
} from '../types';
import styles from './SearchResults.module.css';

/** Rows rendered per filter (counts still cover every hit). */
export const RESULTS_LIMIT = 150;
/** B9's announce delay: one polite announcement once typing settles. */
export const RESULTS_ANNOUNCE_MS = 250;

const MB = 1_000_000;

type GroupId = 'notebooks' | 'textPdf' | 'handwriting';

const GROUPS: readonly {
  readonly id: GroupId;
  readonly label: 'search.groupNotebooks' | 'search.groupTextPdf' | 'search.groupHandwriting';
  readonly match: (hit: SearchHit) => boolean;
}[] = [
  {
    id: 'notebooks',
    label: 'search.groupNotebooks',
    match: (hit) => hit.kind === 'notebook',
  },
  {
    id: 'textPdf',
    label: 'search.groupTextPdf',
    match: (hit) => hit.source === 'typed' || hit.source === 'pdf',
  },
  {
    id: 'handwriting',
    label: 'search.groupHandwriting',
    match: (hit) => hit.source === 'hwr',
  },
];

const SOURCE_LABEL = {
  typed: 'search.sourceTyped',
  pdf: 'search.sourcePdf',
  hwr: 'search.sourceHandwriting',
} as const;

/**
 * The editor route of a hit (07 §1.2: a tap opens `#/n/<notebookId>?page=<pageId>`). Mirrors the router's
 * `formatRoute({ kind: 'editor' })` (ia.md), which a feature may not import.
 */
export function hitHref(hit: Pick<SearchHit, 'notebookId' | 'pageId'>): string {
  const base = `#/n/${encodeURIComponent(hit.notebookId)}`;
  return hit.pageId !== undefined && hit.pageId.length > 0
    ? `${base}?page=${encodeURIComponent(hit.pageId)}`
    : base;
}

/** Whole megabytes of the manifest's download total (R7 `{size}`). */
export function sizeLabel(bytes: number): string {
  return formatBytes(Math.max(1, Math.round(bytes / MB)) * MB);
}

/** The snippet as text runs, with `<mark>` around each range (07 §1.2: never colour alone, bold too). */
export function Highlighted({
  text,
  ranges,
}: {
  readonly text: string;
  readonly ranges: readonly TextRange[];
}): JSX.Element {
  const parts: JSX.Element[] = [];
  let cursor = 0;
  for (const range of ranges) {
    const start = Math.max(cursor, Math.min(range.start, text.length));
    const end = Math.max(start, Math.min(range.end, text.length));
    if (start > cursor) {
      parts.push(<span key={`t${String(cursor)}`}>{text.slice(cursor, start)}</span>);
    }
    if (end > start) {
      parts.push(
        <mark key={`m${String(start)}`} className={styles.mark}>
          {text.slice(start, end)}
        </mark>,
      );
    }
    cursor = end;
  }
  if (cursor < text.length) {
    parts.push(<span key={`t${String(cursor)}`}>{text.slice(cursor)}</span>);
  }
  return <bdi>{parts}</bdi>;
}

function useStore<T>(subscribe: (listener: () => void) => () => void, get: () => T): T {
  return useSyncExternalStore(subscribe, get, get);
}

const noopSubscribe = (): (() => void) => () => undefined;

function useLibraryVersion(deps: SearchResultsDeps): number {
  const [version, setVersion] = useState(0);
  useEffect(
    () =>
      deps.library.accessor.observe(() => {
        setVersion((v) => v + 1);
      }),
    [deps.library.accessor],
  );
  return version;
}

function folderTrail(deps: SearchResultsDeps, folderId: string | null): readonly string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let current = folderId;
  while (current !== null && !seen.has(current) && names.length < 8) {
    seen.add(current);
    const folder = deps.library.accessor.folders.get(current);
    if (!folder) break;
    names.unshift(folder.name);
    current = folder.parent;
  }
  return names;
}

interface RowProps {
  readonly hit: SearchHit;
  readonly deps: SearchResultsDeps;
  readonly query: string;
  readonly open: SearchResultsProps['open'];
}

function ResultRow({ hit, deps, query, open }: RowProps): JSX.Element | null {
  const entry = deps.library.accessor.notebooks.get(hit.notebookId);
  if (!entry) return null;
  const trail = folderTrail(deps, entry.folder);
  const color = hit.kind === 'notebook' ? (deps.coverColor?.(entry.cover) ?? null) : null;
  const titleHit = hit.source === 'title';
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    // A modified click keeps the browser's own link behaviour (new tab or window), as B9's notebook cards do.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (hit.pageId !== undefined) {
      setPendingReveal({ notebookId: hit.notebookId, pageId: hit.pageId, query });
    }
    open(hit.notebookId, hit.pageId);
  };
  // A link, like the collection's cards it replaces: the row navigates, and links are what assistive technology and
  // B9's tests look for in the Library.
  return (
    <li className={styles.item}>
      <a href={hitHref(hit)} className={styles.row} onClick={onClick}>
        <span
          className={color === null ? styles.thumbPaper : styles.thumbCover}
          style={color === null ? undefined : { background: color }}
          aria-hidden="true"
        >
          {hit.pageNo !== undefined ? <bdi>{formatNumber(hit.pageNo)}</bdi> : null}
        </span>
        <span className={styles.text}>
          <span className={styles.title}>
            {titleHit ? (
              <Highlighted text={hit.snippet} ranges={hit.ranges} />
            ) : (
              <bdi>{entry.title}</bdi>
            )}
          </span>
          <span className={styles.meta}>
            {trail.map((name, index) => (
              <span key={`${String(index)}:${name}`} className={styles.crumb}>
                <bdi>{name}</bdi>
                <Icon name="chevron-right" size="sm" className={styles.crumbSep ?? ''} />
              </span>
            ))}
            {hit.pageNo !== undefined ? (
              <span className={styles.page}>
                {t('search.pageBadge', { page: formatNumber(hit.pageNo) })}
              </span>
            ) : null}
          </span>
          {titleHit ? null : (
            <span className={styles.snippet}>
              <Highlighted text={hit.snippet} ranges={hit.ranges} />
            </span>
          )}
        </span>
        {hit.source === 'typed' || hit.source === 'pdf' || hit.source === 'hwr' ? (
          <span className={hit.source === 'hwr' ? styles.pillInk : styles.pill}>
            {t(SOURCE_LABEL[hit.source])}
          </span>
        ) : (
          <Icon name="chevron-right" size="md" className={styles.chevron ?? ''} />
        )}
      </a>
    </li>
  );
}

function HwrBanner({ deps }: { readonly deps: SearchResultsDeps }): JSX.Element | null {
  const recognition = deps.recognition;
  const subscribe = recognition?.subscribe ?? noopSubscribe;
  // Primitive snapshots, so a `state()` that is not cached cannot loop `useSyncExternalStore`.
  const kind = useStore(subscribe, () => recognition?.state().kind ?? 'none');
  const done = useStore(subscribe, () => recognition?.state().done ?? 0);
  const total = useStore(subscribe, () => recognition?.state().total ?? 0);
  if (!recognition) return null;
  const size = sizeLabel(recognition.downloadBytes);
  if (kind === 'downloading') {
    const whole = total > 0 ? total : recognition.downloadBytes;
    const label = t('settings.hwrDownloading', {
      done: formatNumber(Math.floor(done / MB)),
      total: formatNumber(Math.round(whole / MB)),
    });
    return (
      <section className={styles.banner} aria-label={t('search.groupHandwriting')}>
        <Icon name="download" size="md" className={styles.bannerIcon ?? ''} />
        <div className={styles.bannerBody}>
          <p className={styles.bannerText}>{label}</p>
          <ProgressIndicator label={label} value={whole > 0 ? (done / whole) * 100 : 0} />
        </div>
      </section>
    );
  }
  if (kind !== 'off' && kind !== 'error') return null;
  return (
    <section className={styles.banner} aria-label={t('search.groupHandwriting')}>
      <Icon name="shield-check" size="md" className={styles.bannerIcon ?? ''} />
      <div className={styles.bannerBody}>
        <p className={styles.bannerText}>{t('search.hwrOptInPrompt', { size })}</p>
        <Button
          variant="secondary"
          pill
          icon="download"
          onClick={() => {
            recognition.download().catch(() => undefined);
          }}
        >
          {t('settings.hwrDownload', { size })}
        </Button>
      </div>
    </section>
  );
}

function announcement(result: QueryResult, filter: SearchFilter, query: string): string {
  const count = result.counts[filter];
  if (count === 0) return t('library.emptySearchTitle', { query });
  const notebooks = new Set(result.hits.map((hit) => hit.notebookId)).size;
  return tPlural(
    count,
    {
      one: 'search.resultsAnnounceOne',
      other: notebooks === 1 ? 'search.resultsAnnounceOneNotebook' : 'search.resultsAnnounce',
    },
    { count: formatNumber(count), notebooks: formatNumber(notebooks) },
  );
}

export function SearchResults({
  query,
  open,
  deps,
}: SearchResultsProps & { readonly deps: SearchResultsDeps }): JSX.Element {
  const term = query.trim();
  const announce = useAnnounce();
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [current, setCurrent] = useState<{
    readonly key: string;
    readonly result: QueryResult;
  } | null>(null);
  // A primitive snapshot: any `status()` object identity is safe for `useSyncExternalStore`.
  const indexing = useStore(deps.search.subscribe, () => deps.search.status().indexing);
  const recognitionKind = useStore(deps.recognition?.subscribe ?? noopSubscribe, () =>
    deps.recognition ? deps.recognition.state().kind : 'none',
  );
  useLibraryVersion(deps);

  const key = `${term}\u0000${filter}`;
  useEffect(() => {
    if (term === '') return undefined;
    let live = true;
    const run = (): void => {
      deps.search.query(term, { filter, limit: RESULTS_LIMIT }).then(
        (result) => {
          if (live && result) setCurrent({ key, result });
        },
        () => undefined,
      );
    };
    run();
    const off = deps.search.subscribeIndex(run);
    return () => {
      live = false;
      off();
    };
  }, [deps.search, key, term, filter]);

  const settled = current?.key === key ? current.result : null;
  const message = settled ? announcement(settled, filter, term) : null;
  // One polite announcement per settled query or filter (B9's delay), and again only when an index update changes
  // what it would say; a newer keystroke cancels the pending one.
  const settledKey = settled ? key : null;
  useEffect(() => {
    if (settledKey === null || message === null) return undefined;
    const timer = window.setTimeout(() => {
      announce(message);
    }, RESULTS_ANNOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [announce, settledKey, message]);

  const shown = settled ?? current?.result ?? null;
  const groups = useMemo(
    () =>
      shown
        ? GROUPS.map((group) => ({ ...group, hits: shown.hits.filter(group.match) })).filter(
            (group) => group.hits.length > 0,
          )
        : [],
    [shown],
  );
  const counts = shown?.counts ?? { all: 0, notebooks: 0, textPdf: 0, handwriting: 0 };
  const hwrOff = recognitionKind === 'off' || recognitionKind === 'error';

  return (
    <div className={styles.root}>
      <div className={styles.filters}>
        <SegmentedControl<SearchFilter>
          className={styles.segments ?? ''}
          label={t('search.filterLabel')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('search.filterAll', { count: formatNumber(counts.all) }) },
            {
              value: 'notebooks',
              label: t('search.filterNotebooks', { count: formatNumber(counts.notebooks) }),
            },
            {
              value: 'textPdf',
              label: t('search.filterTextPdf', { count: formatNumber(counts.textPdf) }),
            },
            {
              value: 'handwriting',
              label: t('search.filterHandwriting', { count: formatNumber(counts.handwriting) }),
            },
          ]}
        />
      </div>
      {indexing ? (
        <p className={styles.indexing} role="status">
          <Icon name="refresh-cw" size="sm" />
          <span>{t('search.indexing')}</span>
        </p>
      ) : null}
      {shown?.hits.length === 0 ? (
        <EmptyState
          icon="search"
          title={t('library.emptySearchTitle', { query: term })}
          body={t('library.emptySearchBody')}
          actions={hwrOff ? <p className={styles.hint}>{t('search.emptyHwrHint')}</p> : null}
        />
      ) : null}
      {shown?.partial && shown.hits.length > 0 ? (
        <p className={styles.partial}>{t('search.partialMatches')}</p>
      ) : null}
      {groups.map((group) => (
        <section key={group.id} className={styles.group} aria-labelledby={`b10-group-${group.id}`}>
          <h2 id={`b10-group-${group.id}`} className={styles.groupTitle}>
            <span>{t(group.label)}</span>
            <span className={styles.count}>
              <bdi>{formatNumber(counts[group.id])}</bdi>
            </span>
          </h2>
          <ul className={styles.list}>
            {group.hits.map((hit) => (
              <ResultRow key={hit.id} hit={hit} deps={deps} query={term} open={open} />
            ))}
          </ul>
        </section>
      ))}
      {shown ? <HwrBanner deps={deps} /> : null}
    </div>
  );
}
