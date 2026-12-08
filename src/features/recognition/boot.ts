/**
 * Library-side recognition entry (B10 items 9 and 11, B4-fix ruling 7): only `src/app/**` imports it. Its static
 * imports stay tiny (the client facade and the Settings card binding); the runtime, the worker connection,
 * `onnxruntime-web` and every UI module load with literal `import()` (source scan in `boot.test.ts`).
 */
export {
  createRecognitionClient,
  MODEL_DOWNLOAD_BYTES,
  type RecognitionClientDeps,
} from './client';
export type {
  IdleBlockerHost,
  ModelKeyStore,
  RecognitionClient,
  RecognitionProgress,
  RecognitionState,
} from './types';
export { bindRecognitionCard } from './ui/bindCard';
