/**
 * Syncs `--vv-height` and `--vv-offset-top` on `document.documentElement` from
 * `window.visualViewport` (`resize` and `scroll`), throttled to at most once per animation frame.
 * Falls back to `window.innerHeight` and `0` when `visualViewport` is unavailable (D2 §9C item 5).
 */

export interface VisualViewportLike {
  readonly height: number;
  readonly offsetTop: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface ViewportWindowLike {
  readonly innerHeight: number;
  readonly visualViewport?: VisualViewportLike | null;
  readonly document: {
    readonly documentElement: {
      readonly style: {
        setProperty(name: string, value: string): void;
        removeProperty(name: string): void;
      };
    };
  };
  addEventListener(type: string, listener: () => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: () => void): void;
  requestAnimationFrame(cb: () => void): number;
  cancelAnimationFrame(id: number): void;
}

export function startVisualViewportSync(win: ViewportWindowLike = window): () => void {
  let rafId: number | null = null;

  const writeVars = (): void => {
    rafId = null;
    const vv = win.visualViewport;
    const height = vv ? Math.round(vv.height) : Math.round(win.innerHeight);
    const offsetTop = vv ? Math.round(vv.offsetTop) : 0;
    win.document.documentElement.style.setProperty('--vv-height', `${String(height)}px`);
    win.document.documentElement.style.setProperty('--vv-offset-top', `${String(offsetTop)}px`);
  };

  const schedule = (): void => {
    if (rafId !== null) return;
    rafId = win.requestAnimationFrame(writeVars);
  };

  // Apply synchronously on startup so initial sheets have exact metrics immediately
  writeVars();

  const vv = win.visualViewport;
  if (vv) {
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
  }
  win.addEventListener('resize', schedule, { passive: true });

  return () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (vv) {
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
    }
    win.removeEventListener('resize', schedule);
  };
}
