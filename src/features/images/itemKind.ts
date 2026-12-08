/** The `image` item kind (spec Deliverable 5): geometry, rendering, export and clone. */
import type { ExportEnv, ExportItem, ItemEnv, ItemKind, TileView } from '@/engine';
import type { ItemPatch, ItemRecord, NormRect } from '@/model';
import type { Matrix, Point, Rect } from '@/lib/pure/geometry';
import type { BlobStore } from '@/storage';
import { MIN_IMAGE_PT } from './constants';
import type { ImagesRuntime } from './runtime';

type ImageRecord = Extract<ItemRecord, { kind: 'image' }>;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Frame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

function asImage(item: ItemRecord): ImageRecord {
  return item as ImageRecord;
}

/** Normalises an angle into (−π, π]. */
export function normalizeRot(rot: number): number {
  let r = rot % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  if (r <= -Math.PI) r += 2 * Math.PI;
  return Math.abs(r) < 1e-12 ? 0 : r;
}

/** Axis-aligned bounds of the rotated frame. */
export function frameBounds(f: Frame): Rect {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const c = Math.abs(Math.cos(f.rot));
  const s = Math.abs(Math.sin(f.rot));
  const w = f.w * c + f.h * s;
  const h = f.w * s + f.h * c;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Hit test in the frame's local axes; a side under `MIN_IMAGE_PT` is inflated to it (touch target). */
export function frameHit(f: Frame, at: Point, tolerancePt: number): boolean {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const dx = at.x - cx;
  const dy = at.y - cy;
  const c = Math.cos(-f.rot);
  const s = Math.sin(-f.rot);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const hw = Math.max(f.w, MIN_IMAGE_PT) / 2 + tolerancePt;
  const hh = Math.max(f.h, MIN_IMAGE_PT) / 2 + tolerancePt;
  return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
}

/** Applies `m` to the frame's centre and basis vectors; no side ends under `MIN_IMAGE_PT`. */
export function transformFrame(f: Frame, m: Matrix): Frame {
  const [a, b, c, d, e, g] = m;
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const ncx = a * cx + c * cy + e;
  const ncy = b * cx + d * cy + g;
  const ux = f.w * Math.cos(f.rot);
  const uy = f.w * Math.sin(f.rot);
  const vx = -f.h * Math.sin(f.rot);
  const vy = f.h * Math.cos(f.rot);
  const u2x = a * ux + c * uy;
  const u2y = b * ux + d * uy;
  const v2x = a * vx + c * vy;
  const v2y = b * vx + d * vy;
  const sw = Math.hypot(u2x, u2y) / f.w;
  const sh = Math.hypot(v2x, v2y) / f.h;
  const rot = normalizeRot(Math.atan2(u2y, u2x));
  const uniform = Math.abs(sw - sh) <= 1e-3 * Math.max(sw, sh);
  const floor = MIN_IMAGE_PT;
  let fw: number;
  let fh: number;
  if (uniform) {
    const factor = Math.max(sw, floor / Math.min(f.w, f.h));
    fw = factor;
    fh = factor;
  } else {
    fw = Math.max(sw, floor / f.w);
    fh = Math.max(sh, floor / f.h);
  }
  const w = f.w * fw;
  const h = f.h * fh;
  // A clamped resize keeps its anchor edge: scale the centre's displacement along each local axis by the clamped factor.
  let dx = ncx - cx;
  let dy = ncy - cy;
  if (fw !== sw || fh !== sh) {
    const cr = Math.cos(-rot);
    const sr = Math.sin(-rot);
    let lx = dx * cr - dy * sr;
    let ly = dx * sr + dy * cr;
    if (Math.abs(sw - 1) > 1e-9) lx *= (fw - 1) / (sw - 1);
    if (Math.abs(sh - 1) > 1e-9) ly *= (fh - 1) / (sh - 1);
    dx = lx * Math.cos(rot) - ly * Math.sin(rot);
    dy = lx * Math.sin(rot) + ly * Math.cos(rot);
  }
  return { x: cx + dx - w / 2, y: cy + dy - h / 2, w, h, rot };
}

const FULL: NormRect = { x: 0, y: 0, w: 1, h: 1 };

function placeholderPalette(tone: 'light' | 'dark' | 'unknown'): {
  fill: string;
  stroke: string;
  text: string;
} {
  return tone === 'dark'
    ? {
        fill: 'rgba(255,255,255,0.08)',
        stroke: 'rgba(255,255,255,0.28)',
        text: 'rgba(255,255,255,0.86)',
      }
    : { fill: 'rgba(60,50,90,0.07)', stroke: 'rgba(60,50,90,0.28)', text: 'rgba(40,34,64,0.88)' };
}

function drawPlaceholder(
  ctx: Ctx2D,
  f: Frame,
  tone: 'light' | 'dark' | 'unknown',
  message: string | null,
): void {
  const p = placeholderPalette(tone);
  ctx.save();
  ctx.translate(f.x + f.w / 2, f.y + f.h / 2);
  ctx.rotate(f.rot);
  ctx.fillStyle = p.fill;
  ctx.strokeStyle = p.stroke;
  ctx.lineWidth = 1;
  ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
  ctx.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h);
  if (message !== null) {
    const size = Math.max(10, Math.min(14, f.w / 12));
    ctx.fillStyle = p.text;
    ctx.font = `${String(size)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(message, 0, 0, Math.max(10, f.w - 12));
  }
  ctx.restore();
}

export function createImageKind(
  runtime: ImagesRuntime,
  blobStore: Pick<BlobStore, 'get'>,
): ItemKind {
  return {
    kind: 'image',
    layer: 'canvas',
    bounds: (item) => frameBounds(item.frame),
    hitTest: (item, at, tolerancePt) => frameHit(item.frame, at, tolerancePt),
    transform(item, m): ItemPatch {
      return { frame: transformFrame(item.frame, m) };
    },
    render(ctx: Ctx2D, item: ItemRecord, _tile: TileView, env: ItemEnv): 'done' | 'pending' {
      const img = asImage(item);
      const host = runtime.hosts.get(env.engine);
      if (host?.croppingItemId() === item.id) return 'done';
      const found = runtime.cache.lookup(img.blob);
      switch (found.state) {
        case 'ready': {
          const crop = img.crop ?? FULL;
          const { width, height, source } = found.image;
          const f = img.frame;
          ctx.save();
          ctx.translate(f.x + f.w / 2, f.y + f.h / 2);
          ctx.rotate(f.rot);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(
            source,
            crop.x * width,
            crop.y * height,
            crop.w * width,
            crop.h * height,
            -f.w / 2,
            -f.h / 2,
            f.w,
            f.h,
          );
          ctx.restore();
          return 'done';
        }
        case 'loading':
          return 'pending';
        case 'missing':
          drawPlaceholder(
            ctx,
            img.frame,
            env.tone(),
            found.showMessage ? runtime.missingMessage(found.unavailable) : null,
          );
          return found.showMessage ? 'done' : 'pending';
        case 'failed':
          drawPlaceholder(ctx, img.frame, env.tone(), null);
          return 'done';
      }
    },
    exportPart(item: ItemRecord, _env: ExportEnv): Promise<ExportItem> {
      const img = asImage(item);
      return Promise.resolve({
        kind: 'image',
        sha256: img.blob,
        mime: img.mime === 'image/png' ? 'image/png' : 'image/jpeg',
        frame: img.frame,
        crop: img.crop,
      });
    },
    capture(item) {
      const sha = asImage(item).blob;
      for (const lookup of runtime.assetLookups) {
        const bytes = lookup(sha);
        if (bytes !== null) return { bytes };
      }
      return undefined;
    },
    async prepareClone(item, o) {
      const img = asImage(item);
      const blob = await blobStore.get(img.blob);
      const carried = (o.payload as { bytes?: unknown } | undefined)?.bytes;
      let existing: number | null = null;
      for (const lookup of runtime.assetLookups) {
        existing = lookup(img.blob);
        if (existing !== null) break;
      }
      const local = blob?.size ?? 0;
      // A blob missing on this device must not shrink an asset entry that already knows its size.
      const bytes =
        existing !== null
          ? Math.max(existing, local)
          : local > 0
            ? local
            : typeof carried === 'number'
              ? carried
              : 0;
      o.registerAsset({ sha256: img.blob, kind: 'image', mime: img.mime, bytes });
      return {
        kind: 'image',
        frame: img.frame,
        blob: img.blob,
        crop: img.crop,
        px: img.px,
        mime: img.mime,
        ...(img.alt === undefined ? {} : { alt: img.alt }),
        ...(img.unknownFields === undefined ? {} : { extra: img.unknownFields }),
      };
    },
    onTap(item, at, _ctx, env) {
      return runtime.hosts.get(env.engine)?.handleTap(item.id, at) ?? false;
    },
  };
}
