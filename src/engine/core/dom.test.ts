// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createEngineDom } from './dom';

describe('createEngineDom (B3s-fix2 ruling 8)', () => {
  it('marks the focusable viewport as the canvas focus target', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const dom = createEngineDom(container, 'Page canvas');
    container.append(dom.viewport);
    const target = container.querySelector<HTMLElement>('[data-nen-canvas]');
    expect(target).toBe(dom.viewport);
    expect(target?.tabIndex).toBe(-1);
    target?.focus();
    expect(document.activeElement).toBe(target);
    container.remove();
  });
});
