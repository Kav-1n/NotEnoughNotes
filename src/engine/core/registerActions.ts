import type { Action, ActionRegistry } from '../actions';
import { BALLPOINT_ID } from '../builtin/ballpoint';
import { ZOOM_STEP } from '../camera/constants';
import type { EngineHistory } from '../history/engineHistory';
import type { CameraApi, EngineStrings, PagesApi, ToolId, Unsubscribe } from '../types';

interface EngineActionOptions {
  readonly actions: ActionRegistry;
  readonly strings: EngineStrings;
  readonly camera: CameraApi;
  readonly pages: PagesApi;
  readonly history: EngineHistory;
  readonly enabled: () => boolean;
  readonly readOnly: () => boolean;
  readonly activeId: () => ToolId | null;
  readonly select: (id: ToolId) => boolean;
}

export function registerEngineActions(options: EngineActionOptions): Unsubscribe[] {
  const { actions, strings, camera, pages, history, enabled, readOnly, activeId, select } = options;
  const list: Action[] = [
    {
      id: 'history.undo',
      group: 'history',
      title: strings.undo,
      icon: 'undo-2',
      inEditable: true,
      shortcuts: [{ key: 'z', mod: true }],
      enabled: () =>
        enabled() && !readOnly() && history.snapshot().canUndo && !history.snapshot().busy,
      run: () => {
        history.undo();
      },
    },
    {
      id: 'history.redo',
      group: 'history',
      title: strings.redo,
      icon: 'redo-2',
      inEditable: true,
      shortcuts: [{ key: 'z', mod: true, shift: true }],
      enabled: () =>
        enabled() && !readOnly() && history.snapshot().canRedo && !history.snapshot().busy,
      run: () => {
        history.redo();
      },
    },
    {
      id: 'tool.select:ballpoint',
      group: 'tools',
      title: strings.ballpoint,
      icon: 'pen',
      enabled: () => enabled() && !readOnly(),
      checked: () => activeId() === BALLPOINT_ID,
      run: () => {
        select(BALLPOINT_ID);
      },
    },
    {
      id: 'view.zoomIn',
      group: 'view',
      title: strings.zoomIn,
      shortcuts: [
        { key: '=', mod: true },
        { key: '+', mod: true },
      ],
      enabled: () => enabled() && camera.zoom() < camera.maxZoom(),
      run: ({ point }) => {
        camera.zoomBy(ZOOM_STEP, point);
      },
    },
    {
      id: 'view.zoomOut',
      group: 'view',
      title: strings.zoomOut,
      shortcuts: [{ key: '-', mod: true }],
      enabled: () => enabled() && camera.zoom() > camera.minZoom(),
      run: ({ point }) => {
        camera.zoomBy(1 / ZOOM_STEP, point);
      },
    },
    {
      id: 'view.zoomFit',
      group: 'view',
      title: strings.zoomFit,
      shortcuts: [{ key: '0', mod: true }],
      enabled,
      run: () => {
        camera.fitWidth();
      },
    },
    {
      id: 'view.zoom100',
      group: 'view',
      title: strings.zoom100,
      enabled,
      run: ({ point }) => {
        camera.setZoom(1, point);
      },
    },
    { id: 'none', group: 'app', title: strings.none, enabled, run: () => undefined },
  ];
  for (const [offset, suffix, title, pageKey, arrowKey] of [
    [1, 'next', strings.pageNext, 'PageDown', 'ArrowDown'],
    [-1, 'prev', strings.pagePrev, 'PageUp', 'ArrowUp'],
  ] as const) {
    const target = () => pages.list()[pages.indexOf(pages.currentId() ?? '') + offset];
    list.push({
      id: `page.${suffix}`,
      group: 'pages',
      title,
      shortcuts: [{ key: pageKey }, { key: arrowKey, alt: true }],
      enabled: () => enabled() && target() !== undefined,
      run() {
        const page = target();
        if (page) pages.scrollToPage(page.id, { smooth: true });
      },
    });
  }
  return list.map((action) => actions.register(action));
}
