/**
 * State of the PDF host (`b7.pdfHost`, an `'app.overlay'` fill): the password dialog, the import progress pill and the
 * import error pill. Lives in the lazy PDF chunks: the app's store loads the host UI and registers it through the
 * boot's `registerHost` the first time it has something to show, so the library entry carries no host UI.
 */
import type { PasswordRequest } from './passwords';
import { pdfBindings, type PdfBindings } from './runtime';
import type { PdfHostUi } from './ui/PdfHostUi';

export interface PdfPasswordAsk {
  readonly id: number;
  readonly filename: string | null;
  readonly wrong: boolean;
  answer(password: string | null): void;
}

export interface PdfProgressState {
  readonly id: number;
  readonly done: number;
  readonly total: number;
  /** Present while the operation can still be cancelled. */
  readonly cancel: (() => void) | null;
}

export interface PdfErrorNotice {
  readonly id: number;
  readonly filename: string;
  /** "Choose another file": runs the picker again. */
  readonly retry: (() => void) | null;
}

export interface PdfHostState {
  readonly password: PdfPasswordAsk | null;
  readonly progress: PdfProgressState | null;
  readonly error: PdfErrorNotice | null;
}

export interface ProgressHandle {
  update(done: number): void;
  end(): void;
}

/** Progress updates closer together than this are coalesced (the pill announces each new text to screen readers). */
export const PROGRESS_THROTTLE_MS = 1000;

export interface PdfHostStore {
  get(): PdfHostState;
  subscribe(listener: () => void): () => void;
  askPassword(request: PasswordRequest): Promise<string | null>;
  startProgress(total: number, cancel?: () => void): ProgressHandle;
  showError(filename: string, retry?: () => void): void;
  dismissError(): void;
}

const EMPTY: PdfHostState = Object.freeze({ password: null, progress: null, error: null });

export function createPdfHostStore(
  now: () => number = () => Date.now(),
  onShow: () => void = () => undefined,
): PdfHostStore {
  let state: PdfHostState = EMPTY;
  let nextId = 1;
  const listeners = new Set<() => void>();
  const queue: {
    readonly request: PasswordRequest;
    readonly resolve: (value: string | null) => void;
  }[] = [];

  const set = (patch: Partial<PdfHostState>): void => {
    state = { ...state, ...patch };
    if (state.password === null && state.progress === null && state.error === null) state = EMPTY;
    else onShow();
    for (const listener of [...listeners]) listener();
  };

  const showNextPassword = (): void => {
    if (state.password !== null) return;
    const next = queue.shift();
    if (next === undefined) return;
    const id = nextId++;
    let settled = false;
    const onAbort = (): void => {
      finish(null);
    };
    const finish = (password: string | null): void => {
      if (settled) return;
      settled = true;
      next.request.signal?.removeEventListener('abort', onAbort);
      if (state.password?.id === id) set({ password: null });
      next.resolve(password);
      showNextPassword();
    };
    if (next.request.signal?.aborted === true) {
      settled = true;
      next.resolve(null);
      showNextPassword();
      return;
    }
    next.request.signal?.addEventListener('abort', onAbort, { once: true });
    set({
      password: { id, filename: next.request.filename, wrong: next.request.wrong, answer: finish },
    });
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    askPassword(request) {
      return new Promise<string | null>((resolve) => {
        queue.push({ request, resolve });
        showNextPassword();
      });
    },
    startProgress(total, cancel) {
      const id = nextId++;
      let ended = false;
      let lastAt = Number.NEGATIVE_INFINITY;
      const cancelFn =
        cancel === undefined
          ? null
          : (): void => {
              if (ended) return;
              cancel();
            };
      set({ progress: { id, done: 0, total, cancel: cancelFn } });
      return {
        update(done) {
          if (ended || state.progress?.id !== id) return;
          const at = now();
          if (done < total && at - lastAt < PROGRESS_THROTTLE_MS) return;
          lastAt = at;
          set({ progress: { id, done: Math.min(done, total), total, cancel: cancelFn } });
        },
        end() {
          if (ended) return;
          ended = true;
          if (state.progress?.id === id) set({ progress: null });
        },
      };
    },
    showError(filename, retry) {
      set({ error: { id: nextId++, filename, retry: retry ?? null } });
    },
    dismissError() {
      if (state.error !== null) set({ error: null });
    },
  };
}

let hostUi: Promise<typeof PdfHostUi> | null = null;
let registeredWith: PdfBindings | null = null;

/**
 * Mounts the host UI: loads `ui/PdfHostUi` and registers it through the bound `registerHost` (compose's `b7.pdfHost`
 * fill), once per binding. Without a registrar (unit tests, or after the boot's uninstall) nothing loads.
 */
function showPdfHost(): void {
  const bindings = pdfBindings();
  if (bindings.registerHost === undefined || registeredWith === bindings) return;
  const loading = (hostUi ??= import('./ui/PdfHostUi').then((module) => module.PdfHostUi));
  void loading.then(
    (Host) => {
      const current = pdfBindings();
      if (current.registerHost === undefined || registeredWith === current) return;
      registeredWith = current;
      current.registerHost(Host);
    },
    (error: unknown) => {
      if (hostUi === loading) hostUi = null;
      console.warn('[b7.pdf] the PDF host UI did not load', error);
    },
  );
}

/** The app's single PDF host store (one host per app); its first notice mounts the host UI. */
export const pdfHostStore: PdfHostStore = createPdfHostStore(undefined, showPdfHost);

/** Test helper: forgets the loaded host UI and its registration. */
export function resetPdfHostForTests(): void {
  hostUi = null;
  registeredWith = null;
}
