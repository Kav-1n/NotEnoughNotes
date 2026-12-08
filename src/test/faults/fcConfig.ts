import * as fc from 'fast-check';

/**
 * Shared `fast-check` configuration for Q3 fault-injection property suites (`Q3.md` §5, ruling R4).
 *
 * - Default CI run count: `NEN_FC_RUNS=25` (finishes in <= 25 s per file).
 * - Gate run count: `NEN_FC_RUNS=1000` via `npm run test:faults`.
 * - Replay any failure with `NEN_FC_SEED=<seed> NEN_FC_PATH="<path>" npx vitest run <file>`.
 */

export const DEFAULT_FC_RUNS = 25;

function getEnv(name: string): string | undefined {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.[name];
}

export function getFcRuns(override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return Math.floor(override);
  }
  const raw = getEnv('NEN_FC_RUNS');
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return DEFAULT_FC_RUNS;
}

export function getFcSeed(): number | undefined {
  const raw = getEnv('NEN_FC_SEED');
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

export function getFcPath(): string | undefined {
  const raw = getEnv('NEN_FC_PATH');
  return raw !== undefined && raw.length > 0 ? raw : undefined;
}

export interface FaultPropertyOptions {
  readonly file: string;
  readonly runs?: number;
  readonly regressionSeeds?: readonly number[];
  readonly endOnFailure?: boolean;
}

/**
 * Runs an async `fast-check` property with `NEN_FC_RUNS` (or `runs`), plus every seed in
 * `regressionSeeds`, and formats failures with a copy-pasteable `NEN_FC_SEED` / `NEN_FC_PATH`
 * reproduction command.
 */
export async function assertFaultProperty<Ts extends [unknown, ...unknown[]]>(
  property: fc.IAsyncProperty<Ts>,
  options: FaultPropertyOptions,
): Promise<number> {
  const numRuns = getFcRuns(options.runs);
  const explicitSeed = getFcSeed();
  const explicitPath = getFcPath();

  const runOnce = async (params: fc.Parameters<Ts>): Promise<void> => {
    try {
      await fc.assert(property, {
        ...params,
        endOnFailure: options.endOnFailure ?? false,
      });
    } catch (err: unknown) {
      const details = fc.defaultReportMessage(err as fc.RunDetails<Ts>) ?? '';
      const seedMatch = /seed:\s*(-?\d+)/.exec(details);
      const pathMatch = /path:\s*"([^"]+)"/.exec(details);
      const seedHint = seedMatch?.[1] !== undefined ? `NEN_FC_SEED=${seedMatch[1]} ` : '';
      const pathHint = pathMatch?.[1] !== undefined ? `NEN_FC_PATH="${pathMatch[1]}" ` : '';
      const repro = `Reproduce with: ${seedHint}${pathHint}npx vitest run ${options.file} --maxWorkers=1`;
      const baseMsg = err instanceof Error ? err.message : String(err);
      throw new Error(`${baseMsg}\n${repro}`, { cause: err });
    }
  };

  if (explicitSeed !== undefined) {
    await runOnce({
      numRuns: explicitPath !== undefined ? 1 : numRuns,
      seed: explicitSeed,
      ...(explicitPath !== undefined ? { path: explicitPath } : {}),
    });
    return 1;
  }

  await runOnce({ numRuns });
  let total = numRuns;

  for (const regSeed of options.regressionSeeds ?? []) {
    await runOnce({ numRuns: 1, seed: regSeed });
    total += 1;
  }
  return total;
}
