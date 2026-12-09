/// <reference lib="webworker" />
import {
  createRecognitionHandler,
  type RecognitionRequestType,
} from '@/features/recognition/worker';
import { isWorkerRequestEnvelope, type WorkerResponseEnvelope } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

// B10 items 9 and 10: model download and verification, line segmentation and TrOCR run here, off the main thread.
const handler = createRecognitionHandler({
  caches: self.caches,
  fetch: (url, init) => self.fetch(url, init),
  online: () => self.navigator.onLine,
  emit: (event) => {
    self.postMessage(event);
  },
  createContext: (width, height) => {
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (ctx === null) throw new Error('recognition: no 2D canvas in this worker');
    return ctx;
  },
});

self.onmessage = (event: MessageEvent<unknown>): void => {
  const data = event.data;
  if (!isWorkerRequestEnvelope(data)) return;
  void handler.handle(data.type as RecognitionRequestType, data.payload as never).then(
    (result: unknown) => {
      const response: WorkerResponseEnvelope = { id: data.id, ok: true, result };
      self.postMessage(response);
    },
    (error: unknown) => {
      const response: WorkerResponseEnvelope = {
        id: data.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
      self.postMessage(response);
    },
  );
};
