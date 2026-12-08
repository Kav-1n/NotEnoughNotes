import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { FolderRecord, TagRecord } from '@/model';
import { Wordmark } from '@/ui/brand';
import { Icon, type IconName } from '@/ui/icons';
import { useOverlayBehavior } from '@/ui/overlays';
import { Button, IconButton, TagChip } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { formatNumber } from '@/ui/strings/format';
import { formatRoute, type Route } from '../router';
import { Slot } from '../slots';
import { folderRows, type FolderProjection } from './projection';
import styles from './Library.module.css';

const views = [
  { route: { kind: 'library' }, label: 'nav.allNotebooks', icon: 'notebook' },
  { route: { kind: 'starred' }, label: 'nav.starred', icon: 'star' },
  { route: { kind: 'recent' }, label: 'nav.recent', icon: 'clock' },
  { route: { kind: 'trash' }, label: 'nav.trash', icon: 'trash' },
] as const satisfies readonly { route: Route; label: StringKeyWithoutParams; icon: IconName }[];

interface SidebarProps {
  readonly overlay: boolean;
  readonly route: Route;
  readonly folders: FolderProjection;
  readonly tags: readonly TagRecord[];
  readonly counts: { library: number; starred: number; trash: number };
  readonly search: ReactNode;
  readonly navigate: (route: Route) => void;
  readonly close: () => void;
  readonly newFolder?: (() => void) | undefined;
  readonly drop?: ((folder: FolderRecord) => void) | undefined;
  // region B9b
  readonly smartViews?: ReactNode;
  // endregion B9b
}

export function Sidebar({
  overlay,
  route,
  folders,
  tags,
  counts,
  search,
  navigate,
  close,
  newFolder,
  drop,
  // region B9b
  smartViews,
  // endregion B9b
}: SidebarProps) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const rows = folderRows(folders, closed);
  const activeFolder = route.kind === 'library' ? route.folderId : undefined;
  const tabStop =
    rows.find(({ folder }) => folder.id === (focused ?? activeFolder))?.folder.id ??
    rows[0]?.folder.id;
  useOverlayBehavior({ id, open: overlay, onClose: close, containerRef });

  function toggle(folderId: string) {
    setClosed((previous) => {
      const next = new Set(previous);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }

  function handleTreeKey(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    folder: FolderRecord,
  ) {
    let target: number | undefined;
    const hasChildren = folders.children.has(folder.id);
    switch (event.key) {
      case 'ArrowDown':
        target = index + 1;
        break;
      case 'ArrowUp':
        target = index - 1;
        break;
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = rows.length - 1;
        break;
      case 'ArrowRight':
        if (hasChildren && closed.has(folder.id)) toggle(folder.id);
        else if (hasChildren) target = index + 1;
        break;
      case 'ArrowLeft':
        if (hasChildren && !closed.has(folder.id)) toggle(folder.id);
        else if (folder.parent !== null)
          target = rows.findIndex((row) => row.folder.id === folder.parent);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (target !== undefined && target >= 0)
      treeRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[target]?.focus();
  }

  const panel = (
    <div
      ref={containerRef}
      className={styles.sidebar}
      role={overlay ? 'dialog' : undefined}
      aria-label={overlay ? t('library.navLabel') : undefined}
      aria-modal={overlay || undefined}
      tabIndex={overlay ? -1 : undefined}
    >
      <nav aria-label={t('library.navLabel')} className={styles.sidebarNav}>
        <div className={styles.sidebarBrand}>
          <Wordmark variant={overlay ? 'compact' : 'inline'} />
          {overlay && <IconButton icon="x" label={t('library.closeSidebar')} onClick={close} />}
        </div>
        {search}
        <div className={styles.navViews}>
          {views.map(({ route: target, label, icon }) => {
            const selected =
              route.kind === target.kind && !(route.kind === 'library' && route.folderId);
            const count = target.kind === 'recent' ? 0 : counts[target.kind];
            return (
              <a
                key={label}
                href={formatRoute(target)}
                className={styles.navLink}
                aria-current={selected ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  navigate(target);
                }}
              >
                <Icon name={icon} />
                <span>{t(label)}</span>
                {count > 0 && <small>{formatNumber(count)}</small>}
              </a>
            );
          })}
        </div>
        {/* region B9b */}
        {smartViews}
        {/* endregion B9b */}
        <div className={styles.sectionHead}>
          <h2 id={id + '-folders'}>{t('nav.folders')}</h2>
          {newFolder && (
            <IconButton icon="plus" label={t('library.newFolder')} onClick={newFolder} />
          )}
        </div>
        {rows.length > 0 && (
          <div role="tree" aria-labelledby={id + '-folders'} ref={treeRef} className={styles.tree}>
            {rows.map(({ folder, level }, index) => {
              const hasChildren = folders.children.has(folder.id);
              const isClosed = closed.has(folder.id);
              return (
                <button
                  key={folder.id}
                  className={`${styles.navLink ?? ''} ${styles.treeItem ?? ''}`}
                  style={{
                    marginInlineStart: `calc(var(--space-4) * ${String(Math.min(level - 1, 10))})`,
                  }}
                  type="button"
                  role="treeitem"
                  tabIndex={tabStop === folder.id ? 0 : -1}
                  aria-level={level}
                  aria-expanded={hasChildren ? !isClosed : undefined}
                  aria-selected={folder.id === activeFolder}
                  onFocus={() => {
                    setFocused(folder.id);
                  }}
                  onKeyDown={(event) => {
                    handleTreeKey(event, index, folder);
                  }}
                  onDragOver={
                    drop === undefined
                      ? undefined
                      : (event) => {
                          event.preventDefault();
                        }
                  }
                  onDrop={
                    drop === undefined
                      ? undefined
                      : (event) => {
                          event.preventDefault();
                          drop(folder);
                        }
                  }
                  onClick={() => {
                    if (hasChildren && isClosed) toggle(folder.id);
                    navigate({ kind: 'library', folderId: folder.id });
                  }}
                >
                  <Icon name={folder.id === activeFolder ? 'folder-open' : 'folder'} />
                  <span className={styles.treeLabel}>{folder.name}</span>
                  {hasChildren && (
                    <span
                      className={styles.treeDisclosure}
                      aria-hidden="true"
                      onClick={(event) => {
                        event.stopPropagation();
                        toggle(folder.id);
                      }}
                    >
                      <Icon name={isClosed ? 'chevron-right' : 'chevron-down'} size="sm" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {tags.length > 0 && (
          <>
            <h2>{t('nav.tags')}</h2>
            <div className={styles.chips}>
              {tags.map((tag) => (
                <TagChip
                  key={tag.id}
                  label={tag.name}
                  selected={route.kind === 'tag' && route.tagId === tag.id}
                  onClick={() => {
                    navigate({ kind: 'tag', tagId: tag.id });
                  }}
                />
              ))}
            </div>
          </>
        )}
        <div className={styles.sidebarFooter}>
          <Slot name="library.sync" presentation="sidebarRow" />
          <Button
            icon="settings"
            variant="ghost"
            onClick={() => {
              navigate({ kind: 'settings', section: 'general' });
            }}
          >
            {t('nav.settings')}
          </Button>
        </div>
      </nav>
    </div>
  );
  return overlay ? (
    <div
      className={styles.drawerScrim}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {panel}
    </div>
  ) : (
    panel
  );
}
