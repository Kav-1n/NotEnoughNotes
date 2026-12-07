/**
 * The `menu.context` action and its host (B3s item 11): a long-press or right-click opens the canvas menu at the
 * pointer. Rows render only when their action is registered; each gets the pointer as `point`.
 */
import { useSyncExternalStore, type JSX } from 'react';
import type { Action } from '@/engine/actions/types';
import { ContextMenu, type ContextMenuGroup } from '@/ui/overlays';
import type { IconName } from '@/ui/icons';
import { t } from '@/ui/strings';
import { useServices } from '@/app/services/context';

interface MenuState {
  readonly open: boolean;
  readonly point: { readonly x: number; readonly y: number } | null;
}

let state: MenuState = { open: false, point: null };
const listeners = new Set<() => void>();
function setState(next: MenuState): void {
  state = next;
  for (const l of listeners) l();
}

/** The action that opens the canvas menu. Registered by the app composition (`installs.ts`). */
export const canvasMenuAction: Action<undefined> = {
  id: 'menu.context',
  group: 'edit',
  title: t('editor.contextMenu'),
  enabled: () => true,
  run: (ctx) => {
    setState({ open: true, point: ctx.point ?? null });
  },
};

const ROWS: readonly { id: string; label: () => string; icon: IconName }[] = [
  { id: 'edit.paste', label: () => t('selection.paste'), icon: 'clipboard-paste' },
  { id: 'text.insertAt', label: () => t('editor.insertTextBox'), icon: 'file-text' },
  { id: 'image.insert', label: () => t('editor.insertImage'), icon: 'copy' },
  { id: 'page.insertAfter', label: () => t('editor.addPage'), icon: 'chevron-right' },
  { id: 'page.paperTemplate', label: () => t('editor.paperTemplate'), icon: 'layers' },
];

export function CanvasContextMenu(): JSX.Element | null {
  const services = useServices();
  const snap = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
  useSyncExternalStore(
    (cb) => services.actions.subscribe(cb),
    () => services.actions.list().length,
  );
  if (!snap.open) return null;
  const point = snap.point ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const ctx = { screen: 'editor', source: 'menu', point } as const;
  const close = (): void => {
    setState({ open: false, point: null });
  };
  const items = ROWS.filter((r) => services.actions.get(r.id) !== undefined).map((r) => ({
    id: r.id,
    label: r.label(),
    icon: r.icon,
    disabled: services.actions.get(r.id)?.enabled(ctx as never) !== true,
    onSelect: () => {
      void services.actions.invoke(r.id, ctx);
    },
  }));
  const groups: ContextMenuGroup[] = [{ id: 'canvas', items }];
  const radial = services.actions.get('palette.radial') !== undefined;
  const left = Math.max(8, Math.min(point.x, window.innerWidth - 248));
  const top = Math.max(8, Math.min(point.y, window.innerHeight - 320));
  return (
    <div style={{ position: 'fixed', left, top, zIndex: 20 }}>
      <ContextMenu
        open
        onClose={close}
        label={t('editor.contextMenu')}
        groups={groups}
        topSlot={
          radial ? (
            <button
              type="button"
              onClick={() => {
                close();
                void services.actions.invoke('palette.radial', ctx);
              }}
            >
              {t('editor.radialPalette')}
            </button>
          ) : undefined
        }
      />
    </div>
  );
}
