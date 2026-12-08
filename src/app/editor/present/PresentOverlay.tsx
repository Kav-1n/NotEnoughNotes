/**
 * Presentation mode `editor.overlay` slot fill (`b14p.present`, B14p Deliverables 3 & 5).
 *
 * Registers `tool.select:laser` and `view.presentToggle` while an editor is mounted,
 * coordinates focus mode, wake lock, polite announcements, and restores the prior
 * drawing tool on every exit route (puck tap, ⌘., Escape chain, 4-finger tap, Present
 * again, toolsUiStore.reset, or unmount).
 */
import { useEffect, type JSX } from 'react';
import { getToolsRuntime } from '@/engine/tools';
import { useServices } from '@/app/services';
import { announce } from '@/ui/a11y';
import { t } from '@/ui/strings';
import { toolsUiStore } from '../tools/store';
import type { EditorOverlayProps } from '../tools/ui/ToolsOverlay';
import { LASER_ID } from './laserTool';
import { presentStore } from './store';

export function PresentOverlay({ engine }: EditorOverlayProps): JSX.Element | null {
  const services = useServices();

  useEffect(() => {
    const exitPresentation = (): void => {
      if (!presentStore.exit()) return;
      const runtime = getToolsRuntime(services.actions);
      if (runtime && engine.getSnapshot('tool').activeId === LASER_ID) {
        runtime.selectTool(runtime.settings.state.activeId);
      }
      announce(t('editor.presentationOff'));
      services.actions.changed();
    };

    const enterPresentation = (): void => {
      if (presentStore.getSnapshot().presenting) return;
      const actionCtx = { screen: 'editor', source: 'menu' } as const;
      const clearSelection = services.actions.get('selection.clear');
      if (clearSelection?.enabled(actionCtx)) {
        void services.actions.invoke('selection.clear', actionCtx);
      }
      const stopEditing = services.actions.get('text.stopEditing');
      if (stopEditing?.enabled(actionCtx)) {
        void services.actions.invoke('text.stopEditing', actionCtx);
      }

      presentStore.enter(() => services.bridge.acquireWakeLock('presenting'));
      toolsUiStore.setFocus(true);

      if (!engine.getSnapshot('status').readOnly) {
        getToolsRuntime(services.actions)?.selectTool(LASER_ID);
      }

      announce(t('editor.presentationOn'));
      services.actions.changed();
    };

    const unsubFocus = toolsUiStore.subscribe(() => {
      if (!toolsUiStore.getSnapshot().focusMode && presentStore.getSnapshot().presenting) {
        exitPresentation();
      }
    });

    const unsubStatus = engine.subscribe('status', () => {
      services.actions.changed();
    });

    const unsubTool = engine.subscribe('tool', () => {
      services.actions.changed();
    });

    const unregLaser = services.actions.register({
      id: 'tool.select:laser',
      group: 'tools',
      title: t('editor.laserPointer'),
      icon: 'laser',
      shortcuts: [{ key: 'k' }],
      enabled: () => !engine.getSnapshot('status').readOnly,
      checked: () => engine.getSnapshot('tool').activeId === LASER_ID,
      run: () => {
        const runtime = getToolsRuntime(services.actions);
        if (!runtime) return;
        if (engine.getSnapshot('tool').activeId === LASER_ID) {
          runtime.selectTool(runtime.settings.state.activeId);
        } else {
          runtime.selectTool(LASER_ID);
        }
      },
    });

    const unregPresent = services.actions.register({
      id: 'view.presentToggle',
      group: 'view',
      title: t('editor.present'),
      icon: 'presentation',
      enabled: () => true,
      checked: () => presentStore.getSnapshot().presenting,
      run: () => {
        if (presentStore.getSnapshot().presenting) {
          toolsUiStore.setFocus(false);
        } else {
          enterPresentation();
        }
      },
    });

    return () => {
      exitPresentation();
      unsubFocus();
      unsubStatus();
      unsubTool();
      unregPresent();
      unregLaser();
    };
  }, [engine, services]);

  return null;
}
