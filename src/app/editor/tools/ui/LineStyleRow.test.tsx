/**
 * Line style row (C6 item 9): a radiogroup named "Line style" with Solid, Dashed and Dotted for the Ballpoint and the
 * Fineliner, arrow keys move the choice, and pens that cannot dash get no row. `presetLineStyle` gives a preset its
 * `lineStyle` only when the pen draws dashed or dotted. The Width picker's preview strip draws the pen's line style
 * with DASH_CONFIG's lengths (C6 item 9; review major 1 group 6).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL, withLineStyle } from '@/ink';
import { DASH_CONFIG } from '@/ink/dash';
import { DEFAULT_PEN_STYLE } from '@/engine/tools/prefs';
import { LineStyleRow, presetLineStyle } from './LineStyleRow';
import { WidthPicker, type WidthPickerProps } from './WidthPicker';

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

describe('WidthPicker preview strip line style (C6 item 9)', () => {
  /** Renders the picker and returns the preview strip's path. */
  function strip(
    value: number,
    mode: WidthPickerProps['mode'],
    lineStyle?: WidthPickerProps['lineStyle'],
  ): Element {
    const { container } = render(
      <WidthPicker
        label="Width"
        value={value}
        min={0.5}
        max={40}
        quickWidths={[1, 2, 4]}
        mode={mode}
        onChange={() => undefined}
        {...(lineStyle === undefined ? {} : { lineStyle })}
      />,
    );
    const path = container.querySelector('[role="img"] path');
    if (path === null) throw new Error('no preview path');
    return path;
  }

  it('draws dashes and dots with the engine lengths at the strip width, round caps taken out', () => {
    // Hand-worked patterns: [value, dashed, dotted]. The strip clamps its width to 1…28, so 0.5 draws at 1.
    const cases = [
      [2, '6 6', '0 4'],
      [0.5, '3 3.5', '0 3'],
      [6, '18 18', '0 12'],
      [40, '84 84', '0 56'],
    ] as const;
    for (const [value, dashed, dotted] of cases) {
      const dashPath = strip(value, 'pen', 'dashed');
      expect(dashPath.getAttribute('stroke-dasharray'), `dashed at ${String(value)}`).toBe(dashed);
      expect(dashPath.getAttribute('data-line-style')).toBe('dashed');
      expect(dashPath.getAttribute('stroke-linecap')).toBe('round');
      cleanup();
      const dotPath = strip(value, 'pen', 'dotted');
      expect(dotPath.getAttribute('stroke-dasharray'), `dotted at ${String(value)}`).toBe(dotted);
      expect(dotPath.getAttribute('data-line-style')).toBe('dotted');
      cleanup();

      // The same lengths come from DASH_CONFIG, so a change there that the strip does not follow fails here.
      const w = Math.min(28, Math.max(1, value));
      const dash = Math.max(DASH_CONFIG.dashPerWidth * w, DASH_CONFIG.dashMin);
      const gap = Math.max(DASH_CONFIG.gapPerWidth * w, DASH_CONFIG.gapMin);
      const pitch = Math.max(DASH_CONFIG.dotPitchPerWidth * w, w + DASH_CONFIG.dotPitchPlus);
      expect(dashed).toBe(`${String(dash - w)} ${String(gap + w)}`);
      expect(dotted).toBe(`0 ${String(pitch)}`);
    }
  });

  it('draws a solid strip with no pattern, and the highlighter never takes a line style', () => {
    for (const lineStyle of ['solid', undefined] as const) {
      const path = strip(2, 'pen', lineStyle);
      expect(path.hasAttribute('stroke-dasharray')).toBe(false);
      expect(path.getAttribute('data-line-style')).toBe('solid');
      cleanup();
    }
    for (const lineStyle of ['dashed', 'dotted'] as const) {
      const path = strip(4, 'highlighter', lineStyle);
      expect(path.hasAttribute('stroke-dasharray')).toBe(false);
      expect(path.hasAttribute('data-line-style')).toBe(false);
      expect(path.getAttribute('stroke-linecap')).toBe('butt');
      cleanup();
    }
  });
});
