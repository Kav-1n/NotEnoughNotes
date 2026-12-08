import {
  isSp1CheckId,
  SP1_OUTCOMES,
  type Sp1CheckId,
  type Sp1CheckResult,
  type Sp1Evidence,
  type Sp1Results,
} from './report';

/**
 * The SP1a run state, kept in `sessionStorage` (same tab, survives the Google round trips, gone when the tab
 * closes). It holds results and Drive file ids, plus the pending PKCE `state` and verifier during pass 2; never a
 * token. Results are redacted before they are stored.
 */

/** Set while the check page owns this tab: Google's redirect drops the `?sp1=1` query. */
export const SP1_ACTIVE_KEY = 'nen.sp1.active';
export const SP1_RUN_KEY = 'nen.sp1.run.v1';

export const SP1_STEPS = [
  'ready',
  'pass1',
  'segA',
  'promptNone',
  'waitPass2',
  'pass2',
  'segC',
  'revokedPromptNone',
  'waitPass3',
  'pass3',
  'segE',
  'done',
] as const;
export type Sp1Step = (typeof SP1_STEPS)[number];

/** Steps that end with a top-level navigation to Google; the next page load carries its answer. */
export const SP1_NAVIGATION_STEPS: readonly Sp1Step[] = [
  'pass1',
  'promptNone',
  'pass2',
  'revokedPromptNone',
  'pass3',
];

export interface Sp1PkceState {
  readonly state: string;
  readonly verifier: string;
  readonly createdAt: number;
}

export interface Sp1RunState {
  readonly v: 1;
  readonly startedAt: number;
  readonly step: Sp1Step;
  /** When the last navigation to Google started (wall clock). */
  readonly navStartedAt: number | null;
  /** The token expiry before the silent renewal, to see that it moved. */
  readonly oldExpiresAt: number | null;
  readonly results: Sp1Results;
  readonly folderId: string | null;
  readonly probeFileId: string | null;
  /** Test files to delete (the probe excluded). */
  readonly fileIds: readonly string[];
  readonly pkce: Sp1PkceState | null;
  readonly diagnostics: readonly string[];
  readonly cspViolations: readonly Sp1Evidence[];
  readonly notice: string | null;
  readonly finishing: boolean;
}

export type Sp1StateStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function newRunState(now: number): Sp1RunState {
  return {
    v: 1,
    startedAt: now,
    step: 'ready',
    navStartedAt: null,
    oldExpiresAt: null,
    results: {},
    folderId: null,
    probeFileId: null,
    fileIds: [],
    pkce: null,
    diagnostics: [],
    cspViolations: [],
    notice: null,
    finishing: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readResult(raw: unknown): Sp1CheckResult | null {
  if (!isRecord(raw)) {
    return null;
  }
  const { outcome, evidence, note, durationMs, at } = raw;
  if (
    typeof outcome !== 'string' ||
    !(SP1_OUTCOMES as readonly string[]).includes(outcome) ||
    !isRecord(evidence) ||
    typeof at !== 'number' ||
    !Number.isFinite(at)
  ) {
    return null;
  }
  return {
    outcome: outcome as Sp1CheckResult['outcome'],
    evidence: evidence as Sp1Evidence,
    note: typeof note === 'string' ? note : null,
    durationMs: finiteOrNull(durationMs),
    at,
  };
}

function readResults(raw: unknown): Sp1Results {
  const out: Partial<Record<Sp1CheckId, Sp1CheckResult>> = {};
  if (!isRecord(raw)) {
    return out;
  }
  for (const [id, value] of Object.entries(raw)) {
    const result = readResult(value);
    if (isSp1CheckId(id) && result !== null) {
      out[id] = result;
    }
  }
  return out;
}

function readPkce(raw: unknown): Sp1PkceState | null {
  if (!isRecord(raw)) {
    return null;
  }
  const state = textOrNull(raw.state);
  const verifier = textOrNull(raw.verifier);
  const createdAt = finiteOrNull(raw.createdAt);
  return state === null || verifier === null || createdAt === null
    ? null
    : { state, verifier, createdAt };
}

function readStrings(raw: unknown, max: number): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(-max)
    : [];
}

/** Lenient: keeps every valid part, `null` when the record is not an SP1a run at all. */
export function parseRunState(raw: string | null): Sp1RunState | null {
  if (raw === null) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.v !== 1) {
    return null;
  }
  const startedAt = finiteOrNull(value.startedAt);
  const step = value.step;
  if (
    startedAt === null ||
    typeof step !== 'string' ||
    !(SP1_STEPS as readonly string[]).includes(step)
  ) {
    return null;
  }
  return {
    v: 1,
    startedAt,
    step: step as Sp1Step,
    navStartedAt: finiteOrNull(value.navStartedAt),
    oldExpiresAt: finiteOrNull(value.oldExpiresAt),
    results: readResults(value.results),
    folderId: textOrNull(value.folderId),
    probeFileId: textOrNull(value.probeFileId),
    fileIds: readStrings(value.fileIds, 50),
    pkce: readPkce(value.pkce),
    diagnostics: readStrings(value.diagnostics, 100),
    cspViolations: Array.isArray(value.cspViolations)
      ? value.cspViolations
          .filter(isRecord)
          .slice(-50)
          .map((item) => item as Sp1Evidence)
      : [],
    notice: textOrNull(value.notice),
    finishing: value.finishing === true,
  };
}

export function loadRunState(storage: Sp1StateStorage): Sp1RunState | null {
  try {
    return parseRunState(storage.getItem(SP1_RUN_KEY));
  } catch {
    return null;
  }
}

export function saveRunState(storage: Sp1StateStorage, run: Sp1RunState): void {
  try {
    storage.setItem(SP1_RUN_KEY, JSON.stringify(run));
  } catch {
    // A full or blocked sessionStorage loses resumability only; the page keeps running.
  }
}

export function clearRunState(storage: Sp1StateStorage): void {
  try {
    storage.removeItem(SP1_RUN_KEY);
    storage.removeItem(SP1_ACTIVE_KEY);
  } catch {
    // Nothing to clear.
  }
}
