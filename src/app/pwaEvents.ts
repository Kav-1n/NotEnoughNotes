/**
 * Typed event source for PWA service-worker lifecycle states (`needRefresh` & `offlineReady`).
 * Populated by `src/main.tsx` via `registerSW` (`virtual:pwa-register`); UI prompt added in B14.
 */

export interface PwaStatusSnapshot {
  readonly needRefresh: boolean;
  readonly offlineReady: boolean;
}

type PwaStatusListener = (snapshot: PwaStatusSnapshot) => void;

class PwaStatusStore {
  private snapshot: PwaStatusSnapshot = {
    needRefresh: false,
    offlineReady: false,
  };
  private updateCallback: ((reloadPage?: boolean) => Promise<void>) | null = null;
  private readonly listeners = new Set<PwaStatusListener>();

  public getSnapshot(): PwaStatusSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: PwaStatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setUpdateHandler(fn: (reloadPage?: boolean) => Promise<void>): void {
    this.updateCallback = fn;
  }

  public notifyNeedRefresh(): void {
    if (this.snapshot.needRefresh) return;
    this.snapshot = { ...this.snapshot, needRefresh: true };
    this.emit();
  }

  public notifyOfflineReady(): void {
    if (this.snapshot.offlineReady) return;
    this.snapshot = { ...this.snapshot, offlineReady: true };
    this.emit();
  }

  public async applyUpdate(): Promise<void> {
    if (this.updateCallback) {
      await this.updateCallback(true);
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}

export const pwaStatus = new PwaStatusStore();
