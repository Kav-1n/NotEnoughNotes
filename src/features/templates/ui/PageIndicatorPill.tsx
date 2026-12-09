import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { Icon } from '@/ui/icons';
import type { WritingHand } from '@/ui/overlays';
import { formatNumber, t } from '@/ui/strings';
import { extensionContextOf } from '../extension';
import { templatesStateOf, type TemplatesSnapshot } from '../state';
import styles from './Pages.module.css';

export interface PageIndicatorPillProps {
  readonly engine: Engine;
  readonly notebookId: string;
  readonly widthClass: 'compact' | 'medium' | 'regular' | 'expanded' | 'wide';
  readonly hand: WritingHand;
}

const EMPTY_TEMPLATES_SNAPSHOT: TemplatesSnapshot = {
  navigatorOpen: false,
  tab: 'pages',
  gridOpen: false,
  returnTarget: null,
  paperSheetOpen: false,
  paperSheetPageId: null,
  marginShrinkConfirmPageId: null,
};

function noopSubscribe(): () => void {
  return () => undefined;
}

export function PageIndicatorPill({ engine, hand }: PageIndicatorPillProps): JSX.Element | null {
  const pageSnap = useSyncExternalStore(
    (cb) => engine.subscribe('page', cb),
    () => engine.getSnapshot('page'),
    () => engine.getSnapshot('page'),
  );
  const viewportSnap = useSyncExternalStore(
    (cb) => engine.subscribe('viewport', cb),
    () => engine.getSnapshot('viewport'),
    () => engine.getSnapshot('viewport'),
  );
  const stateHandle = templatesStateOf(engine);
  const tplSnap = useSyncExternalStore(
    (cb) => (stateHandle ? stateHandle.subscribe(cb) : noopSubscribe()),
    () => (stateHandle ? stateHandle.getSnapshot() : EMPTY_TEMPLATES_SNAPSHOT),
    () => (stateHandle ? stateHandle.getSnapshot() : EMPTY_TEMPLATES_SNAPSHOT),
  );

  if (pageSnap.total <= 0) return null;

  const ctx = extensionContextOf(engine);
  const currentNum = Math.max(1, pageSnap.index + 1);
  const totalNum = pageSnap.total;
  const currentStr = formatNumber(currentNum);
  const totalStr = formatNumber(totalNum);
  const zoomPct = Math.round(viewportSnap.zoom * 100);
  const fitZoom = ctx?.camera.fitWidthZoom() ?? viewportSnap.zoom;
  const showZoom = !viewportSnap.fitWidth && Math.abs(viewportSnap.zoom - fitZoom) > 0.01;

  const toggleNavigator = (): void => {
    void ctx?.actions.invoke('page.navigatorToggle', {
      screen: 'editor',
      source: 'toolbar',
    });
  };

  const jumpBack = (): void => {
    if (!tplSnap.returnTarget) return;
    void ctx?.actions.invoke(
      'page.goTo',
      { screen: 'editor', source: 'toolbar' },
      { pageId: tplSnap.returnTarget.pageId, recordReturn: false },
    );
  };

  return (
    <div
      className={[styles.indicatorWrap, hand === 'left' ? styles.indicatorWrapLeftHand : '']
        .filter(Boolean)
        .join(' ')}
      data-pen-active="guard"
      data-testid="page-indicator-wrap"
    >
      <button
        type="button"
        className={styles.indicatorPill}
        aria-label={
          showZoom
            ? t('editor.pageIndicatorZoomA11y', {
                current: currentStr,
                total: totalStr,
                zoom: formatNumber(zoomPct),
              })
            : t('editor.pageIndicatorA11y', { current: currentStr, total: totalStr })
        }
        aria-expanded={tplSnap.navigatorOpen}
        onClick={toggleNavigator}
      >
        <Icon name="panel-right" size="sm" />
        <span>
          <bdi>{t('editor.pageIndicator', { current: currentStr, total: totalStr })}</bdi>
          {showZoom ? ` · ${formatNumber(zoomPct)}%` : ''}
        </span>
      </button>
      {tplSnap.returnTarget !== null && (
        <button type="button" className={styles.returnPill} onClick={jumpBack}>
          <Icon name="chevron-left" size="sm" />
          <span>
            {t('editor.backToPage', { page: formatNumber(tplSnap.returnTarget.pageNumber) })}
          </span>
        </button>
      )}
    </div>
  );
}
