import { cleanup, render, screen } from '@testing-library/react';
import { Maximize, Minimize, PointerOff } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon, ICON_NAMES, isIconName } from './Icon';

afterEach(cleanup);

describe('src/ui/icons/Icon', () => {
  it('renders every Lucide and custom glyph icon cleanly with aria-hidden by default', () => {
    expect(ICON_NAMES.length).toBeGreaterThanOrEqual(110);
    const sample = [
      'pencil',
      'pencil-line',
      'ballpoint-pen',
      'crop',
      'square',
      'cloud-check',
      'triangle-exclamation-point',
      'fountain-pen',
      'calligraphy-nib',
      'study-tape',
      'zoom-window',
      'pencil-only',
      'stroke-eraser',
      'partial-eraser',
      'focus-mode',
      'minimize',
    ] as const;

    for (const name of sample) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('width')).toBe('20');
      expect(svg?.getAttribute('height')).toBe('20');
      unmount();
    }
  });

  it('exposes role="img" and aria-label when labelled and honours size tokens', () => {
    render(<Icon name="cloud-check" size="sm" label="Synced" />);
    const img = screen.getByRole('img', { name: 'Synced' });
    expect(img.getAttribute('aria-hidden')).toBeNull();
    expect(img.getAttribute('width')).toBe('16');
    expect(img.getAttribute('stroke-width')).toBe('2');
  });

  it('narrows Action.icon strings via isIconName', () => {
    expect(isIconName('pencil')).toBe(true);
    expect(isIconName('pencil-line')).toBe(true);
    expect(isIconName('ballpoint-pen')).toBe(true);
    expect(isIconName('crop')).toBe(true);
    expect(isIconName('square')).toBe(true);
    expect(isIconName('fountain-pen')).toBe(true);
    expect(isIconName('focus-mode')).toBe(true);
    expect(isIconName('minimize')).toBe(true);
    expect(isIconName('chevron-up')).toBe(true);
    expect(isIconName('nonexistent-icon')).toBe(false);
    expect(isIconName(undefined)).toBe(false);
    expect(isIconName(42)).toBe(false);
  });

  it('G1 ruling 9: pins pencil-only -> PointerOff, focus-mode -> Maximize, and minimize -> Minimize', () => {
    const stripClass = (html: string): string => html.replace(/\sclass="[^"]*"/g, '');
    expect(stripClass(renderToStaticMarkup(<Icon name="pencil-only" />))).toBe(
      stripClass(
        renderToStaticMarkup(
          createElement(PointerOff, { size: 20, strokeWidth: 1.75, 'aria-hidden': 'true' }),
        ),
      ),
    );
    expect(stripClass(renderToStaticMarkup(<Icon name="focus-mode" />))).toBe(
      stripClass(
        renderToStaticMarkup(
          createElement(Maximize, { size: 20, strokeWidth: 1.75, 'aria-hidden': 'true' }),
        ),
      ),
    );
    expect(stripClass(renderToStaticMarkup(<Icon name="minimize" />))).toBe(
      stripClass(
        renderToStaticMarkup(
          createElement(Minimize, { size: 20, strokeWidth: 1.75, 'aria-hidden': 'true' }),
        ),
      ),
    );
  });
});
