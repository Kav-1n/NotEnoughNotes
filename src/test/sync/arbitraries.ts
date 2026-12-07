/**
 * Shared fast-check settings and arbitraries for the sync tests (B11).
 *
 * `NEN_FC_RUNS` overrides every property suite's `numRuns` (for example `NEN_FC_RUNS=500` for a
 * long soak run); the defaults keep all sync property suites under 60 s locally.
 */

export function fcRuns(defaultRuns: number): number {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const raw = env?.NEN_FC_RUNS;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultRuns;
}
