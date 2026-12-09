/**
 * One hold of the editor installs for an export (B7 item 1, R4): item kinds' `exportPart` and the `'pdf'` background
 * register from `installEditor`, which counts holds per `services`, so a hold overlapping an editor mount installs
 * nothing twice. Pure: the host and the backups runner use it.
 */

export interface InstallsHold {
  /** Resolves once the installs are held; rejects when loading them failed. */
  readonly ready: Promise<void>;
  /** Releases the hold (at once, or as soon as the load settles); idempotent. */
  release(): void;
}

export function holdEditorInstalls(load: () => Promise<() => void>): InstallsHold {
  let released = false;
  let releaseInstalls: (() => void) | null = null;
  const ready = load().then((release) => {
    if (released) {
      release();
      return;
    }
    releaseInstalls = release;
  });
  // The host may close before anyone awaits `ready`; a failed load is reported where it is awaited.
  ready.catch(() => undefined);
  return {
    ready,
    release() {
      if (released) return;
      released = true;
      const release = releaseInstalls;
      releaseInstalls = null;
      release?.();
    },
  };
}
