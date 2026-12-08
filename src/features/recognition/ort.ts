/**
 * ORT sessions for the recognition worker (B10 item 9; ADR-0005 §6 as amended by R5). Loaded on demand by
 * `worker.ts`. `onnxruntime-web/wasm` resolves to ORT's extern-wasm build through the `onnxruntime-web-use-extern-wasm`
 * condition in `vite.config.ts` (R15), so no wasm is bundled: the verified bytes from `nen-models` arrive as
 * `wasmBinary`, and ORT imports its glue from the versioned `wasmPaths` (`<BASE_URL>ort/1.31.1/`, served by the
 * service worker's CacheFirst route). One thread, no proxy worker: this worker is already off the main thread.
 */
import type { ModelSessions, SessionInput } from './worker';

export async function createOrtSessions(input: SessionInput): Promise<ModelSessions> {
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = input.wasmPaths;
  ort.env.wasm.wasmBinary = input.wasm;
  const options = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' } as const;
  const encoder = await ort.InferenceSession.create(input.encoder, options);
  const decoder = await ort.InferenceSession.create(input.decoder, options);
  return {
    encoder,
    decoder,
    tensors: {
      float32: (data, dims) => new ort.Tensor('float32', data, dims),
      int64: (data, dims) => new ort.Tensor('int64', data, dims),
      bool: (data, dims) => new ort.Tensor('bool', data, dims),
    },
  };
}
