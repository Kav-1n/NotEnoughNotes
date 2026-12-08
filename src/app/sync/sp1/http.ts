/**
 * One HTTP probe for the SP1a checks: never throws, and reports only what a report may hold (status, readable
 * header names, the final host, timing). The `Response` stays in memory for the caller to read a body from.
 */

export const PROBE_TIMEOUT_MS = 15_000;

export interface ProbeEnv {
  readonly fetch: (request: Request) => Promise<Response>;
  /** Monotonic milliseconds (timing only). */
  readonly monotonic: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
}

export interface ProbeResult {
  /** HTTP status, or `null` when no response was readable (network, CORS or timeout). */
  readonly status: number | null;
  readonly error: 'timeout' | 'network' | null;
  /** `TypeError` for a CORS or network failure, `AbortError` for a timeout. */
  readonly errorName: string | null;
  /** Response header names JavaScript can read (CORS-exposed ones only), lowercase and sorted. */
  readonly headerNames: readonly string[];
  readonly redirected: boolean;
  readonly type: string | null;
  readonly finalHost: string | null;
  readonly ms: number;
  readonly response: Response | null;
}

export function hostOf(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || url.length === 0) {
    return null;
  }
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

export async function probe(
  env: ProbeEnv,
  request: Request,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<ProbeResult> {
  const controller = new AbortController();
  const handle = env.setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  const started = env.monotonic();
  try {
    const response = await env.fetch(new Request(request, { signal: controller.signal }));
    const headerNames = [...response.headers.keys()].map((name) => name.toLowerCase()).sort();
    return {
      status: response.status,
      error: null,
      errorName: null,
      headerNames: [...new Set(headerNames)],
      redirected: response.redirected,
      type: response.type,
      finalHost: hostOf(response.url),
      ms: Math.round(env.monotonic() - started),
      response,
    };
  } catch (error: unknown) {
    return {
      status: null,
      error: controller.signal.aborted ? 'timeout' : 'network',
      errorName: errorName(error),
      headerNames: [],
      redirected: false,
      type: null,
      finalHost: null,
      ms: Math.round(env.monotonic() - started),
      response: null,
    };
  } finally {
    env.clearTimeout(handle);
  }
}

/** The JSON body, or `null` (no response, not JSON, unreadable). Never throws. */
export async function readJson(result: ProbeResult): Promise<unknown> {
  if (result.response === null) {
    return null;
  }
  try {
    return (await result.response.clone().json()) as unknown;
  } catch {
    return null;
  }
}

/** The body bytes, or `null`. Never throws. */
export async function readBytes(result: ProbeResult): Promise<Uint8Array | null> {
  if (result.response === null) {
    return null;
  }
  try {
    return new Uint8Array(await result.response.clone().arrayBuffer());
  } catch {
    return null;
  }
}

/** A readable response header, or `null` (absent or not exposed by CORS). */
export function header(result: ProbeResult, name: string): string | null {
  return result.response?.headers.get(name) ?? null;
}

export interface GoogleError {
  /** Google `reason`s and status codes (`duplicate`, `ALREADY_EXISTS`, `invalid_grant`, …). */
  readonly reasons: readonly string[];
  readonly message: string | null;
}

/** Error codes from a Google API or OAuth error body (the shapes B11's `errors.ts` reads). */
export function googleError(body: unknown): GoogleError {
  const reasons: string[] = [];
  let message: string | null = null;
  if (typeof body !== 'object' || body === null) {
    return { reasons, message };
  }
  const error = (body as { error?: unknown }).error;
  if (typeof error === 'string') {
    reasons.push(error);
    const description = (body as { error_description?: unknown }).error_description;
    return { reasons, message: typeof description === 'string' ? description : null };
  }
  if (typeof error !== 'object' || error === null) {
    return { reasons, message };
  }
  const e = error as { errors?: unknown; status?: unknown; message?: unknown; details?: unknown };
  if (typeof e.status === 'string') {
    reasons.push(e.status);
  }
  if (typeof e.message === 'string') {
    message = e.message;
  }
  for (const list of [e.errors, e.details]) {
    if (Array.isArray(list)) {
      for (const item of list as { reason?: unknown }[]) {
        if (typeof item.reason === 'string') {
          reasons.push(item.reason);
        }
      }
    }
  }
  return { reasons, message };
}
