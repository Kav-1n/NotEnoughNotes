/*
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 *
 * The kernels below are adapted from fdlibm as kept in FreeBSD:
 *   https://github.com/freebsd/freebsd-src/blob/main/lib/msun/src/k_sin.c
 *   https://github.com/freebsd/freebsd-src/blob/main/lib/msun/src/k_cos.c
 * at FreeBSD commit 0dd5a5603e7a33d976f8e6015620bbc79839c609 for both files (verified by the
 * B1a reviewer through the GitHub commits API on 2026-12-07; the polynomial coefficients
 * S1–S6 and C1–C6 are fdlibm's, unchanged since 1993).
 *
 * Adaptations (NotEnoughNotes, 2026):
 *   1. Ported from C to TypeScript; `__kernel_sin` / `__kernel_cos` become `kernelSin` /
 *      `kernelCos`.
 *   2. The tail argument `y` is always 0 (and `iy` is 0), so the `y` terms are dropped:
 *      `kernelSin` is upstream's `iy == 0` branch and `kernelCos` drops `- x*y`.
 *   3. Argument reduction is not fdlibm's `__ieee754_rem_pio2`: a two-constant Cody–Waite
 *      reduction by π/2 (`reduce`), enough for |x| ≤ 1e6.
 *   4. The quadrant dispatch (`detSin`, `detCos`) is new code.
 */

/**
 * Deterministic sine and cosine for the outline core.
 *
 * `Math.sin` and `Math.cos` are not required to be correctly rounded, so engines may differ in
 * the last bit. Outlines must be bit-identical everywhere (ADR-0002 §7, "old strokes keep
 * rendering identically"), so the core uses these instead: a Cody–Waite reduction by π/2 and
 * the fdlibm minimax kernels (Sun Microsystems' notice above), using only `+ − ×` and
 * `Math.round`, which IEEE 754 fixes exactly.
 * Accurate to about 1 ulp for |x| ≤ 1e6 (ink angles stay within a few turns).
 */

const PIO2_1 = 1.5707963267341256; // first 33 bits of π/2
const PIO2_1T = 6.077100506506192e-11; // π/2 − PIO2_1
const TWO_OVER_PI = 0.6366197723675814;

const S1 = -1.6666666666666632e-1;
const S2 = 8.333333333322489e-3;
const S3 = -1.984126982985795e-4;
const S4 = 2.7557313707070068e-6;
const S5 = -2.5050760253406863e-8;
const S6 = 1.58969099521155e-10;

const C1 = 4.16666666666666e-2;
const C2 = -1.388888888887411e-3;
const C3 = 2.480158728947673e-5;
const C4 = -2.7557314351390663e-7;
const C5 = 2.087572321298175e-9;
const C6 = -1.1359647557788195e-11;

function kernelSin(x: number): number {
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x + v * (S1 + z * r);
}

function kernelCos(x: number): number {
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  const hz = 0.5 * z;
  const w = 1 - hz;
  return w + (1 - w - hz + z * r);
}

function reduce(x: number): { r: number; quadrant: number } {
  const k = Math.round(x * TWO_OVER_PI);
  const r = x - k * PIO2_1 - k * PIO2_1T;
  return { r, quadrant: ((k % 4) + 4) % 4 };
}

/** Deterministic `sin(x)`. */
export function detSin(x: number): number {
  const { r, quadrant } = reduce(x);
  switch (quadrant) {
    case 0:
      return kernelSin(r);
    case 1:
      return kernelCos(r);
    case 2:
      return -kernelSin(r);
    default:
      return -kernelCos(r);
  }
}

/** Deterministic `cos(x)`. */
export function detCos(x: number): number {
  const { r, quadrant } = reduce(x);
  switch (quadrant) {
    case 0:
      return kernelCos(r);
    case 1:
      return -kernelSin(r);
    case 2:
      return -kernelCos(r);
    default:
      return kernelSin(r);
  }
}
