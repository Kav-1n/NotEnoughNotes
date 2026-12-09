// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { TagChip } from './TagChip';

afterEach(cleanup);

describe('[APP-1] Q2 TagChip accessibility regressions', () => {
  it('sets active TagChip count to --text-secondary so light-mode contrast on --bg-selected meets WCAG 1.4.3 (>= 4.5:1)', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const indicatorsCss = fs.readFileSync(
      path.join(getRepoRoot(), 'src/ui/primitives/Indicators.module.css'),
      'utf8',
    );
    expect(indicatorsCss).toMatch(
      /\.tagChipBtnActive\s+\.tagChipCount\s*\{[^}]*color:\s*var\(--text-secondary\)/,
    );
  });

  it('renders selected TagChip with aria-pressed="true" and <bdi> count', () => {
    render(<TagChip label="Calculus" count={12} selected onClick={vi.fn()} />);
    const btn = screen.getByRole('button', { name: /Calculus/i });
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.querySelector('bdi')?.textContent).toBe('12');
  });
});
