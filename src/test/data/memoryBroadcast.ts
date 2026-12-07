import type { Unsubscribe } from '@/lib/emitter';

export interface BroadcastPeer<M> {
  post(message: M): void;
  subscribe(cb: (message: M) => void): Unsubscribe;
  close(): void;
}

export interface MemoryBroadcastHub<M = unknown> {
  connect(): BroadcastPeer<M>;
  closeAll(): void;
  peerCount(): number;
  readonly BroadcastChannel: typeof BroadcastChannel;
}

function clonePayload<M>(message: M): M {
  return structuredClone(message);
}

/**
 * In-memory multi-tab broadcast hub for unit tests (`src/test/data/memoryBroadcast.ts`).
 * Never touches Node's global `BroadcastChannel`, so tests stay isolated under `isolate: false`.
 */
export function createMemoryBroadcastHub<M = unknown>(): MemoryBroadcastHub<M> {
  interface PeerEntry {
    closed: boolean;
    readonly listeners: Set<(message: M) => void>;
  }

  const peers = new Set<PeerEntry>();
  const channelsByName = new Map<string, Set<MockChannel>>();

  class MockChannel extends EventTarget {
    readonly name: string;
    private isClosed = false;

    constructor(name: string) {
      super();
      this.name = name;
      let set = channelsByName.get(name);
      if (set === undefined) {
        set = new Set();
        channelsByName.set(name, set);
      }
      set.add(this);
    }

    postMessage(message: unknown): void {
      if (this.isClosed) {
        throw new DOMException('BroadcastChannel is closed.', 'InvalidStateError');
      }
      const group = channelsByName.get(this.name);
      if (group === undefined) return;
      for (const target of [...group]) {
        if (target === this || target.isClosed) continue;
        const cloned = clonePayload(message);
        const ev = new MessageEvent('message', { data: cloned });
        target.dispatchEvent(ev);
        if (typeof target.onmessage === 'function') {
          target.onmessage(ev);
        }
      }
    }

    close(): void {
      if (this.isClosed) return;
      this.isClosed = true;
      channelsByName.get(this.name)?.delete(this);
    }

    onmessage: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null = null;
    onmessageerror: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null = null;
  }

  return {
    BroadcastChannel: MockChannel,
    connect(): BroadcastPeer<M> {
      const self: PeerEntry = {
        closed: false,
        listeners: new Set(),
      };
      peers.add(self);

      return {
        post(message: M): void {
          if (self.closed) {
            return;
          }
          for (const peer of [...peers]) {
            if (peer === self || peer.closed) {
              continue;
            }
            const cloned = clonePayload(message);
            for (const listener of [...peer.listeners]) {
              if (peer.listeners.has(listener) && !(peer as { closed: boolean }).closed) {
                listener(cloned);
              }
            }
          }
        },

        subscribe(cb: (message: M) => void): Unsubscribe {
          if (!self.closed) {
            self.listeners.add(cb);
          }
          let active = true;
          return () => {
            if (!active) return;
            active = false;
            self.listeners.delete(cb);
          };
        },

        close(): void {
          if (self.closed) return;
          self.closed = true;
          self.listeners.clear();
          peers.delete(self);
        },
      };
    },

    closeAll(): void {
      for (const peer of [...peers]) {
        peer.closed = true;
        peer.listeners.clear();
      }
      peers.clear();
      for (const group of channelsByName.values()) {
        for (const ch of [...group]) {
          ch.close();
        }
        group.clear();
      }
      channelsByName.clear();
    },

    peerCount(): number {
      return peers.size;
    },
  };
}
