/// <reference lib="webworker" />
import { createSearchRequestHandler } from '@/features/search/worker';
import { isWorkerRequestEnvelope, type WorkerResponseEnvelope } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

// B10 item 2: the MiniSearch index lives here; the main thread extracts text and persists records.
const handler = createSearchRequestHandler();

self.onmessage = (event: MessageEvent<unknown>): void => {
  const data = event.data;
  if (!isWorkerRequestEnvelope(data)) return;
  let response: WorkerResponseEnvelope;
  try {
    response = { id: data.id, ok: true, result: handler.handle(data.type, data.payload) };
  } catch (error: unknown) {
    response = {
      id: data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  self.postMessage(response);
};
