/** The floating selection action bar (B3s item 7). Items render only when their action is registered. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import type { IconName } from '@/ui/icons';
import { PEN_PALETTE } from '@/ink';
import { IconButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useServices } from '@/app/services/context';
import { BAR_HEIGHT_COMPACT, BAR_HEIGHT, placeSelectionBar, type BarPlacement } from './placeSelectionBar';
import styles from './SelectionActionBar.module.css';

interface BarItem {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
  readonly args?: unknown;
  readonly danger?: boolean;
}

export function SelectionActionBar({
  engine,
  widthClass,
}: {
  engine: Engine;
  widthClass: string;
}): JSX.Element | null {
  const services = useServices();
  const snap = useSyncExternalStore(
    (cb) => engine.subscribe('selection', cb),
    () => engine.getSnapshot('selection'),
  );
  const actionsVersion = useSyncExternalStore(
    (cb) => services.actions.subscribe(cb),
    () => services.actions.list().length,
  );
  const [place, setPlace] = useState<BarPlacement | null>(null);
  const [paletteRaw, setPalette] = useState(false);
  const palette = paletteRaw && !snap.empty;
  const ref = useRef<HTMLDivElement>(null);
  const compact = widthClass === 'compact';
  const runtime = engineRuntime(engine);

  useLayoutEffect(() => {
    const update = (): void => {
      const b = snap.bounds;
      const cam = runtime?.camera;
      if (snap.empty || b === null || snap.pageId === null || cam === undefined) {
        setPlace(null);
        return;
      }
      const a = cam.toClient(snap.pageId, { x: b.x, y: b.y });
      const z = cam.toClient(snap.pageId, { x: b.x + b.w, y: b.y + b.h });
      if (a === null || z === null) {
        setPlace(null);
        return;
      }
      const w = ref.current?.scrollWidth ?? 460;
      setPlace(
        placeSelectionBar(
          { x: Math.min(a.x, z.x), y: Math.min(a.y, z.y), w: Math.abs(z.x - a.x), h: Math.abs(z.y - a.y) },
          { w: window.innerWidth, h: window.innerHeight },
          compact,
          w,
        ),
      );
    };
    update();
    return runtime?.camera.subscribe(update);
  }, [snap, runtime, compact, actionsVersion]);

  if (snap.empty || place === null) return null;
  const run = (id: string, args?: unknown): void => {
    void services.actions.invoke(id, { screen: 'editor', source: 'toolbar' }, args);
  };
  const enabledItem = (it: BarItem): boolean => {
    const a = services.actions.get(it.id);
    return a?.enabled({ screen: 'editor', source: 'toolbar' } as never) === true;
  };
  const all: BarItem[] = [
    { id: 'edit.cut', icon: 'scissors', label: t('selection.cut') },
    { id: 'edit.copy', icon: 'copy', label: t('selection.copy') },
    { id: 'edit.duplicate', icon: 'layers', label: t('selection.duplicate') },
    { id: 'selection.rotate90', icon: 'rotate-cw', label: t('selection.rotateRight'), args: { dir: 'right' } },
    { id: 'edit.delete', icon: 'trash', label: t('selection.delete'), danger: true },
  ];
  const items = all.filter((it) => services.actions.get(it.id) !== undefined);
  const canRecolor = snap.hasInk && services.actions.get('selection.recolor') !== undefined;
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={t('selection.barLabel')}
      className={styles.bar}
      style={{
        left: place.left,
        top: place.top,
        maxWidth: place.width || undefined,
        height: compact ? BAR_HEIGHT_COMPACT : BAR_HEIGHT,
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const btns = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        const next = btns[(i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length];
        next?.focus();
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {canRecolor && (
        <IconButton
          icon="palette"
          label={t('selection.recolor')}
          pressed={palette}
          onClick={() => {
            setPalette((v) => !v);
          }}
        />
      )}
      {palette && (
        <div className={styles.swatches}>
          {PEN_PALETTE.map((sw) => (
            <button
              key={sw.id}
              type="button"
              aria-label={t(`color.${sw.id}` as never)}
              title={t(`color.${sw.id}` as never)}
              style={{
                width: 44,
                height: 44,
                border: 'none',
                background: 'transparent',
                display: 'grid',
                placeItems: 'center',
              }}
              onClick={() => {
                run('selection.recolor', { color: sw.light });
              }}
            >
              <span
                aria-hidden="true"
                style={{ width: 22, height: 22, borderRadius: '50%', background: sw.light }}
              />
            </button>
          ))}
        </div>
      )}
      {items.length > 0 && canRecolor && <span className={styles.divider} aria-hidden="true" />}
      {items.map((it) => (
        <IconButton
          key={it.id + JSON.stringify(it.args ?? '')}
          icon={it.icon}
          label={it.label}
          disabled={!enabledItem(it)}
          className={it.danger === true ? styles.danger : undefined}
          onClick={() => {
            run(it.id, it.args);
          }}
        />
      ))}
    </div>
  );
}
