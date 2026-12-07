/** The floating selection action bar (B3s item 7). Items render only when their action is registered. */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import type { IconName } from '@/ui/icons';
import { PEN_PALETTE } from '@/ink';
import { IconButton, Stepper } from '@/ui/primitives';
import { ContextMenu, Popover, type ContextMenuGroup } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { useServices } from '@/app/services/context';
import {
  BAR_HEIGHT_COMPACT,
  BAR_HEIGHT,
  placeSelectionBar,
  type BarPlacement,
} from './placeSelectionBar';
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [pageOpen, setPageOpen] = useState(false);
  const [pageNo, setPageNo] = useState(1);
  const [width, setWidth] = useState(2);
  const [size, setSize] = useState(100);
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
          {
            x: Math.min(a.x, z.x),
            y: Math.min(a.y, z.y),
            w: Math.abs(z.x - a.x),
            h: Math.abs(z.y - a.y),
          },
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
    {
      id: 'selection.rotate90',
      icon: 'rotate-cw',
      label: t('selection.rotateRight'),
      args: { dir: 'right' },
    },
    { id: 'selection.convertToText', icon: 'file-text', label: t('selection.convertToText') },
    { id: 'edit.delete', icon: 'trash', label: t('selection.delete'), danger: true },
  ];
  const items = all.filter(
    (it) =>
      services.actions.get(it.id) !== undefined &&
      (it.id !== 'selection.convertToText' || snap.hasInk),
  );
  const reg = (id: string): boolean => services.actions.get(id) !== undefined;
  const imagesOnly =
    snap.kinds.length > 0 && !snap.hasInk && snap.kinds.every((k) => k === 'image');
  const row = (id: string, label: string, icon: IconName, args?: unknown, danger?: boolean) => ({
    id: id + JSON.stringify(args ?? ''),
    label,
    icon,
    danger,
    disabled: !enabledItem({ id, icon, label }),
    onSelect: () => {
      run(id, args);
    },
  });
  const groups: ContextMenuGroup[] = [
    {
      id: 'move',
      items: [
        ...(reg('selection.shareImage')
          ? [row('selection.shareImage', t('selection.shareImage'), 'copy')]
          : []),
        {
          id: 'moveToPage',
          label: t('selection.moveToPage'),
          icon: 'chevron-right',
          onSelect: () => {
            setPageOpen(true);
          },
        },
        row('selection.moveHere', t('selection.moveHere'), 'chevron-right'),
        row('selection.rotate90', t('selection.rotateLeft'), 'rotate-ccw', { dir: 'left' }),
        row('selection.rotate90', t('selection.rotateRight'), 'rotate-cw', { dir: 'right' }),
        ...(imagesOnly && reg('image.crop')
          ? [row('image.crop', t('selection.crop'), 'crop')]
          : []),
        ...(imagesOnly && reg('image.bringForward')
          ? [row('image.bringForward', t('selection.bringForward'), 'layers')]
          : []),
        ...(imagesOnly && reg('image.sendBackward')
          ? [row('image.sendBackward', t('selection.sendBackward'), 'layers')]
          : []),
        row('edit.delete', t('selection.delete'), 'trash', undefined, true),
      ],
    },
  ];
  const resolvePage = (): string | undefined => {
    return runtime?.pages.list()[pageNo - 1]?.id;
  };
  const canRecolor = snap.hasInk && services.actions.get('selection.recolor') !== undefined;
  return (
    <div role="region" aria-label={t('selection.region')} style={{ display: 'contents' }}>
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
          const btns = [
            ...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
          ];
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
        {snap.phase === 'moveHere' && (
          <span role="status" className={styles.prompt}>
            {t('selection.moveHerePrompt')}
          </span>
        )}
        <IconButton
          icon="ellipsis-vertical"
          label={t('selection.more')}
          pressed={moreOpen}
          onClick={() => {
            setMoreOpen((v) => !v);
          }}
        />
        {moreOpen && (
          <div
            style={{
              position: 'fixed',
              left: place.left,
              top: place.top + BAR_HEIGHT + 8,
              zIndex: 6,
            }}
          >
            <ContextMenu
              open
              onClose={() => {
                setMoreOpen(false);
              }}
              label={t('selection.more')}
              groups={groups}
              bottomSlotLabel={t('selection.strokeWidth')}
              bottomSlot={
                <div>
                  {snap.hasInk && reg('selection.reweight') && (
                    <Stepper
                      label={t('selection.strokeWidth')}
                      value={width}
                      min={1}
                      max={4}
                      step={1}
                      onChange={(v) => {
                        setWidth(v);
                        run('selection.reweight', { width: v });
                      }}
                    />
                  )}
                  <Stepper
                    label={t('selection.size')}
                    value={size}
                    min={90}
                    max={110}
                    step={10}
                    displayValue={`${String(size)}%`}
                    onChange={(v) => {
                      run('selection.scale', { percent: v });
                      setSize(100);
                    }}
                  />
                </div>
              }
            />
          </div>
        )}
        <Popover
          open={pageOpen}
          onClose={() => {
            setPageOpen(false);
          }}
          title={t('selection.moveToPageTitle')}
        >
          <Stepper
            label={t('selection.page')}
            value={pageNo}
            min={1}
            max={Math.max(1, runtime?.pages.list().length ?? 1)}
            onChange={setPageNo}
          />
          <IconButton
            icon="chevron-right"
            label={t('selection.moveToPageConfirm')}
            onClick={() => {
              const id = resolvePage();
              if (id !== undefined) run('selection.moveToPage', { pageId: id });
              setPageOpen(false);
            }}
          />
        </Popover>
      </div>
    </div>
  );
}
