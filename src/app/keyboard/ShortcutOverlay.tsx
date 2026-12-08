/**
 * The `Gestures & shortcuts` overlay (B12 item 6, `components.md` §6.1, mockup `docs/design/mockups/shortcuts.html`,
 * PRD §6.3, AM3b). `ShortcutOverlayHost` loads it lazily while `shortcutOverlayState` is open; `⌘/`, the editor's
 * More menu and B9's Library button open it.
 *
 * The Keyboard tab lists every live action that declares a shortcut plus the PRD §6.3 descriptor rows; the Touch &
 * Pencil tab shows the user's live gesture and Pencil settings, so it never documents a gesture that is turned off.
 */
import { useId, useMemo, useRef, useState, useSyncExternalStore, type JSX } from 'react';
import type { Shortcut } from '@/engine/actions';
import { announce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import { useOverlayBehavior } from '@/ui/overlays';
import { Button, IconButton, KbdKeycap, SearchField, SegmentedControl } from '@/ui/primitives';
import { t } from '@/ui/strings';
// The overlay's rows are editor-catalogue keys (`// region B12` of src/ui/strings/editor.ts). This lazy chunk also
// opens over the Library, so it registers that catalogue itself (idempotent; P1, scripts/catalogue-guards.test.ts).
import '@/ui/strings/registerEditor';
import { type AppServices, useServices } from '../services';
import { formatShortcut } from './format';
import styles from './ShortcutOverlay.module.css';
import {
  closeShortcutOverlay,
  setShortcutOverlayTab,
  type ShortcutOverlayTab,
  useShortcutOverlayState,
} from './shortcutOverlayState';
import {
  buildKeyboardSections,
  buildTouchPencilSections,
  type GestureSection,
  type KeyboardSection,
} from './shortcutRows';
import { useDeviceSetting, useGestureSettings, usePencilPrefs } from './useLiveSettings';

/** Overlay-stack id (`useOverlayBehavior`). */
export const SHORTCUT_OVERLAY_ID = 'b12.shortcuts';

/**
 * Splits sections into two columns in reading order, moving the break while it brings the first column closer to
 * half of the total height (a heading weighs about one and a half rows).
 */
export function splitColumns<T extends { readonly rows: readonly unknown[] }>(
  sections: readonly T[],
): readonly [readonly T[], readonly T[]] {
  const weight = (section: T): number => section.rows.length + 1.5;
  const half = sections.reduce((sum, section) => sum + weight(section), 0) / 2;
  let split = sections.length;
  let height = 0;
  for (const [index, section] of sections.entries()) {
    const next = height + weight(section);
    if (index > 0 && Math.abs(half - next) >= Math.abs(half - height)) {
      split = index;
      break;
    }
    height = next;
  }
  return [sections.slice(0, split), sections.slice(split)];
}

function Highlighted({
  text,
  needle,
}: {
  readonly text: string;
  readonly needle: string;
}): JSX.Element {
  const lower = text.toLocaleLowerCase();
  // Only when lower-casing keeps every index (true for the shipped English copy).
  const at = needle === '' || lower.length !== text.length ? -1 : lower.indexOf(needle);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className={styles.match}>{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

function KeyboardCategory({
  section,
  needle,
}: {
  readonly section: KeyboardSection;
  readonly needle: string;
}): JSX.Element {
  const headingId = useId();
  return (
    <section className={styles.category} aria-labelledby={headingId} data-category={section.id}>
      <h3 id={headingId} className={styles.categoryTitle}>
        {section.title}
      </h3>
      <ul className={styles.list}>
        {section.rows.map((row) => (
          <li key={row.id} className={styles.row} data-shortcut-id={row.id}>
            <span className={styles.rowTitle}>
              <Highlighted text={row.title} needle={needle} />
            </span>
            <span className={styles.keys}>
              {row.keys.map((key) => (
                <KbdKeycap key={key}>{key}</KbdKeycap>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function KeyboardPanel({ services }: { readonly services: AppServices }): JSX.Element {
  const { actions, keymap } = services;
  const { platform } = keymap;
  const store = useMemo(
    () => ({
      subscribe: (onChange: () => void) => actions.subscribe(onChange),
      list: () => actions.list(),
    }),
    [actions],
  );
  const list = useSyncExternalStore(store.subscribe, store.list, store.list);
  const [query, setQuery] = useState('');
  const format = useMemo(
    () => (shortcut: Shortcut) => formatShortcut(shortcut, platform),
    [platform],
  );
  const sections = useMemo(() => buildKeyboardSections(list, format, query), [list, format, query]);
  const [left, right] = splitColumns(sections);
  const needle = query.trim().toLocaleLowerCase();
  const noMatches = sections.length === 0;

  const onQuery = (next: string): void => {
    setQuery(next);
    // One announcement when the filter first empties the list (the app's single live region, ADR-0006 §9).
    if (!noMatches && buildKeyboardSections(list, format, next).length === 0) {
      announce(t('shortcuts.noMatches', { query: next.trim() }));
    }
  };

  return (
    <>
      <SearchField
        value={query}
        onChange={onQuery}
        label={t('shortcuts.filterLabel')}
        placeholder={t('shortcuts.searchPlaceholder')}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
      />
      {noMatches ? (
        <p className={styles.empty}>{t('shortcuts.noMatches', { query: query.trim() })}</p>
      ) : (
        <div className={styles.grid} data-testid="shortcut-grid">
          {[left, right].map((column, index) =>
            column.length === 0 ? null : (
              <div key={index === 0 ? 'left' : 'right'} className={styles.column}>
                {column.map((section) => (
                  <KeyboardCategory key={section.id} section={section} needle={needle} />
                ))}
              </div>
            ),
          )}
        </div>
      )}
    </>
  );
}

function GestureCategory({ section }: { readonly section: GestureSection }): JSX.Element {
  const headingId = useId();
  return (
    <section className={styles.category} aria-labelledby={headingId} data-category={section.id}>
      <h3 id={headingId} className={styles.categoryTitle}>
        {section.title}
      </h3>
      <ul className={styles.list}>
        {section.rows.map((row) => (
          <li
            key={row.id}
            className={styles.row}
            data-gesture-id={row.id}
            data-off={row.off ? 'true' : undefined}
          >
            <span className={styles.rowTitle}>{row.gesture}</span>
            <span className={styles.action}>{row.action}</span>
          </li>
        ))}
      </ul>
      {section.note === undefined ? null : <p className={styles.note}>{section.note}</p>}
    </section>
  );
}

function TouchPencilPanel({ services }: { readonly services: AppServices }): JSX.Element {
  const gestures = useGestureSettings(services.prefs.accessor);
  const pencil = usePencilPrefs(services.prefs.accessor);
  const oneFingerMode = useDeviceSetting(services.device, 'oneFingerMode');
  const hoverPreview = useDeviceSetting(services.device, 'hoverPreview');
  const pencilInteraction = services.bridge.caps.pencilInteraction;
  const sections = useMemo(
    () =>
      buildTouchPencilSections({
        gestures,
        pencil,
        oneFingerMode,
        hoverPreview,
        pencilInteraction,
      }),
    [gestures, pencil, oneFingerMode, hoverPreview, pencilInteraction],
  );
  const [left, right] = splitColumns(sections);
  return (
    <div className={styles.grid} data-testid="gesture-grid">
      {[left, right].map((column, index) =>
        column.length === 0 ? null : (
          <div key={index === 0 ? 'left' : 'right'} className={styles.column}>
            {column.map((section) => (
              <GestureCategory key={section.id} section={section} />
            ))}
          </div>
        ),
      )}
    </div>
  );
}

const tabLabel = (tab: ShortcutOverlayTab): string =>
  tab === 'keyboard' ? t('shortcuts.tabKeyboard') : t('shortcuts.tabTouchPencil');

export default function ShortcutOverlay(): JSX.Element {
  const services = useServices();
  const { tab } = useShortcutOverlayState();
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  // Initial focus goes to the selected tab, not the filter field, so the iPad on-screen keyboard stays down.
  useOverlayBehavior({
    id: SHORTCUT_OVERLAY_ID,
    open: true,
    onClose: closeShortcutOverlay,
    containerRef,
    trapFocus: true,
  });

  const tabs = (['keyboard', 'touch'] as const).map((value) => ({ value, label: tabLabel(value) }));

  return (
    <div
      className={styles.scrim}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeShortcutOverlay();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.sheet}
        data-testid="shortcut-overlay"
      >
        {/* Plain divs: a <header> or <footer> here would add a second banner or contentinfo landmark. */}
        <div className={styles.head}>
          <div className={styles.titleRow}>
            <span className={styles.badge}>
              <Icon name="keyboard" size={19} />
            </span>
            <h2 id={titleId} className={styles.title}>
              {t('shortcuts.title')}
            </h2>
          </div>
          <div className={styles.headControls}>
            <SegmentedControl
              roleMode="tablist"
              label={t('shortcuts.tabsLabel')}
              options={tabs}
              value={tab}
              onChange={setShortcutOverlayTab}
              className={styles.tabs ?? ''}
            />
            <IconButton
              icon="x"
              label={t('common.close')}
              onClick={closeShortcutOverlay}
              className={styles.close ?? ''}
            />
          </div>
        </div>
        {/* tabIndex 0 (WAI-ARIA APG tabs): the keyboard can focus and scroll the panel, which at 320 pt overflows and,
            on Touch & Pencil, has no control of its own (axe scrollable-region-focusable). */}
        <div
          role="tabpanel"
          aria-label={tabLabel(tab)}
          tabIndex={0}
          className={styles.body}
          data-tab={tab}
        >
          {tab === 'keyboard' ? (
            <KeyboardPanel services={services} />
          ) : (
            <TouchPencilPanel services={services} />
          )}
        </div>
        <div className={styles.foot}>
          {tab === 'keyboard' ? (
            <p className={styles.footNote}>
              {t('shortcuts.typingNote')} {t('shortcuts.reservedNote')}
            </p>
          ) : null}
          <Button variant="primary" pill className={styles.done} onClick={closeShortcutOverlay}>
            {t('common.done')}
          </Button>
        </div>
      </div>
    </div>
  );
}
