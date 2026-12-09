/**
 * The in-note find bar (B10 item 6; 07-search §2.1): a glass pill over the canvas with the query field, the readout,
 * previous, next and close. It renders the per-engine controller of the `'b10.find'` extension. Escape closes it
 * through the overlay stack only while focus is inside the bar, so the canvas keeps its shortcuts once focus leaves.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { ariaKeyShortcuts } from '@/engine/actions';
import type { Engine } from '@/engine/types';
import { registerOverlay } from '@/ui/overlays';
import { IconButton, SearchField } from '@/ui/primitives';
import { formatNumber, t } from '@/ui/strings';
import { findControllerOf, subscribeFindBinding, type FindController } from '../find';
import styles from './FindBar.module.css';

const NEXT_KEYS = ariaKeyShortcuts([{ key: 'g', mod: true }]);
const PREV_KEYS = ariaKeyShortcuts([{ key: 'g', mod: true, shift: true }]);
const CURRENT_MARK = '\u0001';
const TOTAL_MARK = '\u0002';

export interface FindBarProps {
  readonly engine: Engine;
  /** `'compact'` centres the bar below the compact toolbar (07 §2.1). */
  readonly widthClass: string;
}

export function FindBar({ engine, widthClass }: FindBarProps): JSX.Element | null {
  const controller = useSyncExternalStore(subscribeFindBinding, () => findControllerOf(engine));
  if (controller === null) return null;
  return <FindBarView controller={controller} compact={widthClass === 'compact'} />;
}

/** `search.hitCount` with each number in its own `<bdi>` (no string concatenation, locale order kept). */
function HitCount({
  index,
  total,
}: {
  readonly index: number;
  readonly total: number;
}): JSX.Element {
  const template = t('search.hitCount', { current: CURRENT_MARK, total: TOTAL_MARK });
  const parts: string[] = [];
  let text = '';
  for (const ch of template) {
    if (ch !== CURRENT_MARK && ch !== TOTAL_MARK) {
      text += ch;
      continue;
    }
    if (text.length > 0) parts.push(text);
    parts.push(ch);
    text = '';
  }
  if (text.length > 0) parts.push(text);
  return (
    <>
      {parts.map((part, i) =>
        part === CURRENT_MARK ? (
          <bdi key={i}>{formatNumber(index + 1)}</bdi>
        ) : part === TOTAL_MARK ? (
          <bdi key={i}>{formatNumber(total)}</bdi>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function FindBarView({
  controller,
  compact,
}: {
  readonly controller: FindController;
  readonly compact: boolean;
}): JSX.Element | null {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const rootRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const unregister = useRef<(() => void) | null>(null);

  const release = useCallback(() => {
    const off = unregister.current;
    unregister.current = null;
    off?.();
  }, []);

  const close = useCallback(() => {
    const root = rootRef.current;
    const target = returnTo.current;
    returnTo.current = null;
    release();
    controller.close();
    const fallback = root?.ownerDocument.querySelector<HTMLElement>('[data-nen-canvas]') ?? null;
    const next = target?.isConnected ? target : fallback;
    next?.focus({ preventScroll: true });
  }, [controller, release]);

  // Every `open()` (the action, a pending reveal) focuses and selects the field.
  useLayoutEffect(() => {
    if (!snap.open) return;
    const root = rootRef.current;
    if (root === null) return;
    const active = root.ownerDocument.activeElement;
    if (
      active instanceof HTMLElement &&
      !root.contains(active) &&
      active !== root.ownerDocument.body
    ) {
      returnTo.current = active;
    }
    const input = root.querySelector('input');
    input?.focus({ preventScroll: true });
    input?.select();
  }, [snap.open, snap.focusSeq]);

  useEffect(() => release, [release]);

  if (!snap.open) return null;

  const onFocus = (): void => {
    unregister.current ??= registerOverlay({ id: 'b10.find', onClose: close, returnFocusTo: null });
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;
    if (next instanceof Node && rootRef.current?.contains(next)) return;
    release();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (event.shiftKey) controller.prev();
    else controller.next();
  };

  const hasQuery = snap.query.trim().length > 0;
  const hasHits = snap.total > 0;
  return (
    <div
      ref={rootRef}
      role="search"
      aria-label={t('editor.findInNotebook')}
      className={styles.bar}
      data-compact={compact ? 'true' : undefined}
      data-find-bar="true"
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <SearchField
        value={snap.query}
        onChange={(value) => {
          controller.setQuery(value);
        }}
        label={t('editor.findInNotebook')}
        placeholder={t('search.inNotePlaceholder')}
        wrapperClassName={styles.field ?? ''}
        onKeyDown={onKeyDown}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
      />
      <span className={styles.readout} data-find-readout="true">
        {hasHits ? (
          <HitCount index={snap.index} total={snap.total} />
        ) : hasQuery && !snap.pending ? (
          t('search.noMatches')
        ) : null}
      </span>
      <IconButton
        icon="chevron-up"
        label={t('search.prevMatch')}
        aria-keyshortcuts={PREV_KEYS}
        disabled={!hasHits}
        onClick={() => {
          controller.prev();
        }}
      />
      <IconButton
        icon="chevron-down"
        label={t('search.nextMatch')}
        aria-keyshortcuts={NEXT_KEYS}
        disabled={!hasHits}
        onClick={() => {
          controller.next();
        }}
      />
      <IconButton
        icon="x"
        label={t('search.closeFind')}
        aria-keyshortcuts="Escape"
        onClick={close}
      />
    </div>
  );
}
