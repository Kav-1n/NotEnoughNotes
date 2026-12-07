import type {
  BackgroundEnv,
  BackgroundFactory,
  Ctx2D,
  PageBackground,
  PageRecord,
  PageTone,
  TileView,
} from '../types';

/** Papers whose surface is dark (design tokens `[data-paper='dark'|'oled']`). */
const DARK_PAPERS: ReadonlySet<string> = new Set(['dark', 'oled']);
/** Papers whose surface is light. Anything else reports `'unknown'`, which the engine treats as light (ruling 13). */
const LIGHT_PAPERS: ReadonlySet<string> = new Set(['white', 'ivory', 'lavenderMist']);

/** Used only when the token cannot be resolved (e.g. a headless test without the design CSS). */
const FALLBACK_SURFACE = '#ffffff';

/** The tone a paper name implies. */
export function paperTone(paper: string): PageTone {
  if (DARK_PAPERS.has(paper)) return 'dark';
  if (LIGHT_PAPERS.has(paper)) return 'light';
  return 'unknown';
}

/**
 * The built-in `'template'` background: a plain sheet in the page's paper colour (`--paper-surface`). B4 registers
 * the real template renderer on top of it; unsubscribing B4's registration restores this one (N3).
 */
export const plainBackground: BackgroundFactory = {
  create(env: BackgroundEnv): PageBackground {
    const surfaces = new Map<string, string>();
    const surface = (paper: string): string => {
      let value = surfaces.get(paper);
      if (value === undefined) {
        value = env.paperVar(paper, '--paper-surface').trim();
        if (value === '') value = FALLBACK_SURFACE;
        surfaces.set(paper, value);
      }
      return value;
    };
    return {
      render(ctx: Ctx2D, page: PageRecord, tile: TileView): 'done' {
        ctx.fillStyle = surface(page.paper);
        ctx.fillRect(tile.rect.x, tile.rect.y, tile.rect.w, tile.rect.h);
        return 'done';
      },
      tone(page: PageRecord): PageTone {
        return paperTone(page.paper);
      },
      release(): void {
        // Nothing is cached per page.
      },
      destroy(): void {
        surfaces.clear();
      },
    };
  },
};
