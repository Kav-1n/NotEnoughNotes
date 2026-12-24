import { useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import styles from './Pages.module.css';

/**
 * NEN-PULL-ADD: the sign under the end card while a finger pulls past the last page. Hidden from assistive tech (it
 * changes on every move; the card's button is the keyboard and VoiceOver way).
 */
export function PullToAddSign({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const { progress } = useSyncExternalStore(
    (cb) => engine.subscribe('pull', cb),
    () => engine.getSnapshot('pull'),
    () => engine.getSnapshot('pull'),
  );
  if (progress === null) return null;
  const ready = progress >= 1;

  return (
    <div className={styles.pullSign} aria-hidden="true" data-testid="pull-add-sign">
      <div className={styles.pullPill} data-ready={ready ? '' : undefined}>
        {/* The icon fills in as the pull grows. */}
        <span className={styles.pullIcon} style={{ opacity: 0.35 + 0.65 * progress }}>
          <Icon name={ready ? 'file-plus' : 'arrow-up'} />
        </span>
        <span>{ready ? t('editor.releaseToAddPage') : t('editor.pullToAddPage')}</span>
      </div>
    </div>
  );
}
