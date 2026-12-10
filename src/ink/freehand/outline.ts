/*
 * Adapted from perfect-freehand 1.2.3 (packages/perfect-freehand/src/getStrokeOutlinePoints.ts,
 * constants.ts and vec.ts) by Stephen Ruiz.
 *
 *   Source:    https://github.com/steveruizok/perfect-freehand
 *   Version:   1.2.3, gitHead f56f097e0e211fffa1601b93883e4d9f9dccf122
 *   npm:       perfect-freehand@1.2.3, integrity
 *              sha512-bHZSfqDHGNlPpgH2yxXgPHlQSPpEbo+qg7li0M78J9vNAi2yjwLeA4x79BEQhX44lEWpCLSFCeRZwpw0niiXPA==
 *              (npm ships built JS only; this file was adapted from the TypeScript source)
 *
 * MIT License
 *
 * Copyright (c) 2021 Stephen Ruiz Ltd
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * Changes (NotEnoughNotes task B1a, 2026-12-07):
 *  1. Typed arrays and scalar arguments instead of per-point `[x, y]` arrays and objects; the
 *     outline is built by a resumable forward step (`stepOutlinePoint`) over a copyable cursor
 *     plus a separate cap/assembly pass (`assembleOutline`), so committed points never change.
 *  2. Per-point half-widths are passed in (computed by `src/ink/pens.ts`); removed `size`,
 *     `thinning`, `easing`, `getStrokeRadius`, `simulatePressure` and the first-10-points
 *     pressure average (`computeInitialPressure`), which looked ahead.
 *  3. Removed `getStrokePoints` (`streamline`, the minimum-length start skip, the two-point
 *     interpolation and the one-point offset); the caller supplies points and vectors.
 *  4. Tapers are bounded lengths passed in (no `taper: true` = total length); the end-noise
 *     threshold is passed in (upstream: the constant 3).
 *  5. Integer loop counters with precomputed rotation tables (cosines and sines of exact
 *     multiples of π, computed by the caller with a deterministic sine) replace float `t`
 *     accumulation, `Math.sin`/`Math.cos` and `FIXED_PI` (π + 0.0001).
 *  6. The round end cap steps by π/10 for k = 1..29 (upstream: 3π/29 for k = 1..28), so its
 *     vertices lie on a regular 20-gon and reflected strokes get the same cap.
 *  7. `drawDot` keeps its 13 segments but takes the radius directly; the chisel dot lives in
 *     the caller.
 *  8. This folder imports nothing.
 *
 * Changes (NotEnoughNotes task HF4a, 2026-12-09): white cuts across strokes. Raw Pencil input is
 * denser and noisier than upstream's streamlined points, and a turn back shorter than the
 * stroke's half-width (tremor, whole-CSS-px coordinates, a hairpin) swapped the two sides
 * without a cap, so the nonzero fill cancelled to 0 right across the stroke.
 *  9. A corner cap turns from this point's own vector (or the reference vector of change 11),
 *     not the last regular point's, and leaves `prevV` reversed, as the cap leaves the sides.
 * 10. A regular point turning more than 60° (`nextDpr < 0.5`) offsets along the normalised
 *     bisector of its two vectors, not upstream's lerp, which is up to 16 % short there and
 *     swings to the next vector alone towards 90°, so the side lands on the incoming segment's
 *     line and pinches the stroke at every step of a whole-px staircase.
 * 11. A turn back within one radius spread over several points (each under 90°) is a corner:
 *     the caller passes a reference vector (`rvx`, `rvy`) pointing back to the latest point at
 *     least a radius behind (not past the last cap, `capI`), and a next vector against it caps.
 * 12. The first point after a cap adds both sides, whatever their distance to the cap's ends.
 * 13. The caller passes `minDistance` as `min((width × smoothing)², radius²)` (upstream's alone
 *     for the fountain and the highlighter, whose radius follows each point's direction): the
 *     upstream spacing exceeds the radius² of a light ballpoint line and let one side lag a
 *     whole radius behind on diagonal staircases.
 */

/** Rotation tables: `arc*` = π·k/13 (k = 0..13), `end*` = π·k/10 (k = 0..29), `dot*` = 2π·k/13 (k = 0..13). */
export interface CapTables {
  readonly arcCos: readonly number[]
  readonly arcSin: readonly number[]
  readonly endCos: readonly number[]
  readonly endSin: readonly number[]
  readonly dotCos: readonly number[]
  readonly dotSin: readonly number[]
}

export const CORNER_CAP_SEGMENTS = 13
export const START_CAP_SEGMENTS = 13
export const END_CAP_STEPS = 29
export const END_CAP_DIVISIONS = 10
export const DOT_SEGMENTS = 13
export const MIN_RADIUS = 0.01

/** Left and right offset points, flat `x, y` pairs, grown by the step. */
export interface SideBuffers {
  left: Float64Array
  right: Float64Array
}

/** The resumable forward state. Plain scalars: copy it with `{ ...cursor }`. */
export interface OutlineCursor {
  leftLen: number
  rightLen: number
  prevLX: number
  prevLY: number
  prevRX: number
  prevRY: number
  prevVX: number
  prevVY: number
  isPrevSharp: boolean
  /** Index of the last point that drew a corner cap (-1: none yet). Change 11. */
  capI: number
  radius: number
  firstRadius: number
}

export function createCursor(): OutlineCursor {
  return {
    leftLen: 0,
    rightLen: 0,
    prevLX: 0,
    prevLY: 0,
    prevRX: 0,
    prevRY: 0,
    prevVX: 0,
    prevVY: 0,
    isPrevSharp: false,
    capI: -1,
    radius: 0,
    firstRadius: NaN,
  }
}

export function createSideBuffers(): SideBuffers {
  return { left: new Float64Array(256), right: new Float64Array(256) }
}

function reserve(bufs: SideBuffers, cur: OutlineCursor, extraPoints: number): void {
  const need = (Math.max(cur.leftLen, cur.rightLen) + extraPoints) * 2
  if (bufs.left.length < need) {
    const next = new Float64Array(Math.max(need, bufs.left.length * 2))
    next.set(bufs.left)
    bufs.left = next
  }
  if (bufs.right.length < need) {
    const next = new Float64Array(Math.max(need, bufs.right.length * 2))
    next.set(bufs.right)
    bufs.right = next
  }
}

function pushLeft(bufs: SideBuffers, cur: OutlineCursor, x: number, y: number): void {
  bufs.left[cur.leftLen * 2] = x
  bufs.left[cur.leftLen * 2 + 1] = y
  cur.leftLen++
}

function pushRight(bufs: SideBuffers, cur: OutlineCursor, x: number, y: number): void {
  bufs.right[cur.rightLen * 2] = x
  bufs.right[cur.rightLen * 2 + 1] = y
  cur.rightLen++
}

/** Upstream taper easings: start `t(2 − t)`, end `(t − 1)³ + 1`. */
function taperStartEase(t: number): number {
  return t * (2 - t)
}

function taperEndEase(t: number): number {
  const u = t - 1
  return u * u * u + 1
}

/**
 * Processes kept point `i` at (px, py) with vector (vx, vy) (unit, pointing back to the
 * previous point; point 0 uses point 1's) and the next point's vector (nvx, nvy), ignored when
 * `isLast`. (rvx, rvy) is the unit reference vector of change 11, from this point back to the
 * latest point at least a radius behind it and not before the last cap (this point's own
 * vector when there is none). `radius` is the untapered half-width; tapers and end noise use
 * the running and total lengths. Upstream's main loop body, one point at a time.
 */
export function stepOutlinePoint(
  cur: OutlineCursor,
  bufs: SideBuffers,
  tables: CapTables,
  i: number,
  px: number,
  py: number,
  vx: number,
  vy: number,
  nvx: number,
  nvy: number,
  rvx: number,
  rvy: number,
  isLast: boolean,
  untaperedRadius: number,
  runningLength: number,
  totalLength: number,
  taperStart: number,
  taperEnd: number,
  endNoise: number,
  minDistance: number,
): void {
  if (i === 0) {
    cur.prevVX = vx
    cur.prevVY = vy
    cur.prevLX = px
    cur.prevLY = py
    cur.prevRX = px
    cur.prevRY = py
  }

  // Removes noise from the end of the line
  if (!isLast && totalLength - runningLength < endNoise) {
    return
  }

  let radius = untaperedRadius
  if (Number.isNaN(cur.firstRadius)) {
    cur.firstRadius = radius
  }

  const taperStartStrength =
    runningLength < taperStart ? taperStartEase(runningLength / taperStart) : 1
  const taperEndStrength =
    totalLength - runningLength < taperEnd
      ? taperEndEase((totalLength - runningLength) / taperEnd)
      : 1
  radius = Math.max(MIN_RADIUS, radius * Math.min(taperStartStrength, taperEndStrength))
  cur.radius = radius

  reserve(bufs, cur, CORNER_CAP_SEGMENTS + 1)

  const nextX = isLast ? vx : nvx
  const nextY = isLast ? vy : nvy
  const nextDpr = isLast ? 1.0 : vx * nextX + vy * nextY
  const prevDpr = vx * cur.prevVX + vy * cur.prevVY

  const isPointSharpCorner = prevDpr < 0 && !cur.isPrevSharp
  const isNextPointSharpCorner = nextDpr < 0
  // Change 11: a reversal spread over several points, each turning less than a right angle,
  // is a corner too when the path turns back within the radius.
  const isReversal = !isLast && rvx * nextX + rvy * nextY < 0

  if (isPointSharpCorner || isNextPointSharpCorner || isReversal) {
    // Sharp corner: draw a rounded cap (per(cap vector) × radius, rotated both ways). Change 9:
    // a corner at this point turns from this point's own vector (upstream: the last regular
    // point's, which is off by up to a right angle after a near-right-angle turn and reversed
    // after another cap); a turn already behind it keeps the previous vector.
    const cvx = isNextPointSharpCorner ? vx : isReversal ? rvx : cur.prevVX
    const cvy = isNextPointSharpCorner ? vy : isReversal ? rvy : cur.prevVY
    const ox = cvy * radius
    const oy = -cvx * radius
    for (let k = 0; k <= CORNER_CAP_SEGMENTS; k++) {
      const c = tables.arcCos[k]!
      const s = tables.arcSin[k]!
      // left: rotate (point - offset) around point by +πk/13
      const lx = -ox
      const ly = -oy
      pushLeft(bufs, cur, lx * c - ly * s + px, lx * s + ly * c + py)
      // right: rotate (point + offset) around point by -πk/13
      pushRight(bufs, cur, ox * c + oy * s + px, -ox * s + oy * c + py)
    }
    cur.prevLX = bufs.left[(cur.leftLen - 1) * 2]!
    cur.prevLY = bufs.left[(cur.leftLen - 1) * 2 + 1]!
    cur.prevRX = bufs.right[(cur.rightLen - 1) * 2]!
    cur.prevRY = bufs.right[(cur.rightLen - 1) * 2 + 1]!
    if (isNextPointSharpCorner || isReversal) {
      cur.isPrevSharp = true
    }
    cur.capI = i
    // Change 9: the cap ends with the sides swapped (left at point + offset), so the side
    // orientation is now that of the reversed cap vector. Upstream keeps the stale vector, and
    // a second cap right after this one (a zigzag, a backtrack shorter than the stroke width)
    // sweeps round the wrong side and twists the outline into a bowtie that the nonzero fill
    // leaves empty across the whole stroke.
    cur.prevVX = -cvx
    cur.prevVY = -cvy
    return
  }

  cur.isPrevSharp = false

  if (isLast) {
    const ox = vy * radius
    const oy = -vx * radius
    pushLeft(bufs, cur, px - ox, py - oy)
    pushRight(bufs, cur, px + ox, py + oy)
    return
  }

  // Regular point: offset = per(lerp(nextVector, vector, nextDpr)) × radius
  let lx = nextX + (vx - nextX) * nextDpr
  let ly = nextY + (vy - nextY) * nextDpr
  if (nextDpr < 0.5) {
    const bx = vx + nextX
    const by = vy + nextY
    const bl = Math.sqrt(bx * bx + by * by)
    lx = bx / bl
    ly = by / bl
  }
  const ox = ly * radius
  const oy = -lx * radius

  const tlx = px - ox
  const tly = py - oy
  const dlx = cur.prevLX - tlx
  const dly = cur.prevLY - tly
  // Change 12: the first point after a corner cap always adds both sides.
  const afterCap = cur.capI === i - 1
  if (i <= 1 || afterCap || dlx * dlx + dly * dly > minDistance) {
    pushLeft(bufs, cur, tlx, tly)
    cur.prevLX = tlx
    cur.prevLY = tly
  }

  const trx = px + ox
  const try_ = py + oy
  const drx = cur.prevRX - trx
  const dry = cur.prevRY - try_
  if (i <= 1 || afterCap || drx * drx + dry * dry > minDistance) {
    pushRight(bufs, cur, trx, try_)
    cur.prevRX = trx
    cur.prevRY = try_
  }

  cur.prevVX = vx
  cur.prevVY = vy
}

/** Cap and taper settings for assembly. */
export interface AssembleOptions {
  readonly roundCaps: boolean
  readonly taperStart: number
  readonly taperEnd: number
}

/**
 * Draws the caps and returns the outline in upstream's winding order: the left side, the end
 * cap, the right side reversed, then the start cap. Needs at least two kept points (one
 * point is a dot). (lastVX, lastVY) is the last point's vector.
 */
export function assembleOutline(
  cur: OutlineCursor,
  bufs: SideBuffers,
  tables: CapTables,
  options: AssembleOptions,
  firstX: number,
  firstY: number,
  lastX: number,
  lastY: number,
  lastVX: number,
  lastVY: number,
): Float64Array {
  const L = cur.leftLen
  const R = cur.rightLen
  const startCount = options.taperStart > 0 ? 0 : options.roundCaps ? START_CAP_SEGMENTS : 4
  const endCount = options.taperEnd > 0 ? 1 : options.roundCaps ? END_CAP_STEPS : 4
  const out = new Float64Array((L + endCount + R + startCount) * 2)
  out.set(bufs.left.subarray(0, L * 2), 0)
  let o = L * 2

  // End cap (direction = per(neg(lastVector)))
  const dx = -lastVY
  const dy = lastVX
  const r = cur.radius
  if (options.taperEnd > 0) {
    out[o++] = lastX
    out[o++] = lastY
  } else if (options.roundCaps) {
    const sx = dx * r
    const sy = dy * r
    for (let k = 1; k <= END_CAP_STEPS; k++) {
      const c = tables.endCos[k]!
      const s = tables.endSin[k]!
      out[o++] = sx * c - sy * s + lastX
      out[o++] = sx * s + sy * c + lastY
    }
  } else {
    out[o++] = lastX + dx * r
    out[o++] = lastY + dy * r
    out[o++] = lastX + dx * r * 0.99
    out[o++] = lastY + dy * r * 0.99
    out[o++] = lastX - dx * r * 0.99
    out[o++] = lastY - dy * r * 0.99
    out[o++] = lastX - dx * r
    out[o++] = lastY - dy * r
  }

  for (let k = R - 1; k >= 0; k--) {
    out[o++] = bufs.right[k * 2]!
    out[o++] = bufs.right[k * 2 + 1]!
  }

  // Start cap
  if (startCount > 0) {
    const rx = bufs.right[0]!
    const ry = bufs.right[1]!
    if (options.roundCaps) {
      const ax = rx - firstX
      const ay = ry - firstY
      for (let k = 1; k <= START_CAP_SEGMENTS; k++) {
        const c = tables.arcCos[k]!
        const s = tables.arcSin[k]!
        out[o++] = ax * c - ay * s + firstX
        out[o++] = ax * s + ay * c + firstY
      }
    } else {
      const cx = bufs.left[0]! - rx
      const cy = bufs.left[1]! - ry
      out[o++] = firstX - cx * 0.5
      out[o++] = firstY - cy * 0.5
      out[o++] = firstX - cx * 0.51
      out[o++] = firstY - cy * 0.51
      out[o++] = firstX + cx * 0.51
      out[o++] = firstY + cy * 0.51
      out[o++] = firstX + cx * 0.5
      out[o++] = firstY + cy * 0.5
    }
  }
  return out
}

/** A round dot: 13 points on a circle of `radius` around (cx, cy), starting at the upper right like upstream. */
export function drawDot(tables: CapTables, cx: number, cy: number, radius: number): Float64Array {
  // upstream: start = prj(center, uni(per(sub(center, center + [1, 1]))), -radius)
  const h = Math.SQRT1_2
  const sx = h * radius
  const sy = -h * radius
  const out = new Float64Array(DOT_SEGMENTS * 2)
  for (let k = 1; k <= DOT_SEGMENTS; k++) {
    const c = tables.dotCos[k]!
    const s = tables.dotSin[k]!
    out[(k - 1) * 2] = sx * c - sy * s + cx
    out[(k - 1) * 2 + 1] = sx * s + sy * c + cy
  }
  return out
}
