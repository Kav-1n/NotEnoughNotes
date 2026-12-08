/**
 * Library-side recognition entry (B10 items 9 and 11, B4-fix ruling 7): only `src/app/**` imports it, and it imports
 * nothing at runtime. `bootRecognition` loads `./wire` (the client facade and the Settings card binding) with a
 * literal `import()` right after step 7, so the Library entry carries only this file; the runtime, the worker
 * connection, `onnxruntime-web` and every UI module load later still (source scan in `boot.test.ts`). The editor
 * installer wires recognition synchronously when it mounts first (`ensureRecognition`).
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { RecognitionClientDeps } from './client';
import type { RecognitionClient } from './types';
import type { bindRecognitionCard } from './ui/bindCard';

export type {
  IdleBlockerHost,
  ModelKeyStore,
  RecognitionClient,
  RecognitionProgress,
  RecognitionState,
} from './types';

/** The app services the recognition wire reads, and `recognition`, which it sets (structural). */
export interface RecognitionBootServices {
  recognition?: RecognitionClient | undefined;
  /** Read live by the client (the search wire may land after the recognition wire). */
  readonly search?: RecognitionClientDeps['search'];
  readonly device: RecognitionClientDeps['device'];
  readonly scheduler: RecognitionClientDeps['scheduler'];
  readonly clock: RecognitionClientDeps['clock'];
  readonly store: RecognitionClientDeps['store'];
  readonly docStore: RecognitionClientDeps['docStore'];
  readonly model: RecognitionClientDeps['model'];
  readonly library: RecognitionClientDeps['library'];
  readonly session: RecognitionClientDeps['session'];
  readonly idle?: RecognitionClientDeps['idle'];
}

/** The window the client reads: our origin for `BASE_URL` (R5), the connection state and `caches`. */
export interface RecognitionWindowLike {
  readonly location: { readonly href: string };
  readonly navigator: { readonly onLine: boolean };
  /** Absent outside a secure context. */
  readonly caches?: RecognitionClientDeps['caches'] | undefined;
}

/** The Settings card component the wire registers (`ComponentType`, no props). */
export type RecognitionCardComponent = ReturnType<typeof bindRecognitionCard>;

export interface RecognitionBootOptions {
  /** Starts the `recognition` worker (compose keeps the `new URL(…, import.meta.url)` that makes Vite emit it). */
  readonly createWorker: RecognitionClientDeps['createWorker'];
  readonly win: RecognitionWindowLike;
  /** B13's `'settings.recognition'` slot (R9). */
  readonly registerCard: (component: RecognitionCardComponent) => Unsubscribe;
}

/** One boot: what `./wire` needs, and its undo once wired. */
export interface RecognitionBoot {
  readonly services: RecognitionBootServices;
  readonly options: RecognitionBootOptions;
  off: (() => void) | null;
  disposed: boolean;
}

let current: RecognitionBoot | null = null;

/** The live boot (`null` before compose booted recognition or after its cleanup); read by `./wire`. */
export function recognitionBoot(): RecognitionBoot | null {
  return current;
}

/**
 * Compose region B10: wires recognition when the `./wire` chunk arrives (without an installed model nothing more
 * loads; with one, the runtime loads at the first `scheduler.quiet()`). Returns the cleanup, which undoes the wiring.
 */
export function bootRecognition(
  services: RecognitionBootServices,
  options: RecognitionBootOptions,
): () => void {
  const boot: RecognitionBoot = { services, options, off: null, disposed: false };
  current = boot;
  void import('./wire').then(
    ({ wireRecognition }) => wireRecognition(boot),
    () => undefined,
  );
  return () => {
    boot.disposed = true;
    if (current === boot) current = null;
    boot.off?.();
    boot.off = null;
  };
}
