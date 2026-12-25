import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
} from 'react';
import type { Engine } from '@/engine';
import { PEN_PALETTE, resolveInkColor } from '@/ink/color';
import { Icon } from '@/ui/icons';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import { UI_ATTR } from '../controller';
import { textControllerOf, textStateOf } from '../state';
import { NOTE_FACES, MAX_SIZE_PT, MIN_SIZE_PT, type NoteFace } from '../style';
import styles from './FormatBar.module.css';

const FACE_KEY: Record<NoteFace, StringKeyWithoutParams> = {
  inter: 'text.faceInter',
  newsreader: 'text.faceNewsreader',
  'jetbrains-mono': 'text.faceMono',
  'patrick-hand': 'text.faceHand',
};

const KEYBOARD_DELTA_PX = 120;
const EDGE_PT = 20;
const GAP_PT = 12;
/** The move grip sits this far above the box; the bar must clear it. */
const GRIP_PX = 44;

function subscribeViewport(cb: () => void): () => void {
  const vv = window.visualViewport;
  vv?.addEventListener('resize', cb);
  window.addEventListener('resize', cb);
  return () => {
    vv?.removeEventListener('resize', cb);
    window.removeEventListener('resize', cb);
  };
}

/** The software keyboard is up when the visual viewport is clearly shorter than the layout viewport. */
function softKeyboardUp(): boolean {
  const vv = window.visualViewport;
  return vv ? window.innerHeight - vv.height > KEYBOARD_DELTA_PX : false;
}

export function FormatBar({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const state = textStateOf(engine);
  const controller = textControllerOf(engine);
  const snap = useSyncExternalStore(
    (cb) => (state ? state.subscribe(cb) : () => undefined),
    () => (state ? state.getSnapshot() : null),
  );
  const ref = useRef<HTMLDivElement>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const soft = useSyncExternalStore(subscribeViewport, softKeyboardUp, () => false);
  const editing = snap?.editing ?? null;

  useLayoutEffect(() => {
    if (!controller || editing === null || soft) return undefined;
    const place = (): void => {
      const rect = controller.anchorRect();
      const el = ref.current;
      if (!rect || !el) return;
      const h = el.offsetHeight || 52;
      const w = el.offsetWidth || 0;
      const chrome = document.querySelector('.viewport')?.getBoundingClientRect().top ?? 0;
      const above = rect.y - GRIP_PX - GAP_PT - h;
      const top = above >= Math.max(chrome, EDGE_PT) ? above : rect.y + rect.h + GAP_PT;
      const maxTop = window.innerHeight - h - EDGE_PT;
      const maxLeft = Math.max(EDGE_PT, window.innerWidth - EDGE_PT - w);
      setPos({
        top: Math.max(EDGE_PT, Math.min(top, maxTop)),
        left: Math.max(EDGE_PT, Math.min(rect.x, maxLeft)),
      });
    };
    place();
    const off = controller.onLayout(place);
    window.addEventListener('resize', place);
    return () => {
      off();
      window.removeEventListener('resize', place);
    };
  }, [controller, editing, soft]);

  if (!state || !controller || snap?.editing == null) return null;

  const buttons = (): HTMLButtonElement[] =>
    Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      controller.escape();
      return;
    }
    const items = buttons();
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Tab' && e.shiftKey && i === 0) {
      e.preventDefault();
      controller.focusEditor();
      return;
    }
    let next: HTMLButtonElement | undefined;
    if (e.key === 'ArrowRight') next = items[(i + 1) % items.length];
    else if (e.key === 'ArrowLeft') next = items[(i - 1 + items.length) % items.length];
    else if (e.key === 'Home') next = items[0];
    else if (e.key === 'End') next = items[items.length - 1];
    else return;
    next?.focus();
    e.preventDefault();
  };
  const onFocus = (): void => {
    const i = buttons().indexOf(document.activeElement as HTMLButtonElement);
    if (i >= 0) setActive(i);
  };
  let index = 0;
  const tab = (): number => (index++ === active ? 0 : -1);
  /** Bar controls run the registered actions as `source: 'toolbar'` (T14), never the controller directly. */
  const act = (id: string, args?: unknown): void => {
    controller.invoke(id, args);
  };
  const keep = (e: { preventDefault(): void }): void => {
    e.preventDefault();
  };
  const btn = (
    label: string,
    glyph: string,
    onClick: () => void,
    pressed?: boolean,
    extra?: string,
  ): JSX.Element => (
    <button
      type="button"
      className={[styles.btn, extra ?? ''].join(' ')}
      aria-label={
        label.toLowerCase().includes(glyph.toLowerCase().replace(/\.$/, ''))
          ? label
          : `${glyph} ${label}`
      }
      title={label}
      aria-pressed={pressed}
      tabIndex={tab()}
      onClick={onClick}
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
  const nextFace = (): void => {
    const i = NOTE_FACES.indexOf(snap.face);
    act('text.face', { face: NOTE_FACES[(i + 1) % NOTE_FACES.length] ?? 'inter' });
  };
  return (
    <div
      {...{ [UI_ATTR]: '' }}
      className={styles.bar}
      role="region"
      aria-label={t('text.formatBar')}
      data-palm-guarded="true"
      data-placement={soft ? 'keyboard' : 'box'}
      // Placed by the box, the bar moves with the page; docked over the keyboard it does not (FOCUS-CLEAR).
      data-nen-follows-page={soft ? undefined : ''}
      style={soft ? undefined : (pos ?? { visibility: 'hidden' })}
      onPointerDown={keep}
    >
      <div
        ref={ref}
        className={styles.row}
        role="toolbar"
        aria-label={t('text.formatBar')}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
      >
        {btn(
          t('text.heading1'),
          'H1',
          () => {
            act('text.blockStyle', { block: 'h1' });
          },
          snap.block === 'h1',
        )}
        {btn(
          t('text.heading2'),
          'H2',
          () => {
            act('text.blockStyle', { block: 'h2' });
          },
          snap.block === 'h2',
        )}
        {btn(
          t('text.heading3'),
          'H3',
          () => {
            act('text.blockStyle', { block: 'h3' });
          },
          snap.block === 'h3',
        )}
        {btn(
          t('text.body'),
          'P',
          () => {
            act('text.blockStyle', { block: 'paragraph' });
          },
          snap.block === 'paragraph',
        )}
        <span className={styles.sep} aria-hidden="true" />
        {btn(
          t('text.bold'),
          t('text.bold').slice(0, 1),
          () => {
            act('text.bold');
          },
          snap.marks.bold,
        )}
        {btn(
          t('text.italic'),
          t('text.italic').slice(0, 1),
          () => {
            act('text.italic');
          },
          snap.marks.italic,
        )}
        {btn(
          t('text.underline'),
          t('text.underline').slice(0, 1),
          () => {
            act('text.underline');
          },
          snap.marks.underline,
        )}
        {btn(
          t('text.strike'),
          t('text.strike').slice(0, 1),
          () => {
            act('text.strike');
          },
          snap.marks.strike,
        )}
        <span className={styles.sep} aria-hidden="true" />
        {btn(
          t('text.listBullet'),
          '•',
          () => {
            act('text.list', { kind: 'bullet' });
          },
          snap.list === 'bullet',
        )}
        {btn(
          t('text.listNumbered'),
          '1.',
          () => {
            act('text.list', { kind: 'ordered' });
          },
          snap.list === 'ordered',
        )}
        {btn(
          t('text.listCheck'),
          '☑',
          () => {
            act('text.list', { kind: 'task' });
          },
          snap.list === 'task',
        )}
        <span className={styles.sep} aria-hidden="true" />
        {btn(`${t('text.face')}: ${t(FACE_KEY[snap.face])}`, t(FACE_KEY[snap.face]), nextFace)}
        {btn(t('text.sizeDecrease'), '−', () => {
          act('text.size', { size: Math.max(MIN_SIZE_PT, snap.size - 1) });
        })}
        <span className={styles.value} aria-live="polite">
          {snap.size}
        </span>
        {btn(t('text.sizeIncrease'), '+', () => {
          act('text.size', { size: Math.min(MAX_SIZE_PT, snap.size + 1) });
        })}
        <button
          type="button"
          className={styles.btn}
          aria-label={t('text.color')}
          aria-expanded={colorOpen}
          tabIndex={tab()}
          onClick={() => {
            setColorOpen((v) => !v);
          }}
        >
          <span className={styles.swatch} style={{ background: snap.color }} />
        </button>
        {colorOpen
          ? PEN_PALETTE.map((s) => (
              <button
                key={s.id}
                type="button"
                className={styles.btn}
                aria-label={t(`color.${s.id}` as StringKeyWithoutParams)}
                aria-pressed={snap.color.toLowerCase() === s.light.toLowerCase()}
                tabIndex={tab()}
                onClick={() => {
                  act('text.color', { color: s.light });
                  setColorOpen(false);
                }}
              >
                <span
                  className={styles.swatch}
                  style={{ background: resolveInkColor(s.light, 'light', 'pen') }}
                />
              </button>
            ))
          : null}
        <button
          type="button"
          className={[styles.btn, styles.done].join(' ')}
          aria-label={t('text.formatDone')}
          tabIndex={tab()}
          onClick={() => {
            act('text.stopEditing');
          }}
        >
          <Icon name="check" size="md" />
        </button>
      </div>
    </div>
  );
}
