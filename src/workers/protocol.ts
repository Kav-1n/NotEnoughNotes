/**
 * Shared request/response message envelopes for NotEnoughNotes Web Workers (`search`, `recognition`, `export`, `thumbs`).
 * Compiled under `tsconfig.worker.json` (`WebWorker` lib, no DOM).
 */
export interface WorkerRequestEnvelope<TPayload = unknown> {
  readonly id: string;
  readonly type: string;
  readonly payload: TPayload;
}

export type WorkerResponseEnvelope<TResult = unknown> =
  | {
      readonly id: string;
      readonly ok: true;
      readonly result: TResult;
    }
  | {
      readonly id: string;
      readonly ok: false;
      readonly error: string;
    };

/**
 * Type guard verifying a worker incoming message has an envelope shape.
 */
export function isWorkerRequestEnvelope(data: unknown): data is WorkerRequestEnvelope {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  const record = data as Record<string, unknown>;
  return typeof record.id === 'string' && typeof record.type === 'string' && 'payload' in record;
}
