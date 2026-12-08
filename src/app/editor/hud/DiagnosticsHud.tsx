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
import type {
  Diagnostics,
  DiagnosticsSnapshot,
  PenTelemetry,
} from '@/engine/diagnostics/diagnostics';
import { isChipKind, type ChipKind } from '@/engine/gestures/events';
import type { WritingHand } from '@/ui/overlays';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import styles from './DiagnosticsHud.module.css';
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

export interface DiagnosticsHudProps {
  readonly engine: Engine;
  /** The writing hand: the panel sits in the opposite top corner, away from the palm. */
  readonly hand: WritingHand;
  /** The device's 1-finger mode, for the touch-details claims. */
  readonly oneFingerMode?: () => 'scroll' | 'draw' | 'nothing';
}

/**
 * The INK-9 diagnostics HUD (B12 item 8; PRD `INK-9`; ADR-0006 §10): B1b's `diagnostics/` counters (frame rate,
 * coalesced and predicted samples per move, move and wet-ink time, tile memory, the last pen pose) and the touch
 * details (each contact's claim, size and timing, a ring at each contact, and the last recognised gesture). It never
 * takes input (`pointer-events: none`), so writing under it is unaffected; diagnostics record only while it shows.
 */
export function DiagnosticsHud({
  engine,
  hand,
  oneFingerMode,
}: DiagnosticsHudProps): JSX.Element | null {
  const diagnostics = engineRuntime(engine)?.diagnostics ?? null;

  useEffect(() => {
    if (diagnostics === null) return;
    const was = diagnostics.enabled;
    diagnostics.setEnabled(true);
    return () => {
      if (!was) diagnostics.setEnabled(false);
    };
  }, [diagnostics]);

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
            <dt>{t('hud.moveTime')}</dt>
            <dd data-metric="moveMs">
              {t('hud.msPair', { p95: fixed(snap.moveMsP95), max: fixed(snap.moveMsMax) })}
            </dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.wetTime')}</dt>
            <dd data-metric="wetMs">{t('settings.msValue', { value: fixed(snap.wetMsP95) })}</dd>
          </div>
          <div className={styles.row}>
            <dt>{t('hud.tiles')}</dt>
            <dd data-metric="tileMB">{t('hud.mbValue', { value: fixed(snap.tileMB) })}</dd>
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
