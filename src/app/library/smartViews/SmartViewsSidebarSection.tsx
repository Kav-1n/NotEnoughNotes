import { useId, useState } from 'react';
import type { NotebookEntry, SmartViewRecord } from '@/model';
import { Icon } from '@/ui/icons';
import { ContextMenu, Popover, type AnchorRect } from '@/ui/overlays';
import { IconButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { formatNumber } from '@/ui/strings/format';
import { formatRoute, type Route } from '../../router';
import { evaluateSmartView } from './evaluate';
import styles from './SmartViews.module.css';

export interface SmartViewsSidebarSectionProps {
  readonly smartViews: readonly SmartViewRecord[];
  readonly activeNotebooks: readonly NotebookEntry[];
  readonly nowMs: number;
  readonly route: Route;
  readonly readOnly: boolean;
  readonly navigate: (route: Route) => void;
  readonly onCreate: () => void;
  readonly onEdit: (view: SmartViewRecord) => void;
  readonly onRename: (view: SmartViewRecord) => void;
  readonly onDelete: (view: SmartViewRecord) => void;
}

function rectOf(el: Element): AnchorRect {
  const r = el.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

export function SmartViewsSidebarSection({
  smartViews,
  activeNotebooks,
  nowMs,
  route,
  readOnly,
  navigate,
  onCreate,
  onEdit,
  onRename,
  onDelete,
}: SmartViewsSidebarSectionProps) {
  const headingId = useId();
  const [menu, setMenu] = useState<{
    readonly view: SmartViewRecord;
    readonly anchorRect: AnchorRect;
  } | null>(null);
  const activeViewId = route.kind === 'view' ? route.viewId : undefined;

  return (
    <>
      <div className={styles.sectionHead}>
        <h2 id={headingId}>{t('library.smartViewsHeading')}</h2>
        <IconButton
          icon="plus"
          label={t('library.newSmartView')}
          disabled={readOnly}
          onClick={onCreate}
        />
      </div>
      {smartViews.length > 0 && (
        <div className={styles.list} role="list" aria-labelledby={headingId}>
          {smartViews.map((sv) => {
            const count = evaluateSmartView(sv, activeNotebooks, { nowMs }).length;
            const target: Route = { kind: 'view', viewId: sv.id };
            const selected = activeViewId === sv.id;
            return (
              <div key={sv.id} role="listitem" className={styles.row}>
                <a
                  href={formatRoute(target)}
                  className={styles.rowLink}
                  aria-current={selected ? 'page' : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(target);
                  }}
                  onContextMenu={(event) => {
                    if (readOnly) return;
                    event.preventDefault();
                    setMenu({
                      view: sv,
                      anchorRect: {
                        left: event.clientX,
                        top: event.clientY,
                        right: event.clientX,
                        bottom: event.clientY,
                        width: 0,
                        height: 0,
                      },
                    });
                  }}
                >
                  <Icon name="list-filter" />
                  <span>{sv.name}</span>
                  <small>{formatNumber(count)}</small>
                </a>
                <IconButton
                  icon="ellipsis"
                  label={t('library.smartViewMenuA11y', { name: sv.name })}
                  aria-haspopup="menu"
                  disabled={readOnly}
                  onClick={(event) => {
                    setMenu({ view: sv, anchorRect: rectOf(event.currentTarget) });
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
      {menu !== null && (
        <Popover
          open
          title={menu.view.name}
          showHeader={false}
          anchorRect={menu.anchorRect}
          onClose={() => {
            setMenu(null);
          }}
        >
          <ContextMenu
            open
            inline
            label={t('library.smartViewMenuA11y', { name: menu.view.name })}
            onClose={() => {
              setMenu(null);
            }}
            groups={[
              {
                id: 'smart-view-actions',
                items: [
                  {
                    id: 'edit',
                    label: t('library.editSmartViewEllipsis'),
                    icon: 'list-filter',
                    onSelect: () => {
                      const target = menu.view;
                      setMenu(null);
                      onEdit(target);
                    },
                  },
                  {
                    id: 'rename',
                    label: t('library.renameSmartViewEllipsis'),
                    icon: 'pencil',
                    onSelect: () => {
                      const target = menu.view;
                      setMenu(null);
                      onRename(target);
                    },
                  },
                  {
                    id: 'delete',
                    label: t('library.deleteSmartViewEllipsis'),
                    icon: 'trash',
                    danger: true,
                    onSelect: () => {
                      const target = menu.view;
                      setMenu(null);
                      onDelete(target);
                    },
                  },
                ],
              },
            ]}
          />
        </Popover>
      )}
    </>
  );
}
