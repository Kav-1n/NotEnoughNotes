import { useRef, useState, useSyncExternalStore, type JSX, type KeyboardEvent } from 'react';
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

export function FormatBar({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const state = textStateOf(engine);
  const controller = textControllerOf(engine);
  const snap = useSyncExternalStore(
    (cb) => (state ? state.subscribe(cb) : () => undefined),
    () => (state ? state.getSnapshot() : null),
  );
  const ref = useRef<HTMLDivElement>(null);
  const [colorOpen, setColorOpen] = useState(false);
  if (!state || !controller || snap?.editing == null) return null;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    next?.focus();
    e.preventDefault();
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
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {glyph}
    </button>
  );
  const nextFace = (): void => {
    const i = NOTE_FACES.indexOf(snap.face);
    controller.setItemStyle({ face: NOTE_FACES[(i + 1) % NOTE_FACES.length] ?? 'inter' });
  };
  return (
    <div
      ref={ref}
      {...{ [UI_ATTR]: '' }}
      className={styles.bar}
      role="toolbar"
      aria-label={t('text.formatBar')}
      onPointerDown={keep}
      onKeyDown={onKeyDown}
    >
      {btn(
        t('text.heading1'),
        'H1',
        () => {
          controller.run({ type: 'blockStyle', block: 'h1' });
        },
        snap.block === 'h1',
      )}
      {btn(
        t('text.heading2'),
        'H2',
        () => {
          controller.run({ type: 'blockStyle', block: 'h2' });
        },
        snap.block === 'h2',
      )}
      {btn(
        t('text.heading3'),
        'H3',
        () => {
          controller.run({ type: 'blockStyle', block: 'h3' });
        },
        snap.block === 'h3',
      )}
      {btn(
        t('text.body'),
        'P',
        () => {
          controller.run({ type: 'blockStyle', block: 'paragraph' });
        },
        snap.block === 'paragraph',
      )}
      <span className={styles.sep} aria-hidden="true" />
      {btn(
        t('text.bold'),
        t('text.bold').slice(0, 1),
        () => {
          controller.run({ type: 'bold' });
        },
        snap.marks.bold,
      )}
      {btn(
        t('text.italic'),
        t('text.italic').slice(0, 1),
        () => {
          controller.run({ type: 'italic' });
        },
        snap.marks.italic,
      )}
      {btn(
        t('text.underline'),
        t('text.underline').slice(0, 1),
        () => {
          controller.run({ type: 'underline' });
        },
        snap.marks.underline,
      )}
      {btn(
        t('text.strike'),
        t('text.strike').slice(0, 1),
        () => {
          controller.run({ type: 'strike' });
        },
        snap.marks.strike,
      )}
      <span className={styles.sep} aria-hidden="true" />
      {btn(
        t('text.listBullet'),
        '•',
        () => {
          controller.run({ type: 'list', kind: 'bullet' });
        },
        snap.list === 'bullet',
      )}
      {btn(
        t('text.listNumbered'),
        '1.',
        () => {
          controller.run({ type: 'list', kind: 'ordered' });
        },
        snap.list === 'ordered',
      )}
      {btn(
        t('text.listCheck'),
        '☑',
        () => {
          controller.run({ type: 'list', kind: 'task' });
        },
        snap.list === 'task',
      )}
      <span className={styles.sep} aria-hidden="true" />
      {btn(t('text.face'), t(FACE_KEY[snap.face]), nextFace)}
      {btn(t('text.sizeDecrease'), '−', () => {
        controller.setItemStyle({ size: Math.max(MIN_SIZE_PT, snap.size - 1) });
      })}
      <span className={styles.value} aria-live="polite">
        {snap.size}
      </span>
      {btn(t('text.sizeIncrease'), '+', () => {
        controller.setItemStyle({ size: Math.min(MAX_SIZE_PT, snap.size + 1) });
      })}
      <button
        type="button"
        className={styles.btn}
        aria-label={t('text.color')}
        aria-expanded={colorOpen}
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
              onClick={() => {
                controller.run({ type: 'color', color: s.light });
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
        onClick={() => {
          controller.stopEditing('done');
        }}
      >
        <Icon name="check" size="md" />
      </button>
    </div>
  );
}
