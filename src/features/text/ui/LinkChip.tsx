import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { Button } from '@/ui/primitives';
import { Popover } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { openSafeLink } from '../link';
import { textControllerOf, textStateOf } from '../state';
import styles from './LinkChip.module.css';

/** The safe-link confirmation (item 12): Open runs `openSafeLink` inside the click handler. */
export function LinkChip({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const state = textStateOf(engine);
  const controller = textControllerOf(engine);
  const snap = useSyncExternalStore(
    (cb) => (state ? state.subscribe(cb) : () => undefined),
    () => (state ? state.getSnapshot() : null),
  );
  const prompt = snap?.linkPrompt ?? null;
  if (!controller || !prompt) return null;
  const close = (): void => {
    controller.setLinkPrompt(null);
  };
  const a = prompt.anchor;
  return (
    <Popover
      open
      onClose={close}
      title={t('text.linkPrompt')}
      anchorRect={{
        left: a.x,
        top: a.y,
        right: a.x + a.w,
        bottom: a.y + a.h,
        width: a.w,
        height: a.h,
      }}
    >
      <div className={styles.body}>
        <p className={styles.label} data-testid="text-link-label">
          {prompt.label}
        </p>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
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
