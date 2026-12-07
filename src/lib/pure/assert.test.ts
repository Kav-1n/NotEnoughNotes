import { describe, expect, it } from 'vitest';
import { assertNever, invariant } from './assert';

describe('src/lib/pure/assert.ts', () => {
  it('narrows truthy conditions and throws on falsy conditions', () => {
    const resolveMaybe = (flag: boolean): string | null => (flag ? 'ready' : null);
    const maybeValue = resolveMaybe(true);
    invariant(maybeValue !== null, 'must exist');
    expect(maybeValue).toBe('ready');

    expect(() => {
      invariant(false, 'broken invariant');
    }).toThrow('Invariant failed: broken invariant');
  });

  it('throws on unexpected values in assertNever', () => {
    expect(() => assertNever('unexpected' as never, 'tool kind')).toThrow(
      'Exhaustiveness check failed (tool kind): unexpected',
    );
  });
});
