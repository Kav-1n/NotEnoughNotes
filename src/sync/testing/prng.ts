/**
 * Small seeded PRNG for the sync fakes and the simulator (mulberry32). Deterministic for a seed,
 * so every failing property run can be replayed from its seed.
 */
export interface Prng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** True with probability `p`. */
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** Lowercase base-36 string of `length` characters. */
  id(length?: number): string;
}

export function createPrng(seed: number): Prng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (maxExclusive: number): number => Math.floor(next() * Math.max(maxExclusive, 1));
  return {
    next,
    int,
    chance: (p) => next() < p,
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) {
        throw new RangeError('pick from an empty list');
      }
      return items[int(items.length)] as T;
    },
    id(length = 16) {
      let out = '';
      for (let i = 0; i < length; i++) {
        out += int(36).toString(36);
      }
      return out;
    },
  };
}

/** Seeded `IdFactory` for deterministic test services. */
export function createSeededIds(seed: number): { newId(): string } {
  const prng = createPrng(seed);
  return { newId: () => prng.id(21) };
}
