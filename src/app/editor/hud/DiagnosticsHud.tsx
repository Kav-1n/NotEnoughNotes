import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type JSX,
} from 'react';
import type { Engine, GestureEvent } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import {
  FRAME_BUDGET_MS,
  type Diagnostics,
  type DiagnosticsSnapshot,
  type PenTelemetry,
} from '@/engine/diagnostics/diagnostics';
import { isChipKind, type ChipKind } from '@/engine/gestures/events';
import type { WritingHand } from '@/ui/overlays';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import styles from './DiagnosticsHud.module.css';
import {
  MOVE_BUDGET_MS,
  openPageDocs,
  PAGE_DOC_WINDOW,
  TILE_CAP_MB,
  WET_BUDGET_MS,
} from './limits';
import { createTouchTracker, type TouchClaim, type TouchDetail } from './touchDetails';

/** Test Pad chip labels (`11-settings.md` §2.3), reused for the HUD's last gesture. */
export const CHIP_LABEL_KEYS: Readonly<Record<ChipKind, StringKeyWithoutParams>> = Object.freeze({
  undo2: 'settings.chipUndo2',
  redo3: 'settings.chipRedo3',
  scroll1: 'settings.chipScroll1',
  longPress1: 'settings.chipLongPress1',
  palm: 'settings.chipPalm',
  scribbleErase: 'settings.chipScribbleErase',
  holdShape: 'settings.chipHoldShape',
});

export const CLAIM_LABEL_KEYS: Readonly<Record<TouchClaim, StringKeyWithoutParams>> = Object.freeze(
  {
    palm: 'hud.claimPalm',
    pen: 'hud.claimPen',
    draw: 'hud.claimDraw',
    scroll: 'hud.claimScroll',
    gesture: 'hud.claimGesture',
    ignored: 'hud.claimNothing',
  },
);

/** Rings stay visible for a pen or mouse, which report a 1 × 1 contact. */
const MIN_MARKER_PT = 14;
const RAD_TO_DEG = 180 / Math.PI;
const NO_VALUE = '–';

const noop = (): void => undefined;
const scrollMode = (): 'scroll' => 'scroll';

/** What the HUD shows of B1b's counters: the snapshot, and the last stylus sample (a finger does not replace it). */
export interface HudMetrics {
  readonly snap: DiagnosticsSnapshot;
  readonly pen: PenTelemetry | null;
}

/** A `useSyncExternalStore` source over the engine's diagnostics that remembers the last `pen` telemetry. */
export function createHudMetrics(diagnostics: Diagnostics): {
  readonly subscribe: (cb: () => void) => () => void;
  readonly getSnapshot: () => HudMetrics;
} {
  let pen: PenTelemetry | null = null;
  let cached: HudMetrics | null = null;
  return {
    subscribe: (cb) => diagnostics.subscribe(cb),
    getSnapshot: () => {
      const snap = diagnostics.snapshot();
      if (cached?.snap === snap) return cached;
      if (snap.pen?.pointerType === 'pen') pen = snap.pen;
      cached = Object.freeze({ snap, pen });
      return cached;
    },
  };
}

/** A gesture's display name: the chip label when it has one, else its engine kind (a diagnostics identifier). */
export function gestureLabel(event: GestureEvent): string {
  return isChipKind(event.kind) ? t(CHIP_LABEL_KEYS[event.kind]) : event.kind;
}

function degrees(radians: number | null): string {
  return radians === null ? NO_VALUE : String(Math.round(radians * RAD_TO_DEG));
}

function fixed(value: number): string {
  return value.toFixed(1);
}

function penPose(pen: PenTelemetry): string {
  return t('hud.penPose', {
    pressure: pen.pressure.toFixed(2),
    altitude: degrees(pen.altitude),
    azimuth: degrees(pen.azimuth),
    twist: String(Math.round(pen.twist)),
  });
}

/** `predict: on (<maxSamples>/<maxMs> ms)` or `predict: off` (Q1 §4), `–` before the engine reports its caps. */
function predictionStatus(caps: DiagnosticsSnapshot['prediction']): string {
  if (caps === null) return NO_VALUE;
  if (caps.maxSamples === 0 || caps.maxMs === 0) return t('hud.predictOff');
  return t('hud.predictOn', { samples: caps.maxSamples, ms: caps.maxMs });
}

function cadenceValue(cadence: DiagnosticsSnapshot['cadence']): string {
  if (cadence === null) return NO_VALUE;
  return t('hud.hzValue', { value: cadence === '120Hz' ? 120 : 60 });
}

/** A figure's text and whether it is past its budget or limit (`data-alert`, drawn in the danger colour). */
export interface HudFigure {
  readonly text: string;
  readonly alert: boolean;
}

/** Q1's HUD figures (Q1 §4), each flagged when past the PRD §7.1 budget or the memory limit it is shown against. */
export interface HudFigures {
  readonly cadence: HudFigure;
  /** Frame time p50 / p95 / max; flagged when the p95 passes 20 ms. */
  readonly frameMs: HudFigure;
  /** Frames over 20 ms of the frames held; flagged with `frameMs`. */
  readonly over20: HudFigure;
  readonly predict: HudFigure;
  /** Move time p95 / max; flagged when the p95 passes 4 ms. */
  readonly moveMs: HudFigure;
  /** Wet draw p95; flagged past 1.5 ms. */
  readonly wetMs: HudFigure;
  /** Tile memory of the 250 MB cap; flagged past it. */
  readonly tileMB: HudFigure;
  /** Open page documents of one page ± `OPEN_PAGES`; flagged past it. */
  readonly pageDocs: HudFigure;
}

export function hudFigures(snap: DiagnosticsSnapshot, pageDocs: number): HudFigures {
  const slowFrames = snap.frameMsP95 > FRAME_BUDGET_MS;
  return {
    cadence: { text: cadenceValue(snap.cadence), alert: false },
    frameMs: {
      text: t('hud.msTriple', {
        p50: fixed(snap.frameMsP50),
        p95: fixed(snap.frameMsP95),
        max: fixed(snap.frameMsMax),
      }),
      alert: slowFrames,
    },
    over20: {
      text: t('hud.ofLimit', { value: snap.over20MsCount, limit: snap.frameCount }),
      alert: slowFrames,
    },
    predict: { text: predictionStatus(snap.prediction), alert: false },
    moveMs: {
      text: t('hud.msPair', { p95: fixed(snap.moveMsP95), max: fixed(snap.moveMsMax) }),
      alert: snap.moveMsP95 > MOVE_BUDGET_MS,
    },
    wetMs: {
      text: t('settings.msValue', { value: fixed(snap.wetMsP95) }),
      alert: snap.wetMsP95 > WET_BUDGET_MS,
    },
    tileMB: {
      text: t('hud.ofLimit', {
        value: t('hud.mbValue', { value: fixed(snap.tileMB) }),
        limit: t('hud.mbValue', { value: TILE_CAP_MB }),
      }),
      alert: snap.tileMB > TILE_CAP_MB,
    },
    pageDocs: {
      text: t('hud.ofLimit', { value: pageDocs, limit: PAGE_DOC_WINDOW }),
      alert: pageDocs > PAGE_DOC_WINDOW,
    },
  };
}

/** `data-alert` for a figure: present only while it is past its budget. */
function alertAttr(figure: HudFigure): 'true' | undefined {
  return figure.alert ? 'true' : undefined;
}

export interface DiagnosticsHudProps {
  readonly engine: Engine;
  /** The writing hand: the panel sits in the opposite top corner, away from the palm. */
  readonly hand: WritingHand;
  /** The device's 1-finger mode, for the touch-details claims. */
  readonly oneFingerMode?: () => 'scroll' | 'draw' | 'nothing';
}

/**
 * The INK-9 diagnostics HUD (B12 item 8; PRD `INK-9`; ADR-0006 §10; Q1 §4): B1b's `diagnostics/` counters (frame rate,
 * coalesced and predicted samples per move, move and wet-ink time, tile memory, the last pen pose), Q1's frame-time
 * histogram figures (p50, p95, max and frames over 20 ms of the last 120 frames, the display cadence), the prediction
 * status, the open page documents and the pen tilt, and the touch details (each contact's claim, size and timing, a
 * ring at each contact, and the last recognised gesture). It never takes input (`pointer-events: none`), so writing
 * under it is unaffected; diagnostics, and the trace ring behind Export ink trace, record only while it shows.
 */
export function DiagnosticsHud({
  engine,
  hand,
  oneFingerMode,
}: DiagnosticsHudProps): JSX.Element | null {
  const diagnostics = engineRuntime(engine)?.diagnostics ?? null;
  const trace = engineRuntime(engine)?.trace ?? null;

  useEffect(() => {
    if (diagnostics === null) return;
    const was = diagnostics.enabled;
    diagnostics.setEnabled(true);
    return () => {
      if (was) return;
      diagnostics.setEnabled(false);
      // The ring never outlives diagnostics (Q1 R8): drop it with them.
      trace?.clearRing();
    };
  }, [diagnostics, trace]);

  const metrics = useMemo(
    () => (diagnostics === null ? null : createHudMetrics(diagnostics)),
    [diagnostics],
  );
  const subscribeMetrics = useCallback(
    (cb: () => void) => metrics?.subscribe(cb) ?? noop,
    [metrics],
  );
  const getMetrics = useCallback(() => metrics?.getSnapshot() ?? null, [metrics]);
  const current = useSyncExternalStore(subscribeMetrics, getMetrics);

  // Side-effect free until subscribed: it listens only while this HUD is mounted.
  const tracker = useMemo(
    () => createTouchTracker({ engine, window, oneFingerMode: oneFingerMode ?? scrollMode }),
    [engine, oneFingerMode],
  );
  const touches = useSyncExternalStore(tracker.subscribe, tracker.snapshot);

  if (current === null) return null;
  const { snap, pen } = current;
  // Read with each publish (at most 4 Hz while the HUD shows); a separate lookup, so the memoized metrics stay pure.
  const pages = engineRuntime(engine)?.pages ?? null;
  const figures = hudFigures(snap, pages === null ? 0 : openPageDocs(pages));

  return (
    <>
      <TouchMarkers contacts={touches.contacts} />
      <section
        className={styles.hud}
        data-side={hand === 'left' ? 'end' : 'start'}
        aria-label={t('hud.title')}
        data-testid="diagnostics-hud"
      >
        <h2 className={styles.title}>{t('hud.title')}</h2>
        <dl className={styles.metrics}>
          <div className={styles.row}>
            <dt>{t('hud.frameRate')}</dt>
            <dd data-metric="rafHz">{t('hud.hzValue', { value: snap.rafHz })}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.cadence')}</dt>
            <dd data-metric="cadence">{figures.cadence.text}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.frameTime')}</dt>
            <dd data-metric="frameMs" data-alert={alertAttr(figures.frameMs)}>
              {figures.frameMs.text}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.overBudget')}</dt>
            <dd data-metric="over20" data-alert={alertAttr(figures.over20)}>
              {figures.over20.text}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.moves')}</dt>
            <dd data-metric="moves">{snap.moves}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.coalesced')}</dt>
            <dd data-metric="coalesced">{fixed(snap.coalescedPerMove)}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.predicted')}</dt>
            <dd data-metric="predicted">{fixed(snap.predictedPerMove)}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.prediction')}</dt>
            <dd data-metric="predict">{figures.predict.text}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.moveTime')}</dt>
            <dd data-metric="moveMs" data-alert={alertAttr(figures.moveMs)}>
              {figures.moveMs.text}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.wetTime')}</dt>
            <dd data-metric="wetMs" data-alert={alertAttr(figures.wetMs)}>
              {figures.wetMs.text}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.tiles')}</dt>
            <dd data-metric="tileMB" data-alert={alertAttr(figures.tileMB)}>
              {figures.tileMB.text}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.pageDocs')}</dt>
            <dd data-metric="pageDocs" data-alert={alertAttr(figures.pageDocs)}>
              {figures.pageDocs.text}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.pen')}</dt>
            <dd data-metric="pen">
              {pen === null ? (
                t('hud.noPen')
              ) : (
                <>
                  <span className={styles.line}>{penPose(pen)}</span>
                  <span className={styles.line}>
                    {t('hud.penTilt', {
                      x: String(Math.round(pen.tiltX)),
                      y: String(Math.round(pen.tiltY)),
                    })}
                  </span>
                  <span className={styles.line}>
                    {t('hud.contactSize', { w: fixed(pen.widthPx), h: fixed(pen.heightPx) })}
                  </span>
                </>
              )}
            </dd>
          </div>
        </dl>
        {(touches.contacts.length > 0 || touches.lastGesture !== null) && (
          <>
            <h3 className={styles.subtitle}>{t('hud.touchDetails')}</h3>
            {touches.contacts.length > 0 && (
              <ul className={styles.touches}>
                {touches.contacts.map((c) => (
                  <li key={c.id} data-claim={c.claim} data-ended={c.ended ? 'true' : undefined}>
                    {t('hud.touchRow', {
                      type: c.type,
                      id: c.id,
                      claim: t(CLAIM_LABEL_KEYS[c.claim]),
                      size: t('hud.contactSize', { w: fixed(c.widthPt), h: fixed(c.heightPt) }),
                      duration: Math.round(c.durationMs),
                    })}
                  </li>
                ))}
              </ul>
            )}
            {touches.lastGesture !== null && (
              <p className={styles.gesture} data-metric="lastGesture">
                {t('hud.lastGesture', { gesture: gestureLabel(touches.lastGesture) })}
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}

/**
 * A ring at each listed contact. Contacts are in client coordinates; the inner layer is shifted by the overlay's
 * own offset after layout, so a ring sits under its finger wherever the editor is placed.
 */
function TouchMarkers({ contacts }: { readonly contacts: readonly TouchDetail[] }): JSX.Element {
  const origin = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = origin.current;
    const layer = el?.parentElement ?? null;
    if (el === null || layer === null) return;
    const rect = layer.getBoundingClientRect();
    el.style.transform = `translate(${String(-rect.left)}px, ${String(-rect.top)}px)`;
  }, [contacts]);

  return (
    <div className={styles.markers} aria-hidden="true">
      <div ref={origin} className={styles.origin}>
        {contacts.map((c) => (
          <span
            key={c.id}
            className={styles.marker}
            data-claim={c.claim}
            data-ended={c.ended ? 'true' : undefined}
            style={{
              left: `${String(c.x)}px`,
              top: `${String(c.y)}px`,
              width: `${String(Math.max(c.widthPt, MIN_MARKER_PT))}px`,
              height: `${String(Math.max(c.heightPt, MIN_MARKER_PT))}px`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
