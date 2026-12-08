/// <reference lib="webworker" />
import {
  handleThumbWorkerRequest,
  type ThumbWorkerRequest,
  type ThumbWorkerResult,
} from '@/features/templates/worker';
import { isWorkerRequestEnvelope, type WorkerResponseEnvelope } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<unknown>): void => {
  const data = event.data;
  if (!isWorkerRequestEnvelope(data)) return;

  if (data.type !== 'thumb.render') {
    const errRes: WorkerResponseEnvelope<never> = {
      id: data.id,
      ok: false,
      error: `Unknown message type: ${data.type}`,
    };
    self.postMessage(errRes);
    return;
  }

  void handleThumbWorkerRequest(data.payload as ThumbWorkerRequest).then(
    (result: ThumbWorkerResult) => {
      const okRes: WorkerResponseEnvelope<ThumbWorkerResult> = {
        id: data.id,
        ok: true,
        result,
      };
      self.postMessage(okRes);
    },
    (error: unknown) => {
      const errRes: WorkerResponseEnvelope<never> = {
        id: data.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
      self.postMessage(errRes);
    },
  );
};
