import { describe, expect, it } from 'vitest';
import { createRecordingContext, type RecordingContext2D } from '@/test/recordingContext';
import { createBackgroundRegistry } from '../registries';
import type {
  BackgroundEnv,
  BackgroundFactory,
  Ctx2D,
  PageBackground,
  PageRecord,
  TileView,
} from '../types';
import { paperTone, plainBackground } from './plainBackground';

const page = (paper: string): PageRecord => ({
  id: 'p1',
  order: 'a',
  size: { w: 600, h: 800 },
  template: null,
  paper,
  bookmarked: false,
  createdAt: { ms: 1, counter: 0 },
});

const TILE: TileView = {
  pageId: 'p1',
  rect: { x: 0, y: 256, w: 256, h: 128 },
  zoom: 1,
  dpr: 2,
  scale: 2,
  widthPx: 512,
  heightPx: 256,
};

function asCtx(rc: RecordingContext2D): Ctx2D {
  return rc as unknown as Ctx2D;
}

function env(vars: Record<string, string>, reads: string[] = []): BackgroundEnv {
  return {
    invalidate: () => undefined,
    paperVar: (paper, name) => {
      reads.push(`${paper}${name}`);
      return vars[paper] ?? '';
    },
  };
}

describe('plainBackground', () => {
  it('fills the tile rect with the paper surface token, cached per paper', () => {
    const reads: string[] = [];
    const bg = plainBackground.create(env({ ivory: ' #faf6ee ' }, reads));
    const rc = createRecordingContext();
    expect(bg.render(asCtx(rc), page('ivory'), TILE)).toBe('done');
    expect(bg.render(asCtx(rc), page('ivory'), TILE)).toBe('done');
    expect(rc.calls('fillRect').map((c) => c.args)).toEqual([
      [0, 256, 256, 128],
      [0, 256, 256, 128],
    ]);
    expect(rc.fillStyle).toBe('#faf6ee');
    expect(reads).toEqual(['ivory--paper-surface']);
  });

  it('falls back to white when the token is unresolved', () => {
    const bg = plainBackground.create(env({}));
    const rc = createRecordingContext();
    bg.render(asCtx(rc), page('white'), TILE);
    expect(rc.fillStyle).toBe('#ffffff');
  });

  it('reports the tone of each paper; unknown papers are unknown (treated as light)', () => {
    const bg = plainBackground.create(env({}));
    expect(bg.tone(page('dark'))).toBe('dark');
    expect(bg.tone(page('oled'))).toBe('dark');
    expect(bg.tone(page('white'))).toBe('light');
    expect(bg.tone(page('ivory'))).toBe('light');
    expect(bg.tone(page('lavenderMist'))).toBe('light');
    expect(paperTone('sepia')).toBe('unknown');
    expect(() => {
      bg.release('p1');
      bg.destroy();
    }).not.toThrow();
  });

  it('a second template registration wins and its unsubscribe restores the built-in', () => {
    const registry = createBackgroundRegistry();
    registry.register('template', plainBackground);
    const other: BackgroundFactory = { create: () => ({}) as PageBackground };
    const off = registry.register('template', other);
    expect(registry.current('template')).toBe(other);
    off();
    expect(registry.current('template')).toBe(plainBackground);
  });
});
