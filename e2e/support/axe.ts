import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from './test.ts';

/**
 * Mandatory WCAG 2.2 AA & best-practice axe tags from ADR-0007 §5.
 */
export const NEN_AXE_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
  'best-practice',
] as const;

export interface AxeCheckOptions {
  /** Only disable a rule for a confirmed false positive, with an inline justification comment. */
  readonly disableRules?: readonly string[];
}

export async function expectNoAxeViolations(
  page: Page,
  options: AxeCheckOptions = {},
): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags([...NEN_AXE_TAGS]);
  if (options.disableRules && options.disableRules.length > 0) {
    builder = builder.disableRules([...options.disableRules]);
  }
  const results = await builder.analyze();
  const formatted = results.violations.map((v) => {
    const targets = v.nodes.map((n) => n.target.join(' ')).join(', ');
    return `[${v.impact ?? 'unknown'}] ${v.id}: ${v.help} (targets: ${targets})`;
  });
  expect(formatted, `Axe accessibility violations:\n${formatted.join('\n')}`).toEqual([]);
}
