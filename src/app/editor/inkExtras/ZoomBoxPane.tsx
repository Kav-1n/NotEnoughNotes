/**
 * Zoom Box docked pane (`editor.dockedPane` slot fill; INK-8, B3x items 10–13, rulings 4, 7, 8, 11, 15–17).
 *
 * - Renders nothing (`null`) when closed so `.dockedPane:empty` collapses to 0 height.
 * - Shows a page overview drawn in resumable `RENDER_CHUNK_PX` slices into an offscreen canvas
 *   (copied to the visible canvas once at the end), keeping one stroke index and one background
 *   per mount/page, debounced on the `'visible'` scheduler lane, never during contact (E4).
 * - Measures top toolbar overlap dynamically via `header[data-toolbar-row]` + ResizeObserver +
 *   MutationObserver on `data-dock`, falling back to `env(safe-area-inset-top)` when clear.
 * - Overview taps move the frame on `pointerup` only when movement < `INPUT_CONFIG.panSlopPt` and
 *   touch size is below B12's palm cutoff (`palm.contactSizePt`).
 * - Focus moves to the pane `<section>` on open (so Enter runs New line, Tab reaches controls) and
 *   returns to the previously focused element on close.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type JSX,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { plainBackground } from '@/engine/builtin/plainBackground';
import { INPUT_CONFIG, clampConfig } from '@/engine/input/config';
import type { PageBackground } from '@/engine/types';
import {
  ZOOM_BOX_MAG_STEP,
  ZOOM_BOX_MAX_MAG,
  ZOOM_BOX_MIN_MAG,
  createOverviewRenderer,
  zoomBoxControllerFor,
  type OverviewRenderer,
  type ZoomBoxSnapshot,
} from '@/engine/zoomBox';
import { useServices } from '@/app/services';
import type { SlotMap } from '@/app/slots';
import { Button, IconButton, Stepper, Switch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './ZoomBoxPane.module.css';

/** Debounce before scheduling an overview re-render after a page mutation (ms). */
const OVERVIEW_DEBOUNCE_MS = 60;
/** Extra breathing room (px) below an overlapping top toolbar. */
const TOOLBAR_GAP_PX = 8;

const CLOSED_SNAPSHOT: ZoomBoxSnapshot = Object.freeze({
  open: false,
  pageId: null,
  pageSize: null,
  frame: null,
  magnification: 2.5,
  autoAdvance: true,
  inContact: false,
  canPreviousLine: false,
});

/**
 * Paper CSS custom-property cache keyed by `${theme}|${paper}` so each paper/theme pair creates at
 * most one temporary probe element across repeated renders (ruling 16).
 */
const paperVarCache = new Map<string, Map<string, string>>();

/** Test-only hook to clear the paper CSS variable cache between tests. */
export function clearPaperVarCache(): void {
  paperVarCache.clear();
}

function readPaperVar(paper: string, name: string): string {
  if (typeof document === 'undefined') return '';
  const theme = document.documentElement.getAttribute('data-theme') ?? '';
  const bucketKey = `${theme}|${paper}`;
  let bucket = paperVarCache.get(bucketKey);
  if (bucket === undefined) {
    bucket = new Map<string, string>();
    paperVarCache.set(bucketKey, bucket);
    const probe = document.createElement('div');
    probe.setAttribute('data-paper', paper);
    probe.style.display = 'none';
    document.body.appendChild(probe);
    try {
      const cs = getComputedStyle(probe);
      for (const prop of ['--paper-bg', '--paper-rule', '--paper-margin', '--paper-dot', name]) {
        bucket.set(prop, cs.getPropertyValue(prop).trim());
      }
    } finally {
      probe.remove();
    }
  }
  const cached = bucket.get(name);
  if (cached !== undefined) return cached;
  // Uncommon property not in the initial set: read once and cache in the same bucket.
  const probe = document.createElement('div');
  probe.setAttribute('data-paper', paper);
  probe.style.display = 'none';
  document.body.appendChild(probe);
  try {
    const val = getComputedStyle(probe).getPropertyValue(name).trim();
    bucket.set(name, val);
    return val;
  } finally {
    probe.remove();
  }
}

function measureToolbarTopInset(paneEl: HTMLElement): number {
  if (typeof document === 'undefined') return 0;
  const header = document.querySelector<HTMLElement>('header[data-toolbar-row]');
  if (!header) return 0;
  const headerStyle = getComputedStyle(header);
  if (headerStyle.display === 'none' || headerStyle.visibility === 'hidden') return 0;

  const paneRect = paneEl.getBoundingClientRect();
  let maxBottom = 0;
  for (const child of Array.from(header.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const r = child.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    // Must horizontally overlap the pane and sit in the top band (excludes bottom and tall vertical side docks).
    const horizOverlap = r.right > paneRect.left && r.left < paneRect.right;
    const isTopBand = r.top < paneRect.top + 140 && r.height < 160 && r.bottom > paneRect.top;
    if (horizOverlap && isTopBand) {
      maxBottom = Math.max(maxBottom, Math.ceil(r.bottom - paneRect.top) + TOOLBAR_GAP_PX);
    }
  }
  return maxBottom;
}

/** CSS size of the overview canvas: the whole page fitted inside the wrap. */
function fitOverview(
  wrap: HTMLElement,
  page: { readonly w: number; readonly h: number },
): { readonly zoom: number; readonly cssW: number; readonly cssH: number } | null {
  const availW = Math.max(120, wrap.clientWidth - 16);
  const availH = Math.max(60, wrap.clientHeight - 8);
  const zoom = Math.min(availW / page.w, availH / page.h);
  if (!(zoom > 0) || !Number.isFinite(zoom)) return null;
  return {
    zoom,
    cssW: Math.max(1, Math.round(page.w * zoom)),
    cssH: Math.max(1, Math.round(page.h * zoom)),
  };
}

function sizeCanvasCss(canvas: HTMLCanvasElement, cssW: number, cssH: number): void {
  canvas.style.width = `${String(cssW)}px`;
  canvas.style.height = `${String(cssH)}px`;
}

export function ZoomBoxPane({ engine }: SlotMap['editor.dockedPane']): JSX.Element | null {
  const services = useServices();
  const autoAdvanceId = useId();
  const paneRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const pointerDownRef = useRef<{
    readonly id: number;
    readonly x: number;
    readonly y: number;
  } | null>(null);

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

  // Register pane presence so controller waits for the shrunk viewport on open (ruling 15).
  useEffect(() => {
    if (!ctrl) return;
    return ctrl.attachPane();
  }, [ctrl]);

  useLayoutEffect(() => {
    if (!ctrl || !snap.open) return;
    ctrl.notifyPaneLayout();
  }, [ctrl, snap.open]);

  // Focus management: focus pane <section> on open, restore previous focus on close (ruling 17).
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = snap.open;
    if (!wasOpen && snap.open) {
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      previousFocusRef.current = active instanceof HTMLElement ? active : null;
      paneRef.current?.focus({ preventScroll: true });
    } else if (wasOpen && !snap.open) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev?.isConnected) {
        prev.focus({ preventScroll: true });
      }
    }
  }, [snap.open]);

  // Dynamic top toolbar clearance (ruling 11).
  useLayoutEffect(() => {
    if (!snap.open) return;
    const paneEl = paneRef.current;
    if (!paneEl) return;

    const update = (): void => {
      const next = measureToolbarTopInset(paneEl);
      paneEl.style.paddingBlockStart = next > 0 ? `${String(next)}px` : '';
    };

    update();

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            update();
          })
        : null;
    ro?.observe(paneEl);

    const observeHeader = (): void => {
      const header = document.querySelector<HTMLElement>('header[data-toolbar-row]');
      if (header && ro) {
        ro.observe(header);
        for (const child of Array.from(header.children)) {
          ro.observe(child);
        }
      }
    };
    observeHeader();

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            observeHeader();
            update();
          })
        : null;
    const root = paneEl.closest('main')?.parentElement ?? document.body;
    mo?.observe(root, {
      attributes: true,
      attributeFilter: ['data-dock', 'data-toolbar-row'],
      childList: true,
      subtree: true,
    });

    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [snap.open]);

  // The frame is placed in % of the stage, which the canvas sizes: give the canvas its page size before the first
  // paint, not at the first (debounced) draw, or the frame shows against the default 300×150 canvas.
  const pageW = snap.pageSize?.w ?? 0;
  const pageH = snap.pageSize?.h ?? 0;
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!snap.open || !canvas || !wrap || pageW <= 0 || pageH <= 0) return;
    const fit = fitOverview(wrap, { w: pageW, h: pageH });
    if (fit !== null) sizeCanvasCss(canvas, fit.cssW, fit.cssH);
  }, [snap.open, pageW, pageH]);

  // Persistent overview renderer + one background per mount and page (rulings 8, 16).
  const overviewRendererRef = useRef<OverviewRenderer | null>(null);
  const bgRef = useRef<{ readonly key: string; readonly bg: PageBackground } | null>(null);
  const pendingRenderRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scheduleRenderRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const renderer = createOverviewRenderer();
    overviewRendererRef.current = renderer;
    return () => {
      renderer.destroy();
      overviewRendererRef.current = null;
      bgRef.current?.bg.destroy();
      bgRef.current = null;
    };
  }, []);

  const ensureBackground = useCallback(
    (pageId: string, kind: 'pdf' | 'template'): PageBackground => {
      const key = `${pageId}|${kind}`;
      if (bgRef.current?.key === key) {
        return bgRef.current.bg;
      }
      bgRef.current?.bg.destroy();
      const factory = services.backgrounds.current(kind) ?? plainBackground;
      const bg = factory.create({
        invalidate: () => {
          pendingRenderRef.current = true;
          scheduleRenderRef.current();
        },
        paperVar: readPaperVar,
      });
      bgRef.current = { key, bg };
      return bg;
    },
    [services.backgrounds],
  );

  const enqueueOverviewJob = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const renderer = overviewRendererRef.current;
    if (!ctrl || !canvas || !wrap || !renderer) return;
    const live = ctrl.snapshot();
    if (!live.open || live.inContact || services.scheduler.inContact) {
      pendingRenderRef.current = true;
      return;
    }
    const pageInfo = ctrl.currentPage();
    if (pageInfo === null) return;
    const { record, accessor } = pageInfo;
    const fit = fitOverview(wrap, record.size);
    if (fit === null) return;
    const { zoom, cssW, cssH } = fit;
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const widthPx = Math.max(1, Math.ceil(cssW * dpr));
    const heightPx = Math.max(1, Math.ceil(cssH * dpr));

    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }
    sizeCanvasCss(canvas, cssW, cssH);

    const visibleCtx = canvas.getContext('2d');
    if (visibleCtx === null) return;

    let offscreen = offscreenRef.current;
    if (offscreen === null) {
      offscreen = document.createElement('canvas');
      offscreenRef.current = offscreen;
    }
    if (offscreen.width !== widthPx || offscreen.height !== heightPx) {
      offscreen.width = widthPx;
      offscreen.height = heightPx;
    }
    const offscreenCtx = offscreen.getContext('2d');
    if (offscreenCtx === null) return;
    offscreenCtx.clearRect(0, 0, widthPx, heightPx);

    const bg = ensureBackground(record.id, record.pdf !== undefined ? 'pdf' : 'template');

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const job = renderer.startJob(
      offscreenCtx,
      record,
      zoom,
      {
        accessor,
        background: bg,
        items: services.items,
        dpr,
      },
      (result) => {
        if (ac.signal.aborted) return;
        visibleCtx.clearRect(0, 0, widthPx, heightPx);
        visibleCtx.drawImage(offscreen, 0, 0);
        if (result === 'pending') {
          pendingRenderRef.current = true;
          scheduleRenderRef.current();
        } else {
          pendingRenderRef.current = false;
        }
      },
    );

    void services.scheduler
      .enqueue(
        {
          lane: 'visible',
          label: 'zoomBox.overview',
          run: (deadline) => {
            if (ac.signal.aborted) return false;
            const current = ctrl.snapshot();
            if (!current.open || current.inContact || services.scheduler.inContact) {
              pendingRenderRef.current = true;
              return false;
            }
            return job.step(deadline);
          },
        },
        ac.signal,
      )
      .catch(() => {
        // Aborted by a newer render or unmount.
      });
  }, [ctrl, ensureBackground, services.items, services.scheduler]);

  const scheduleRender = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      enqueueOverviewJob();
    }, OVERVIEW_DEBOUNCE_MS);
  }, [enqueueOverviewJob]);

  useEffect(() => {
    scheduleRenderRef.current = scheduleRender;
  }, [scheduleRender]);

  // Re-render when page changes or opens, and observe PageChange (all origins: local + remote).
  useEffect(() => {
    const pageId = snap.pageId;
    if (!snap.open || !ctrl || pageId === null) {
      // Reset renderer state on close so reopening always starts a fresh sliced rebuild (m1).
      if (!snap.open) {
        overviewRendererRef.current?.reset();
      }
      return;
    }
    const pageInfo = ctrl.currentPage();
    overviewRendererRef.current?.setPage(pageId, pageInfo?.accessor ?? null);
    scheduleRender();
    const unsubObserve = pageInfo?.accessor?.observe((change) => {
      overviewRendererRef.current?.applyChange(pageId, {
        upsert: [...change.strokes.added, ...change.strokes.updated],
        remove: change.strokes.removed,
      });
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

  const handleOverviewPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    pointerDownRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const handleOverviewPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const down = pointerDownRef.current;
    pointerDownRef.current = null;
    if (down !== null && down.id === e.pointerId) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= INPUT_CONFIG.panSlopPt.value) {
        return;
      }
    }
    if (e.pointerType === 'touch') {
      // CSS px compared against palm.contactSizePt (1:1 on iPadOS).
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

  const handleOverviewPointerCancel = (): void => {
    pointerDownRef.current = null;
  };

  // Keep pointer taps from leaving focus on pane buttons in Chromium/WebKit so Enter still runs New line (ruling 4).
  const handleControlsMouseDown = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if (e.target instanceof HTMLElement && e.target.closest('button, [role="switch"]')) {
      e.preventDefault();
      paneRef.current?.focus({ preventScroll: true });
    }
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
    <section
      ref={paneRef}
      tabIndex={-1}
      className={styles.pane}
      aria-label={t('editor.zoomBox')}
      data-testid="zoom-box-pane"
    >
      <div ref={wrapRef} className={styles.overviewWrap}>
        <div
          ref={stageRef}
          className={styles.overviewStage}
          onPointerDown={handleOverviewPointerDown}
          onPointerUp={handleOverviewPointerUp}
          onPointerCancel={handleOverviewPointerCancel}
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

      <div className={styles.controls} onMouseDown={handleControlsMouseDown}>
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
          <IconButton
            icon="chevron-up"
            label={t('editor.zoomBoxPreviousLine')}
            disabled={!snap.canPreviousLine}
            onClick={() => {
              void services.actions.invoke('zoomBox.previousLine', actionCtx);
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
