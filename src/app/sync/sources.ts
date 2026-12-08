import type { PlatformBridge } from '@/platform';
import type { OnlineSource, VisibilitySource } from '@/sync';

/**
 * The engine's and the sign-in provider's `visibility` and `online` sources (B11w Deliverable 4), fed by the
 * platform bridge (ADR-0006 §8). The bridge has no current-value getter, so each source starts from the browser's
 * value and follows the bridge's callbacks; repeated events (the web bridge reports `pagehide` as a second
 * `hidden`) notify nobody.
 */

export interface OwnedVisibilitySource extends VisibilitySource {
  dispose(): void;
}

export interface OwnedOnlineSource extends OnlineSource {
  dispose(): void;
}

interface ValueSource {
  readonly read: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly dispose: () => void;
}

function createValueSource(
  initial: boolean,
  listen: (set: (value: boolean) => void) => () => void,
): ValueSource {
  let value = initial;
  const listeners = new Set<() => void>();
  const unlisten = listen((next) => {
    if (next === value) {
      return;
    }
    value = next;
    for (const listener of [...listeners]) {
      listener();
    }
  });
  return {
    read: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => {
      unlisten();
      listeners.clear();
    },
  };
}

export function createVisibilitySource(
  bridge: Pick<PlatformBridge, 'onVisibility'>,
  initiallyVisible: boolean,
): OwnedVisibilitySource {
  const source = createValueSource(initiallyVisible, (set) =>
    bridge.onVisibility((state) => {
      set(state === 'visible');
    }),
  );
  return { visible: source.read, subscribe: source.subscribe, dispose: source.dispose };
}

export function createOnlineSource(
  bridge: Pick<PlatformBridge, 'onOnline'>,
  initiallyOnline: boolean,
): OwnedOnlineSource {
  const source = createValueSource(initiallyOnline, (set) =>
    bridge.onOnline((online) => {
      set(online);
    }),
  );
  return { online: source.read, subscribe: source.subscribe, dispose: source.dispose };
}
