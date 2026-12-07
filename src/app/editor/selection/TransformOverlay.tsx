/**
 * The transform box, handles, rotate badge and the lifted-bitmap preview (B3s item 4). Purely visual: the engine's
 * selection claim owns every pointer, so this layer is `pointer-events: none`.
 */
import { useLayoutEffect, useState, useSyncExternalStore, type JSX } from 'react';
import type { Engine } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import { ROTATE_HANDLE_OFFSET_PX } from '@/engine/selection/transform';
import { isNodeEditable, shapeNodes } from '@/engine/selection/shapeEdit';
import { applyMatrix } from '@/lib/pure/geometry';
import { t } from '@/ui/strings';
import styles from './TransformOverlay.module.css';

interface Pt {
  x: number;
  y: number;
}

export function TransformOverlay({ engine }: { engine: Engine }): JSX.Element | null {
  const snap = useSyncExternalStore(
    (cb) => engine.subscribe('selection', cb),
    () => engine.getSnapshot('selection'),
  );
  const runtime = engineRuntime(engine);
  const [, tick] = useState(0);
  useLayoutEffect(
    () =>
      runtime?.camera.subscribe(() => {
        tick((n) => n + 1);
      }),
    [runtime],
  );
  const cam = runtime?.camera;
  const b = snap.bounds;
  if (snap.empty || b === null || snap.pageId === null || cam === undefined) return null;
  const pageId = snap.pageId;
  const m = snap.preview?.matrix ?? null;
  const client = (p: Pt): Pt | null => cam.toClient(pageId, m === null ? p : applyMatrix(m, p));
  const corners = [
    client({ x: b.x, y: b.y }),
    client({ x: b.x + b.w, y: b.y }),
    client({ x: b.x + b.w, y: b.y + b.h }),
    client({ x: b.x, y: b.y + b.h }),
  ];
  if (corners.some((c) => c === null)) return null;
  const [nw, ne, se, sw] = corners as [Pt, Pt, Pt, Pt];
  const mid = (a: Pt, c: Pt): Pt => ({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 });
  const handles: Pt[] = [nw, ne, se, sw, mid(nw, ne), mid(ne, se), mid(se, sw), mid(sw, nw)];
  const top = mid(nw, ne);
  const rotate = snap.preview === null ? { x: top.x, y: top.y - ROTATE_HANDLE_OFFSET_PX } : null;
  const preview = snap.preview;
  let imgStyle: React.CSSProperties | null = null;
  if (preview?.image != null && m !== null) {
    const p0 = cam.toClient(pageId, applyMatrix(m, { x: 0, y: 0 }));
    const px = cam.toClient(pageId, applyMatrix(m, { x: preview.pageSize.w, y: 0 }));
    const py = cam.toClient(pageId, applyMatrix(m, { x: 0, y: preview.pageSize.h }));
    if (p0 !== null && px !== null && py !== null) {
      const { w, h } = preview.pageSize;
      imgStyle = {
        width: w,
        height: h,
        transform: `matrix(${String((px.x - p0.x) / w)}, ${String((px.y - p0.y) / w)}, ${String((py.x - p0.x) / h)}, ${String((py.y - p0.y) / h)}, ${String(p0.x)}, ${String(p0.y)})`,
      };
    }
  }
  const showHandles = snap.phase !== 'lasso';
  const fit = snap.shapeDraft?.fit ?? snap.shape;
  const nodes =
    fit !== null && isNodeEditable(fit) && snap.phase !== 'lasso' ? shapeNodes(fit) : [];
  const nodeClient = nodes.map((n) => client(n)).filter((n): n is Pt => n !== null);
  const guide = snap.shapeDraft?.guide ?? null;
  const g0 = guide === null ? null : client(guide[0]);
  const g1 = guide === null ? null : client(guide[1]);
  const draftPts =
    snap.shapeDraft === null
      ? null
      : shapeNodes(snap.shapeDraft.fit)
          .map((n) => client(n))
          .filter((n): n is Pt => n !== null);
  return (
    <div className={styles.layer} aria-hidden="true">
      {preview?.image != null && imgStyle !== null && (
        <img className={styles.preview} src={preview.image} alt="" style={imgStyle} />
      )}
      <svg className={styles.svg}>
        <polygon
          className={styles.box}
          points={[nw, ne, se, sw].map((p) => `${String(p.x)},${String(p.y)}`).join(' ')}
        />
        {draftPts !== null && (
          <polygon
            className={styles.box}
            points={draftPts.map((p) => `${String(p.x)},${String(p.y)}`).join(' ')}
          />
        )}
        {g0 !== null && g1 !== null && (
          <line className={styles.guide} x1={g0.x} y1={g0.y} x2={g1.x} y2={g1.y} />
        )}
        {nodeClient.map((p, i) => (
          <circle key={`n${String(i)}`} className={styles.node} cx={p.x} cy={p.y} r={6}>
            <title>{t('selection.nodeLabel', { index: i + 1 })}</title>
          </circle>
        ))}
        {showHandles &&
          handles.map((p, i) => (
            <rect
              key={i}
              className={styles.handle}
              x={p.x - 6}
              y={p.y - 6}
              width={12}
              height={12}
              rx={3}
            />
          ))}
        {showHandles && rotate !== null && (
          <>
            <line className={styles.stem} x1={top.x} y1={top.y} x2={rotate.x} y2={rotate.y} />
            <circle className={styles.handle} cx={rotate.x} cy={rotate.y} r={8} />
          </>
        )}
      </svg>
      {preview?.angleDeg != null && (
        <span
          className={styles.badge}
          style={{ left: top.x, top: top.y - ROTATE_HANDLE_OFFSET_PX }}
        >
          {t('selection.degrees', { value: Math.round(preview.angleDeg) })}
        </span>
      )}
    </div>
  );
}
