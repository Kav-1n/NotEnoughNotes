/**
 * The transform UI (B3s item 4; B3s-fix rulings 7, 8 and 15; 04-selection-objects §1.1): the selection box, the
 * 8 scale handles, the rotate pill on its stem with the degree badge while rotating, the shape's vertex nodes, the
 * shape draft and snap guide, and the lifted-bitmap preview during a drag.
 * - The box is a solid 1.5 px `border.accent` line over a 14% `bg.selected` fill; it is dashed only while a lasso is
 *   drawn. Handles are 10 × 10 pt dots with a 2 px ring, centred in the engine's 44 × 44 pt hit zones.
 * - In read-only (the `status` topic) no handle, node or rotate pill is drawn: the claims ignore them there.
 * - Purely visual: the engine's selection claims own every pointer, so the layer is `pointer-events: none` and hidden
 *   from assistive technology (the action bar and the live region carry the meaning).
 *
 * Named exception (ruling 6): this file and `SelectionActionBar.tsx` import `engineRuntime` and read only
 * `camera.toClient`, `camera.subscribe` and `pages.list()`, through the `RuntimeView` type.
 */
import type { CSSProperties, JSX } from 'react';
import type { Engine, Point } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import { isNodeEditable, NODE_SIZE_PT, shapeNodes } from '@/engine/selection/shapeEdit';
import { ROTATE_HANDLE_OFFSET_PX } from '@/engine/selection/transform';
import { applyMatrix } from '@/lib/pure/geometry';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import { useEngineSnapshot, useVersion, type RuntimeView } from './hooks';
import { ROTATE_PILL_PT, ROTATE_STEM_PX } from './placeSelectionBar';
import styles from './TransformOverlay.module.css';

/** The drawn handle dot (04 §1.1: 10 × 10 pt); its hit zone is the engine's 44 × 44 pt. */
export const HANDLE_DOT_PT = 10;

function cx(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

function points(pts: readonly Point[]): string {
  return pts.map((p) => `${String(p.x)},${String(p.y)}`).join(' ');
}

export function TransformOverlay({ engine }: { readonly engine: Engine }): JSX.Element | null {
  const snap = useEngineSnapshot(engine, 'selection');
  const status = useEngineSnapshot(engine, 'status');
  const runtime: RuntimeView | undefined = engineRuntime(engine);
  useVersion(runtime?.camera);
  const camera = runtime?.camera;
  if (camera === undefined) return null;
  const guidesPageId = snap.guidesPageId ?? snap.pageId;
  const alignGuides: {
    readonly key: string;
    readonly axis: 'x' | 'y';
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
  }[] = [];
  if (guidesPageId !== null && snap.guides !== undefined && snap.guides.length > 0) {
    for (let i = 0; i < snap.guides.length; i += 1) {
      const ag = snap.guides[i];
      if (ag === undefined) continue;
      const p0 = camera.toClient(
        guidesPageId,
        ag.axis === 'x' ? { x: ag.at, y: ag.from } : { x: ag.from, y: ag.at },
      );
      const p1 = camera.toClient(
        guidesPageId,
        ag.axis === 'x' ? { x: ag.at, y: ag.to } : { x: ag.to, y: ag.at },
      );
      if (p0 !== null && p1 !== null) {
        alignGuides.push({
          key: `ag-${ag.axis}-${String(i)}`,
          axis: ag.axis,
          x1: p0.x,
          y1: p0.y,
          x2: p1.x,
          y2: p1.y,
        });
      }
    }
  }
  const b = snap.bounds;
  if (snap.empty || b === null || snap.pageId === null) {
    if (alignGuides.length === 0) return null;
    return (
      <div className={styles.layer} aria-hidden="true">
        <svg className={styles.svg}>
          {alignGuides.map((gl) => (
            <line
              key={gl.key}
              className={styles.guide}
              data-guide-axis={gl.axis}
              x1={gl.x1}
              y1={gl.y1}
              x2={gl.x2}
              y2={gl.y2}
            />
          ))}
        </svg>
      </div>
    );
  }
  const pageId = snap.pageId;
  const preview = snap.preview;
  const m = preview?.matrix ?? null;
  const client = (p: Point): Point | null =>
    camera.toClient(pageId, m === null ? p : applyMatrix(m, p));
  const corners = [
    client({ x: b.x, y: b.y }),
    client({ x: b.x + b.w, y: b.y }),
    client({ x: b.x + b.w, y: b.y + b.h }),
    client({ x: b.x, y: b.y + b.h }),
  ];
  const [nw, ne, se, sw] = corners;
  if (nw == null || ne == null || se == null || sw == null) return null;
  const mid = (a: Point, c: Point): Point => ({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 });
  const top = mid(nw, ne);

  const lasso = snap.phase === 'lasso';
  const editable = !status.readOnly && !lasso;
  const handles: Point[] = editable
    ? [nw, ne, se, sw, top, mid(ne, se), mid(se, sw), mid(sw, nw)]
    : [];
  // The pill is centred on the engine's rotate zone; it hides while a drag previews (the badge takes over).
  const rotate =
    editable && preview === null ? { x: top.x, y: top.y - ROTATE_HANDLE_OFFSET_PX } : null;

  let imgStyle: CSSProperties | null = null;
  if (preview?.image != null && m !== null) {
    const p0 = camera.toClient(pageId, applyMatrix(m, { x: 0, y: 0 }));
    const px = camera.toClient(pageId, applyMatrix(m, { x: preview.pageSize.w, y: 0 }));
    const py = camera.toClient(pageId, applyMatrix(m, { x: 0, y: preview.pageSize.h }));
    if (p0 !== null && px !== null && py !== null) {
      const { w, h } = preview.pageSize;
      imgStyle = {
        width: w,
        height: h,
        transform: `matrix(${String((px.x - p0.x) / w)}, ${String((px.y - p0.y) / w)}, ${String((py.x - p0.x) / h)}, ${String((py.y - p0.y) / h)}, ${String(p0.x)}, ${String(p0.y)})`,
      };
    }
  }

  const fit = snap.shapeDraft?.fit ?? snap.shape;
  const nodes =
    editable && fit !== null && isNodeEditable(fit)
      ? shapeNodes(fit)
          .map((n) => client(n))
          .filter((n): n is Point => n !== null)
      : [];
  const guide = snap.shapeDraft?.guide ?? null;
  const g0 = guide === null ? null : client(guide[0]);
  const g1 = guide === null ? null : client(guide[1]);
  const draft =
    snap.shapeDraft === null
      ? null
      : shapeNodes(snap.shapeDraft.fit)
          .map((n) => client(n))
          .filter((n): n is Point => n !== null);
  const dot = HANDLE_DOT_PT;
  const nodeR = NODE_SIZE_PT / 2;

  return (
    <div className={styles.layer} aria-hidden="true">
      {preview?.image != null && imgStyle !== null && (
        <img className={styles.preview} src={preview.image} alt="" style={imgStyle} />
      )}
      <svg className={styles.svg}>
        <polygon
          className={cx(styles.box, lasso && styles.lasso)}
          points={points([nw, ne, se, sw])}
        />
        {draft !== null && <polygon className={styles.draft} points={points(draft)} />}
        {g0 !== null && g1 !== null && (
          <line className={styles.guide} x1={g0.x} y1={g0.y} x2={g1.x} y2={g1.y} />
        )}
        {alignGuides.map((gl) => (
          <line
            key={gl.key}
            className={styles.guide}
            data-guide-axis={gl.axis}
            x1={gl.x1}
            y1={gl.y1}
            x2={gl.x2}
            y2={gl.y2}
          />
        ))}
        {rotate !== null && (
          <line
            className={styles.stem}
            x1={top.x}
            y1={top.y}
            x2={top.x}
            y2={top.y - ROTATE_STEM_PX}
          />
        )}
        {handles.map((p, i) => (
          <rect
            key={`h${String(i)}`}
            className={styles.handle}
            x={p.x - dot / 2}
            y={p.y - dot / 2}
            width={dot}
            height={dot}
            rx={dot / 2}
          />
        ))}
        {rotate !== null && (
          <circle
            className={cx(styles.handle, styles.rotatePill)}
            cx={rotate.x}
            cy={rotate.y}
            r={ROTATE_PILL_PT / 2}
          />
        )}
        {nodes.map((p, i) => (
          <circle key={`n${String(i)}`} className={styles.node} cx={p.x} cy={p.y} r={nodeR}>
            <title>{t('selection.nodeLabel', { index: i + 1 })}</title>
          </circle>
        ))}
      </svg>
      {rotate !== null && (
        <span className={styles.rotateIcon} style={{ left: rotate.x, top: rotate.y }}>
          <Icon name="rotate-cw" size="sm" />
        </span>
      )}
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
