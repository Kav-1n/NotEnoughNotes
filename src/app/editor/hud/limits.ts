/**
 * The memory limits and time budgets the diagnostics HUD shows its figures against and flags when they are passed
 * (Q1 §4; `P-MEM`, `P-MOVE`): the tile pool's cap, the page documents the engine keeps open around one visible page,
 * and the per-move and wet-draw budgets.
 */
import { OPEN_PAGES } from '@/engine/layout/layout';
import { POOL_CAP_BYTES } from '@/engine/render/pool';
import type { PagesApi } from '@/engine/types';

/** Page documents open around one visible page: it ± `OPEN_PAGES` (ADR-0002 §11). */
export const PAGE_DOC_WINDOW = 2 * OPEN_PAGES + 1;

/** The tile pool's cap in MB. */
export const TILE_CAP_MB = POOL_CAP_BYTES / (1024 * 1024);

/** p95 JS per pointermove (PRD §7.1 "Per-pointer-event JS"; Q1 `P-MOVE`). */
export const MOVE_BUDGET_MS = 4;

/** p95 wet-ink draw per pointermove (Q1 `P-MOVE`). */
export const WET_BUDGET_MS = 1.5;

/** How many of the notebook's pages have their document open (`PagesApi.page` is non-null only while it is). */
export function openPageDocs(pages: Pick<PagesApi, 'list' | 'page'>): number {
  let open = 0;
  for (const { id } of pages.list()) if (pages.page(id) !== null) open += 1;
  return open;
}
