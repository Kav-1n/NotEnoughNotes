import type { CameraState } from '../types';

export type LastView = Readonly<Record<string, CameraState & { readonly openedAt: number }>>;

export function parseLastView(raw: unknown): LastView {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const valid: [string, LastView[string]][] = [];
  for (const [id, value] of Object.entries(raw)) {
    if (typeof value !== 'object' || value === null) continue;
    const { pageId, zoom, topPt, openedAt, xPt, fitWidth } = value as Record<string, unknown>;
    if (
      typeof pageId !== 'string' ||
      !pageId ||
      typeof zoom !== 'number' ||
      !Number.isFinite(zoom) ||
      zoom <= 0 ||
      typeof topPt !== 'number' ||
      !Number.isFinite(topPt) ||
      typeof openedAt !== 'number' ||
      !Number.isFinite(openedAt)
    )
      continue;
    valid.push([
      id,
      {
        pageId,
        zoom,
        topPt,
        openedAt,
        fitWidth: fitWidth === true,
        ...(typeof xPt === 'number' && Number.isFinite(xPt) ? { xPt } : {}),
      },
    ]);
  }
  valid.sort((a, b) => b[1].openedAt - a[1].openedAt);
  return Object.fromEntries(valid.slice(0, 200));
}
