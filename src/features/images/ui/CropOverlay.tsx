/**
 * Crop mode overlay (spec Deliverable 6): the whole image dimmed outside the crop, a 2 pt accent frame, rule-of-thirds
 * guides while dragging, eight 44 pt L-bracket / bar handles and a floating glass crop bar. Nothing is written until
 * Done; Cancel, Escape, `pointercancel` and a palm leave the document untouched.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Engine } from '@/engine';
import type { NormRect } from '@/model';
import { Button, IconButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { CROP_HANDLES, handleAnchor, type CropHandle } from '../crop';
import { imagesControllerOfRaw } from '../state';
import type { ImagesController } from '../extension';
import type { CropSessionState } from '../types';
import styles from './Images.module.css';

const BAR_GAP_PX = 12;
const EDGE_GAP_PX = 20;
const HANDLE_HALF_PX = 22;

function handleKind(handle: CropHandle): 'corner' | 'edge-h' | 'edge-v' {
  if (handle.length === 2) return 'corner';
  return handle === 'n' || handle === 's' ? 'edge-h' : 'edge-v';
}

const HANDLE_LABEL: Readonly<Record<CropHandle, () => string>> = {
  nw: () => t('image.cropHandleNW'),
  n: () => t('image.cropHandleN'),
  ne: () => t('image.cropHandleNE'),
  e: () => t('image.cropHandleE'),
  se: () => t('image.cropHandleSE'),
  s: () => t('image.cropHandleS'),
  sw: () => t('image.cropHandleSW'),
  w: () => t('image.cropHandleW'),
};

interface DragState {
  readonly handle: CropHandle;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly start: NormRect;
}

function cx(...parts: (string | undefined)[]): string {
  return parts.filter((p) => p !== undefined).join(' ');
}

function clipPath(c: NormRect): string {
  const x1 = c.x * 100;
  const y1 = c.y * 100;
  const x2 = (c.x + c.w) * 100;
  const y2 = (c.y + c.h) * 100;
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${String(x1)}% ${String(y1)}%, ${String(x1)}% ${String(y2)}%, ${String(x2)}% ${String(y2)}%, ${String(x2)}% ${String(y1)}%, ${String(x1)}% ${String(y1)}%)`;
}

function Session({
  controller,
  session,
  revision,
}: {
  readonly controller: ImagesController;
  readonly session: CropSessionState;
  readonly revision: number;
}): JSX.Element | null {
  const [, tick] = useState(0);
  useEffect(
    () =>
      controller.subscribeCamera(() => {
        tick((n) => n + 1);
      }),
    [controller],
  );
  useEffect(() => {
    const onResize = (): void => {
      tick((n) => n + 1);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [barWidth, setBarWidth] = useState(0);
  useLayoutEffect(() => {
    const w = barRef.current?.offsetWidth ?? 0;
    if (w !== barWidth) setBarWidth(w);
  }, [barWidth]);
  const drag = useRef<DragState | null>(null);
  const zoom = controller.zoom();
  const { fullFrame, draft } = session;
  const centre = controller.toClient(session.pageId, {
    x: fullFrame.x + fullFrame.w / 2,
    y: fullFrame.y + fullFrame.h / 2,
  });

  // The full image, drawn from the shared bitmap cache.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const bitmap = controller.bitmap();
    if (canvas === null || bitmap === null) return;
    const ctx = canvas.getContext('2d');
    if (ctx === null) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }, [controller, revision, session.blob, zoom, fullFrame.w, fullFrame.h]);

  // Focus moves into the crop bar when crop mode opens and back to the canvas when it closes.
  useEffect(() => {
    const bar = barRef.current;
    const previous = document.activeElement;
    bar?.focus({ preventScroll: true });
    return () => {
      const canvas = document.querySelector<HTMLElement>('[data-nen-canvas]');
      if (canvas !== null) canvas.focus({ preventScroll: true });
      else if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  // Escape cancels, Enter confirms (a focused button keeps its own Enter).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        controller.cancel();
      } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        event.stopPropagation();
        controller.commit();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [controller]);

  const widthPx = fullFrame.w * zoom;
  const heightPx = fullFrame.h * zoom;

  const onPointerDown = useCallback(
    (handle: CropHandle) => (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (drag.current !== null) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = {
        handle,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        start: session.draft,
      };
      controller.beginDrag(handle);
    },
    [controller, session.draft],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (d?.pointerId !== event.pointerId) return;
      const dx = event.clientX - d.startX;
      const dy = event.clientY - d.startY;
      const c = Math.cos(-session.fullFrame.rot);
      const s = Math.sin(-session.fullFrame.rot);
      const lx = dx * c - dy * s;
      const ly = dx * s + dy * c;
      controller.dragTo(d.handle, d.start, lx / widthPx, ly / heightPx);
    },
    [controller, session.fullFrame.rot, widthPx, heightPx],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (d?.pointerId !== event.pointerId) return;
      drag.current = null;
      controller.endDrag();
    },
    [controller],
  );

  const onPointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const d = drag.current;
      if (d?.pointerId !== event.pointerId) return;
      drag.current = null;
      controller.rollbackDrag(d.start);
    },
    [controller],
  );

  const onHandleKey = useCallback(
    (handle: CropHandle) => (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (controller.nudge(handle, event.key, event.shiftKey)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [controller],
  );

  if (centre === null) return null;

  // Bar: 12 px below the (rotated) image, flipped above when it would pass 20 px from the viewport edge.
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([fx, fy]) =>
    controller.toClient(
      session.pageId,
      rotateAbout(fullFrame, (fx ?? 0) * fullFrame.w, (fy ?? 0) * fullFrame.h),
    ),
  );
  const ys = corners.flatMap((p) => (p === null ? [] : [p.y]));
  const xs = corners.flatMap((p) => (p === null ? [] : [p.x]));
  const imageBottom = ys.length > 0 ? Math.max(...ys) : centre.y + heightPx / 2;
  const imageTop = ys.length > 0 ? Math.min(...ys) : centre.y - heightPx / 2;
  const imageMidX = xs.length > 0 ? (Math.max(...xs) + Math.min(...xs)) / 2 : centre.x;
  const vh = window.visualViewport?.height ?? window.innerHeight;
  const barHeight = 52;
  const below = imageBottom + BAR_GAP_PX;
  const top =
    below + barHeight <= vh - EDGE_GAP_PX
      ? below
      : Math.max(EDGE_GAP_PX, imageTop - BAR_GAP_PX - barHeight);
  const clampedTop = Math.min(Math.max(top, EDGE_GAP_PX), vh - EDGE_GAP_PX - barHeight);
  const vw = window.innerWidth;
  const stageLeft = centre.x - widthPx / 2;
  const stageTop = centre.y - heightPx / 2;
  const reach = EDGE_GAP_PX + HANDLE_HALF_PX;
  // An unrotated stage may extend past the viewport; keep every handle reachable (drags are delta-based).
  const clampX = (pct: number): string =>
    fullFrame.rot === 0
      ? `clamp(${String(reach - stageLeft)}px, ${String(pct)}%, ${String(vw - reach - stageLeft)}px)`
      : `${String(pct)}%`;
  const clampY = (pct: number): string =>
    fullFrame.rot === 0
      ? `clamp(${String(reach - stageTop)}px, ${String(pct)}%, ${String(vh - reach - stageTop)}px)`
      : `${String(pct)}%`;

  return (
    <div role="region" aria-label={t('selection.crop')} className={styles.root}>
      <div
        className={styles.backdrop}
        data-testid="image-crop-backdrop"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            controller.commit();
          }
        }}
      >
        <div
          className={styles.stage}
          data-testid="image-crop-stage"
          style={{
            left: centre.x - widthPx / 2,
            top: centre.y - heightPx / 2,
            width: widthPx,
            height: heightPx,
            transform: `rotate(${String(fullFrame.rot)}rad)`,
          }}
        >
          <canvas
            ref={canvasRef}
            className={styles.image}
            width={Math.max(1, Math.round(Math.min(widthPx, 2048)))}
            height={Math.max(1, Math.round(Math.min(heightPx, 2048)))}
            aria-hidden="true"
          />
          <div className={styles.mask} style={{ clipPath: clipPath(draft) }} />
          <div
            className={styles.frame}
            data-testid="image-crop-frame"
            style={{
              left: `${String(draft.x * 100)}%`,
              top: `${String(draft.y * 100)}%`,
              width: `${String(draft.w * 100)}%`,
              height: `${String(draft.h * 100)}%`,
            }}
          >
            {session.dragging ? (
              <>
                <span className={cx(styles.guide, styles.guideV)} style={{ left: '33.333%' }} />
                <span className={cx(styles.guide, styles.guideV)} style={{ left: '66.666%' }} />
                <span className={cx(styles.guide, styles.guideH)} style={{ top: '33.333%' }} />
                <span className={cx(styles.guide, styles.guideH)} style={{ top: '66.666%' }} />
              </>
            ) : null}
          </div>
          {CROP_HANDLES.map((handle) => {
            const a = handleAnchor(handle);
            return (
              <button
                key={handle}
                type="button"
                className={styles.handle}
                data-handle={handle}
                data-kind={handleKind(handle)}
                data-testid={`image-crop-handle-${handle}`}
                aria-label={HANDLE_LABEL[handle]()}
                style={{
                  left: clampX((draft.x + a.fx * draft.w) * 100),
                  top: clampY((draft.y + a.fy * draft.h) * 100),
                }}
                onPointerDown={onPointerDown(handle)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onKeyDown={onHandleKey(handle)}
              />
            );
          })}
        </div>
      </div>
      <div
        ref={barRef}
        className={styles.bar}
        role="toolbar"
        aria-label={t('selection.crop')}
        tabIndex={-1}
        data-testid="image-crop-bar"
        style={{
          top: clampedTop,
          left: Math.min(
            Math.max(imageMidX, EDGE_GAP_PX + barWidth / 2),
            vw - EDGE_GAP_PX - barWidth / 2,
          ),
          translate: '-50% 0',
        }}
      >
        <IconButton
          icon="zoom-out"
          label={t('selection.cropShrink')}
          data-testid="image-crop-shrink"
          onClick={() => {
            controller.step(-1);
          }}
        />
        <IconButton
          icon="zoom-in"
          label={t('selection.cropExpand')}
          data-testid="image-crop-expand"
          onClick={() => {
            controller.step(1);
          }}
        />
        <span className={styles.sep} aria-hidden="true" />
        <Button
          variant="ghost"
          icon="rotate-ccw"
          data-testid="image-crop-reset"
          onClick={() => {
            controller.reset();
          }}
        >
          {t('selection.resetCrop')}
        </Button>
        <Button
          variant="ghost"
          data-testid="image-crop-cancel"
          onClick={() => {
            controller.cancel();
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          data-testid="image-crop-done"
          onClick={() => {
            controller.commit();
          }}
        >
          {t('common.done')}
        </Button>
      </div>
    </div>
  );
}

function rotateAbout(
  f: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly rot: number;
  },
  lx: number,
  ly: number,
): { x: number; y: number } {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const dx = lx - f.w / 2;
  const dy = ly - f.h / 2;
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

/** The `editor.overlay` fill (B6): renders only while crop mode is open. */
export function CropOverlay({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const controller = imagesControllerOfRaw<ImagesController>(engine);
  const snap = useSyncExternalStore(
    (cb) => (controller ? controller.state.subscribe(cb) : () => undefined),
    () => (controller ? controller.state.getSnapshot() : null),
  );
  if (controller === null || snap?.cropping == null) return null;
  return <Session controller={controller} session={snap.cropping} revision={snap.revision} />;
}
