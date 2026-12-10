/**
 * More's Fill and Line style rows (C6 item 11): each row shows only while its selection member is not null and its
 * action is registered, the Fill switch is on only when every fillable shape is filled, a mixed line style checks no
 * segment but still takes Tab, and both rows go inert while their actions are disabled (read-only).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Action, ActionRegistry } from '@/engine/actions/types';
import { FillDashRows, fillDashRowsShow } from './FillDashRows';
import { FILL_ACTION_ID, LINE_STYLES, lineStyleActionId } from './fillDash';

afterEach(() => {
  cleanup();
});

function fakeActions(opts: { registered?: boolean; enabled?: boolean } = {}) {
  const registered = opts.registered ?? true;
  const enabled = opts.enabled ?? true;
  const ids = [FILL_ACTION_ID, ...LINE_STYLES.map((s) => lineStyleActionId(s))];
  const byId = new Map<string, Action>(
    ids.map((id) => [
      id,
      { id, group: 'edit', title: id, enabled: () => enabled, run: () => undefined },
    ]),
  );
  const invoke = vi.fn<ActionRegistry['invoke']>(() => Promise.resolve(true));
  const actions: Pick<ActionRegistry, 'get' | 'invoke'> = {
    get: (id) => (registered ? byId.get(id) : undefined),
    invoke,
  };
  return { actions, invoke };
}

describe('FillDashRows', () => {
  it('hides each row while its member is null or its action is missing', () => {
    const { actions } = fakeActions();
    const none = { fill: null, lineStyle: null } as const;
    expect(fillDashRowsShow(actions, none)).toBe(false);
    expect(fillDashRowsShow(actions, {})).toBe(false);
    render(<FillDashRows actions={actions} snap={none} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    cleanup();

    render(<FillDashRows actions={actions} snap={{ fill: 'some', lineStyle: null }} />);
    expect(screen.getByRole('switch', { name: 'Fill shape' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    cleanup();

    render(<FillDashRows actions={actions} snap={{ fill: null, lineStyle: 'dashed' }} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Line style' })).toBeTruthy();
    cleanup();

    const missing = fakeActions({ registered: false }).actions;
    const both = { fill: 'all', lineStyle: 'solid' } as const;
    expect(fillDashRowsShow(missing, both)).toBe(false);
    render(<FillDashRows actions={missing} snap={both} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('puts the Fill label and its switch in one row container (C6 review minor 4)', () => {
    const { actions } = fakeActions();
    render(<FillDashRows actions={actions} snap={{ fill: 'none', lineStyle: null }} />);
    const fill = screen.getByRole('switch', { name: 'Fill shape' });
    const row = fill.parentElement;
    expect(row?.children).toHaveLength(2);
    const label = row?.firstElementChild;
    expect(label?.textContent).toBe('Fill shape');
    expect(label?.getAttribute('aria-hidden')).toBe('true');
    // The row sits inside the padded menu row, like the Line style row.
    expect(row?.parentElement?.parentElement?.getAttribute('data-testid')).toBe(
      'nen-fill-dash-rows',
    );
  });

  it('turns Fill on unless every shape is filled, and applies the chosen line style', () => {
    const { actions, invoke } = fakeActions();
    const { rerender } = render(
      <FillDashRows actions={actions} snap={{ fill: 'some', lineStyle: 'solid' }} />,
    );
    const fill = screen.getByRole('switch', { name: 'Fill shape' });
    expect(fill.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(fill);
    expect(invoke).toHaveBeenLastCalledWith(
      FILL_ACTION_ID,
      { screen: 'editor', source: 'menu' },
      { on: true },
    );

    rerender(<FillDashRows actions={actions} snap={{ fill: 'all', lineStyle: 'solid' }} />);
    const on = screen.getByRole('switch', { name: 'Fill shape' });
    expect(on.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(on);
    expect(invoke).toHaveBeenLastCalledWith(
      FILL_ACTION_ID,
      { screen: 'editor', source: 'menu' },
      { on: false },
    );

    expect(screen.getByRole('radio', { name: 'Solid' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Dotted' }));
    expect(invoke).toHaveBeenLastCalledWith(lineStyleActionId('dotted'), {
      screen: 'editor',
      source: 'menu',
    });
  });

  it('checks no segment for a mixed selection and hands Tab focus to the first segment', () => {
    const { actions } = fakeActions();
    render(<FillDashRows actions={actions} snap={{ fill: null, lineStyle: 'mixed' }} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    const group = screen.getByRole('radiogroup', { name: 'Line style' });
    const wrapper = group.parentElement;
    expect(wrapper?.getAttribute('tabindex')).toBe('0');
    wrapper?.focus();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Solid' }));
  });

  it('goes inert while the actions are disabled (read-only)', () => {
    const { actions, invoke } = fakeActions({ enabled: false });
    render(<FillDashRows actions={actions} snap={{ fill: 'none', lineStyle: 'mixed' }} />);
    const fill = screen.getByRole('switch', { name: 'Fill shape' });
    expect(fill).toHaveProperty('disabled', true);
    for (const radio of screen.getAllByRole('radio'))
      expect(radio).toHaveProperty('disabled', true);
    expect(screen.getByRole('radiogroup').parentElement?.getAttribute('tabindex')).toBeNull();
    fireEvent.click(fill);
    expect(invoke).not.toHaveBeenCalled();
  });
});
