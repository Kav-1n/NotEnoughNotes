/**
 * Zoom Box docked pane (`editor.dockedPane` slot fill; INK-8, B3x items 10–13).
 *
 * - Renders nothing (`null`) when closed so `.dockedPane:empty` collapses to 0 height.
 * - Shows a page overview (`renderPageToCanvas`) with the target frame (`--border-accent`)
 *   and a control row: Move left, Move right, New line, Magnification stepper, Auto-advance
 *   switch, Close (every control >= 44×44 pt).
 * - Overview re-renders on the current page accessor's `observe` (`PageChange`, every origin),
 *   debounced, on the `'visible'` scheduler lane, never during contact (E4).
 * - Overview taps move the frame on `pointerup` only for mouse, pen, or touch below B12's
 *   palm contact-size cutoff (`palm.contactSizePt`).
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type JSX,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { plainBackground } from '@/engine/builtin/plainBackground';
import { clampConfig } from '@/engine/input/config';
import { renderPageToCanvas } from '@/engine/render/renderPage';
import {
  ZOOM_BOX_MAG_STEP,
  ZOOM_BOX_MAX_MAG,
  ZOOM_BOX_MIN_MAG,
  zoomBoxControllerFor,
  type ZoomBoxSnapshot,
} from '@/engine/zoomBox';
import { useServices } from '@/app/services';
import type { SlotMap } from '@/app/slots';
import { Button, IconButton, Stepper, Switch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './ZoomBoxPane.module.css';

/** Debounce before scheduling an overview re-render after a page mutation (ms). */
const OVERVIEW_DEBOUNCE_MS = 60;

const CLOSED_SNAPSHOT: ZoomBoxSnapshot = Object.freeze({
  open: false,
  pageId: null,
  pageSize: null,
  frame: null,
  magnification: 2.5,
  autoAdvance: true,
  inContact: false,
});

function readPaperVar(paper: string, name: string): string {
  if (typeof document === 'undefined') return '';
  const probe = document.createElement('div');
  probe.setAttribute('data-paper', paper);
  probe.style.display = 'none';
  document.body.appendChild(probe);
  try {
    return getComputedStyle(probe).getPropertyValue(name).trim();
  } finally {
    probe.remove();
  }
}

export function ZoomBoxPane({ engine }: SlotMap['editor.dockedPane']): JSX.Element | null {
  const services = useServices();
  const autoAdvanceId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const ctrl = zoomBoxControllerFor(engine);

  const subscribe = useCallback(
    (cb: () => void) => (ctrl ? ctrl.subscribe(cb) : () => undefined),
    [ctrl],
  );
  const getSnapshot = useCallback(
    (): ZoomBoxSnapshot => (ctrl ? ctrl.snapshot() : CLOSED_SNAPSHOT),
    [ctrl],
  );
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Overview rendering: observe current page accessor (all origins), debounced on `'visible'` lane, never during contact (E4).
  const pendingRenderRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const drawOverviewNow = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!ctrl || !canvas || !wrap) return;
    const live = ctrl.snapshot();
    if (!live.open || live.inContact || services.scheduler.inContact) {
      pendingRenderRef.current = true;
      return;
    }
    const pageInfo = ctrl.currentPage();
    if (pageInfo === null) return;
    const { record, accessor } = pageInfo;
    const availW = Math.max(120, wrap.clientWidth - 16);
    const availH = Math.max(60, wrap.clientHeight - 8);
    const zoom = Math.min(availW / record.size.w, availH / record.size.h);
    if (!(zoom > 0) || !Number.isFinite(zoom)) return;

    const cssW = Math.max(1, Math.round(record.size.w * zoom));
    const cssH = Math.max(1, Math.round(record.size.h * zoom));
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const widthPx = Math.max(1, Math.ceil(cssW * dpr));
    const heightPx = Math.max(1, Math.ceil(cssH * dpr));

    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }
    canvas.style.width = `${String(cssW)}px`;
    canvas.style.height = `${String(cssH)}px`;

    const ctx2d = canvas.getContext('2d');
    if (ctx2d === null) return;

    const factory =
      services.backgrounds.current(record.pdf !== undefined ? 'pdf' : 'template') ??
      plainBackground;
    const bg = factory.create({
      invalidate: () => {
        pendingRenderRef.current = true;
      },
      paperVar: readPaperVar,
    });
    try {
      renderPageToCanvas(ctx2d, record, zoom, {
        accessor,
        background: bg,
        items: services.items,
        dpr,
      });
    } finally {
      bg.destroy();
    }
    pendingRenderRef.current = false;
  }, [ctrl, services]);

  const scheduleRender = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      void services.scheduler
        .enqueue(
          {
            lane: 'visible',
            label: 'zoomBox.overview',
            run: () => {
              drawOverviewNow();
              return false;
            },
          },
          ac.signal,
        )
        .catch(() => {
          // Aborted by a newer render or unmount.
        });
    }, OVERVIEW_DEBOUNCE_MS);
  }, [drawOverviewNow, services.scheduler]);

  // Re-render when page changes or opens, and observe PageChange (all origins: local + remote).
  useEffect(() => {
    if (!snap.open || !ctrl || snap.pageId === null) return;
    scheduleRender();
    const pageInfo = ctrl.currentPage();
    const unsubObserve = pageInfo?.accessor?.observe(() => {
      scheduleRender();
    });
    const onResize = (): void => {
      scheduleRender();
    };
    window.addEventListener('resize', onResize);
    return () => {
      unsubObserve?.();
      window.removeEventListener('resize', onResize);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [ctrl, scheduleRender, snap.open, snap.pageId]);

  // Flush any render deferred during contact once contact ends (E4).
  useEffect(() => {
    if (snap.open && !snap.inContact && pendingRenderRef.current) {
      scheduleRender();
    }
  }, [scheduleRender, snap.inContact, snap.open]);

  if (!snap.open || !ctrl) return null;

  const handleOverviewPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'touch') {
      const cutoff = clampConfig('contactSizePt', services.device.get('palm.contactSizePt'));
      const contactSize = Math.max(e.width || 0, e.height || 0);
      if (contactSize >= cutoff) return;
    }
    const stage = stageRef.current;
    if (!stage || snap.pageSize === null) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPt = ((e.clientX - rect.left) / rect.width) * snap.pageSize.w;
    const yPt = ((e.clientY - rect.top) / rect.height) * snap.pageSize.h;
    ctrl.moveToPagePoint({ x: xPt, y: yPt });
  };

  const frameStyle =
    snap.frame !== null && snap.pageSize !== null && snap.pageSize.w > 0 && snap.pageSize.h > 0
      ? {
          left: `${String((snap.frame.x / snap.pageSize.w) * 100)}%`,
          top: `${String((snap.frame.y / snap.pageSize.h) * 100)}%`,
          width: `${String((snap.frame.w / snap.pageSize.w) * 100)}%`,
          height: `${String((snap.frame.h / snap.pageSize.h) * 100)}%`,
        }
      : undefined;

  const actionCtx = { screen: 'editor', source: 'toolbar' } as const;

  return (
    <section className={styles.pane} aria-label={t('editor.zoomBox')} data-testid="zoom-box-pane">
      <div ref={wrapRef} className={styles.overviewWrap}>
        <div
          ref={stageRef}
          className={styles.overviewStage}
          onPointerUp={handleOverviewPointerUp}
          data-testid="zoom-box-overview"
        >
          <canvas ref={canvasRef} className={styles.overviewCanvas} />
          {frameStyle && (
            <div
              className={styles.targetFrame}
              style={frameStyle}
              role="img"
              aria-label={t('editor.zoomBoxFrame')}
              data-testid="zoom-box-frame"
            />
          )}
        </div>
      </div>

      <div className={styles.controls}>
        <div className={styles.controlGroup}>
          <IconButton
            icon="chevron-left"
            label={t('editor.zoomBoxBack')}
            onClick={() => {
              void services.actions.invoke('zoomBox.back', actionCtx);
            }}
          />
          <IconButton
            icon="chevron-right"
            label={t('editor.zoomBoxAdvance')}
            onClick={() => {
              void services.actions.invoke('zoomBox.advance', actionCtx);
            }}
          />
          <Button
            variant="secondary"
            className={styles.newLineBtn}
            onClick={() => {
              void services.actions.invoke('zoomBox.newLine', actionCtx);
            }}
          >
            {t('editor.zoomBoxNewLine')}
          </Button>
        </div>

        <div className={styles.controlGroup}>
          <Stepper
            label={t('editor.zoomBoxMagnification')}
            value={snap.magnification}
            min={ZOOM_BOX_MIN_MAG}
            max={ZOOM_BOX_MAX_MAG}
            step={ZOOM_BOX_MAG_STEP}
            displayValue={`${String(Math.round(snap.magnification * 100))}%`}
            decreaseLabel={t('editor.zoomOut')}
            increaseLabel={t('editor.zoomIn')}
            onChange={(val) => {
              ctrl.setMagnification(val);
            }}
          />

          <div className={styles.autoAdvanceRow}>
            <span id={autoAdvanceId} className={styles.autoAdvanceLabel}>
              {t('editor.zoomBoxAutoAdvance')}
            </span>
            <Switch
              checked={snap.autoAdvance}
              labelledBy={autoAdvanceId}
              onChange={(checked) => {
                ctrl.setAutoAdvance(checked);
              }}
            />
          </div>

          <IconButton
            icon="x"
            label={t('editor.zoomBoxClose')}
            onClick={() => {
              ctrl.close();
            }}
          />
        </div>
      </div>
    </section>
  );
}
