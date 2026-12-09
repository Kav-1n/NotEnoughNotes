/// <reference lib="webworker" />
/**
 * The `export` worker entry (B7 item 9, ARCH §7.8): one `export.build` request per worker (or C2's `export.buildSvg`
 * for a selection); the main thread creates a worker per export and terminates it when done, cancelled or failed.
 */
import {
  EXPORT_BUILD_REQUEST,
  EXPORT_BUILD_SVG_REQUEST,
  handleExportRequest,
  type ExportWorkerResult,
} from '@/features/export/worker';
import { isWorkerRequestEnvelope, type WorkerResponseEnvelope } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<unknown>): void => {
  const data = event.data;
  if (!isWorkerRequestEnvelope(data)) return;
  const id = data.id;

  if (data.type !== EXPORT_BUILD_REQUEST && data.type !== EXPORT_BUILD_SVG_REQUEST) {
    const errRes: WorkerResponseEnvelope<never> = {
      id,
      ok: false,
      error: `Unknown message type: ${data.type}`,
    };
    self.postMessage(errRes);
    return;
  }

  handleExportRequest(
    data.payload,
    (result, transfer) => {
      const okRes: WorkerResponseEnvelope<ExportWorkerResult> = { id, ok: true, result };
      self.postMessage(okRes, transfer);
    },
    data.type,
  ).catch((error: unknown) => {
    const errRes: WorkerResponseEnvelope<never> = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(errRes);
  });
};
