// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createEngineDom } from './dom';

describe('[PAGE-1] Q2 engine DOM page & ink ARIA hierarchy (WCAG 4.1.2)', () => {
  it('renders .page as role="group" labelled "Page n of N", .page-ink as role="img" labelled "Handwriting", and .text-layer as a sibling of .page-ink', () => {
    const container = document.createElement('div');
    document.body.append(container);
    try {
      const dom = createEngineDom(container, 'Notebook canvas');
      expect(dom.viewport.getAttribute('tabindex')).toBe('-1');
      expect(dom.viewport.getAttribute('role')).toBe('group');
      expect(dom.viewport.getAttribute('aria-label')).toBe('Notebook canvas');

      const page = dom.createPage('p1', 'Page 1 of 3', 'Handwriting');
      expect(page.element.getAttribute('role')).toBe('group');
      expect(page.element.getAttribute('aria-label')).toBe('Page 1 of 3');

      const ink = page.element.querySelector('.page-ink');
      const text = page.element.querySelector('.text-layer');
      expect(ink).not.toBeNull();
      expect(text).not.toBeNull();
      expect(ink?.getAttribute('role')).toBe('img');
      expect(ink?.getAttribute('aria-label')).toBe('Handwriting');
      // .text-layer must be a direct sibling of .page-ink inside .page, never nested inside role="img".
      expect(text?.parentElement).toBe(page.element);
      expect(ink?.contains(text ?? null)).toBe(false);

      // Updating the page label updates .page's aria-label cleanly.
      page.describe('Page 2 of 3', 'white');
      expect(page.element.getAttribute('aria-label')).toBe('Page 2 of 3');
    } finally {
      container.remove();
    }
  });
});
