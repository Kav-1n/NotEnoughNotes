import { describe, expect, it } from 'vitest';
import { INK_ALGORITHM_VERSION } from './index';

describe('src/ink/index.ts', () => {
  it('exposes the deterministic ink algorithm version', () => {
    expect(INK_ALGORITHM_VERSION).toBe(1);
  });
});
