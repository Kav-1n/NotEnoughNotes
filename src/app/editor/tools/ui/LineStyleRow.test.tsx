/**
 * Line style row (C6 item 9): a radiogroup named "Line style" with Solid, Dashed and Dotted for the Ballpoint and the
 * Fineliner, arrow keys move the choice, and pens that cannot dash get no row. `presetLineStyle` gives a preset its
 * `lineStyle` only when the pen draws dashed or dotted.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL, withLineStyle } from '@/ink';
import { DEFAULT_PEN_STYLE } from '@/engine/tools/prefs';
import { LineStyleRow, presetLineStyle } from './LineStyleRow';

afterEach(() => {
  cleanup();
});

describe('LineStyleRow', () => {
  it('names the radiogroup, checks the stored style and moves with Left and Right', () => {
    const onChange = vi.fn();
    render(
      <LineStyleRow
        penType="fineliner"
        style={withLineStyle(DEFAULT_PEN_STYLE, 'dashed')}
        onChange={onChange}
      />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Line style' });
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['Solid', 'Dashed', 'Dotted']);
    expect(group.contains(radios[0] ?? null)).toBe(true);
    const dashed = screen.getByRole('radio', { name: 'Dashed' });
    expect(dashed.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Solid' }).getAttribute('aria-checked')).toBe('false');

    dashed.focus();
    fireEvent.keyDown(dashed, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('dotted');
    fireEvent.keyDown(dashed, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('solid');
    fireEvent.click(screen.getByRole('radio', { name: 'Dotted' }));
    expect(onChange).toHaveBeenLastCalledWith('dotted');
  });

  it('shows the Ballpoint row too, and no row for the Fountain or the Pencil', () => {
    const { unmount } = render(
      <LineStyleRow penType="ballpoint" style={DEFAULT_PEN_STYLE} onChange={() => undefined} />,
    );
    expect(screen.getByRole('radio', { name: 'Solid' }).getAttribute('aria-checked')).toBe('true');
    unmount();
    for (const penType of ['fountain', 'pencil'] as const) {
      const { container } = render(
        <LineStyleRow
          penType={penType}
          style={withLineStyle(DEFAULT_PEN_STYLE, 'dotted')}
          onChange={() => undefined}
        />,
      );
      expect(container.childElementCount).toBe(0);
      expect(screen.queryByRole('radiogroup')).toBeNull();
      cleanup();
    }
  });

  it('presetLineStyle carries dashed and dotted for the two pens that draw them, and nothing for solid', () => {
    expect(presetLineStyle(TOOL.ballpoint, withLineStyle(DEFAULT_PEN_STYLE, 'dashed'))).toEqual({
      lineStyle: 'dashed',
    });
    expect(presetLineStyle(TOOL.fineliner, withLineStyle(DEFAULT_PEN_STYLE, 'dotted'))).toEqual({
      lineStyle: 'dotted',
    });
    expect(presetLineStyle(TOOL.fineliner, DEFAULT_PEN_STYLE)).toEqual({});
    // A fountain style with a stray bit still makes a solid preset.
    expect(presetLineStyle(TOOL.fountain, withLineStyle(DEFAULT_PEN_STYLE, 'dashed'))).toEqual({});
  });
});
