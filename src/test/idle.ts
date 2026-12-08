import type { Unsubscribe } from '@/lib/emitter';

/**
 * Structural fake of the app's `IdleGate` (`src/app/pwa/idleGate.ts`, B14). `src/test` never imports `src/app`;
 * an app-side test asserts mutual assignability through `TestServices`/`AppServices`.
 */
export interface TestIdleBlocker {
  readonly id: string;
  isBusy(): boolean;
  subscribe(listener: () => void): Unsubscribe;
}

export interface TestIdleGate {
  isIdle(): boolean;
  whenIdle(signal?: AbortSignal): Promise<void>;
  subscribe(cb: () => void): Unsubscribe;
  registerBlocker(blocker: TestIdleBlocker): Unsubscribe;
  dispose(): void;
}

/** The fake plus its test controls; `TestServices.idle` is typed as the plain structural `TestIdleGate`. */
export interface TestIdleGateHandle extends TestIdleGate {
  /** Test control: force the idle state (blockers are tracked but do not change it). */
  setIdle(idle: boolean): void;
  readonly blockers: readonly TestIdleBlocker[];
}

export function createTestIdleGate(initiallyIdle = true): TestIdleGateHandle {
  let idle = initiallyIdle;
  const listeners = new Set<() => void>();
  const blockers = new Set<TestIdleBlocker>();
  const gate: TestIdleGateHandle = {
    isIdle: () => idle,
    whenIdle(signal) {
      if (signal?.aborted === true) {
        return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
      }
      if (idle) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const off = gate.subscribe(() => {
          if (!idle) return;
          off();
          resolve();
        });
        signal?.addEventListener(
          'abort',
          () => {
            off();
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          },
          { once: true },
        );
      });
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    registerBlocker(blocker) {
      blockers.add(blocker);
      return () => {
        blockers.delete(blocker);
      };
    },
    dispose() {
      listeners.clear();
      blockers.clear();
    },
    setIdle(next) {
      if (idle === next) return;
      idle = next;
      for (const cb of [...listeners]) cb();
    },
    get blockers() {
      return [...blockers];
    },
  };
  return gate;
}
