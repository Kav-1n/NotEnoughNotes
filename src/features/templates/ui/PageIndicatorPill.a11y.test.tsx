// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { PageIndicatorPill } from './PageIndicatorPill';

vi.mock('../extension', () => ({
  extensionContextOf: () => ({
    camera: { fitWidthZoom: () => 1 },
    actions: { invoke: vi.fn() },
  }),
}));

afterEach(cleanup);

function fakeEngine(opts: {
  index: number;
  total: number;
  zoom: number;
  fitWidth: boolean;
}): Engine {
  const pageSnap = {
    index: opts.index,
    total: opts.total,
    currentPageId: 'p1',
  };
  const viewportSnap = {
    zoom: opts.zoom,
    fitWidth: opts.fitWidth,
    scrollX: 0,
    scrollY: 0,
  };
  const emptySnap = {};
  return {
    subscribe: () => () => undefined,
    getSnapshot: (topic: string) => {
      if (topic === 'page') return pageSnap;
      if (topic === 'viewport') return viewportSnap;
      return emptySnap;
    },
  } as unknown as Engine;
}

describe('[PAGE-1] Q2 PageIndicatorPill WCAG 2.5.3 label-in-name regression', () => {
  it('starts the accessible name with the visible text including the zoom suffix when zoomed', () => {
    const engine = fakeEngine({ index: 0, total: 2, zoom: 2.5, fitWidth: false });
    render(
      <PageIndicatorPill engine={engine} notebookId="nb1" widthClass="regular" hand="right" />,
    );

    const btn = screen.getByRole('button');
    const visible = btn.textContent.trim().replace(/\s+/g, ' ');
    const label = btn.getAttribute('aria-label') ?? '';
    expect(visible).toBe('1 of 2 · 250%');
    expect(label.startsWith(visible)).toBe(true);
    expect(label).toBe('1 of 2 · 250%, page navigator');
  });

  it('uses the compact pageIndicatorA11y label at fit-width without zoom suffix', () => {
    const engine = fakeEngine({ index: 1, total: 5, zoom: 1, fitWidth: true });
    render(
      <PageIndicatorPill engine={engine} notebookId="nb1" widthClass="regular" hand="right" />,
    );

    const btn = screen.getByRole('button');
    const visible = btn.textContent.trim().replace(/\s+/g, ' ');
    const label = btn.getAttribute('aria-label') ?? '';
    expect(visible).toBe('2 of 5');
    expect(label.startsWith(visible)).toBe(true);
  });
});
