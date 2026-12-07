import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import { type DocId, isDocId } from '@/model';
import type { StorageProblem } from './types';

/**
 * Multi-tab `nen-docs` BroadcastChannel wrapper (ADR-0003 §4 & §5, ARCHITECTURE §6.3 & §7.11, B2 §5).
 * Malformed messages are ignored and reported via `onProblem`; returns a clean no-op without `BroadcastChannel`.
 */

export type DocsMessage =
  | { readonly type: 'update'; readonly docId: DocId; readonly updateV2: Uint8Array }
  | { readonly type: 'committed'; readonly docIds: readonly DocId[]; readonly local: boolean };

export interface DocBroadcast {
  post(message: DocsMessage): void;
  subscribe(cb: (message: DocsMessage) => void): Unsubscribe;
  close(): void;
}

export interface CreateDocBroadcastOptions {
  readonly onProblem?: (problem: StorageProblem) => void;
  readonly BroadcastChannel?: typeof BroadcastChannel | undefined;
}

export function isValidDocsMessage(raw: unknown): raw is DocsMessage {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const msg = raw as {
    readonly type?: unknown;
    readonly docId?: unknown;
    readonly updateV2?: unknown;
    readonly docIds?: unknown;
    readonly local?: unknown;
  };

  if (msg.type === 'update') {
    return isDocId(msg.docId) && msg.updateV2 instanceof Uint8Array;
  }

  if (msg.type === 'committed') {
    return (
      typeof msg.local === 'boolean' &&
      Array.isArray(msg.docIds) &&
      msg.docIds.every((id) => isDocId(id))
    );
  }

  return false;
}

export function createDocBroadcast(
  name = 'nen-docs',
  options?: CreateDocBroadcastOptions,
): DocBroadcast {
  const ChannelCtor: typeof BroadcastChannel | undefined =
    options !== undefined && 'BroadcastChannel' in options
      ? options.BroadcastChannel
      : (globalThis as { readonly BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;

  if (ChannelCtor === undefined) {
    return {
      post(): void {
        /* no BroadcastChannel available */
      },
      subscribe(): Unsubscribe {
        return () => {
          /* no-op */
        };
      },
      close(): void {
        /* no-op */
      },
    };
  }

  const emitter = createEmitter<DocsMessage>();
  const channel = new ChannelCtor(name);
  let closed = false;

  const onMessage = (event: MessageEvent<unknown>): void => {
    if (closed) {
      return;
    }
    const payload: unknown = event.data;
    if (!isValidDocsMessage(payload)) {
      options?.onProblem?.({
        code: 'storage.broadcastInvalid',
        reason: 'Received malformed message on nen-docs channel.',
      });
      return;
    }
    if (payload.type === 'update') {
      emitter.emit({
        type: 'update',
        docId: payload.docId,
        updateV2: new Uint8Array(payload.updateV2),
      });
    } else {
      emitter.emit({
        type: 'committed',
        docIds: [...payload.docIds],
        local: payload.local,
      });
    }
  };

  channel.addEventListener('message', onMessage);

  return {
    post(message: DocsMessage): void {
      if (closed) {
        return;
      }
      try {
        channel.postMessage(message);
      } catch {
        // Channel closed externally; ignore safely.
      }
    },

    subscribe(cb: (message: DocsMessage) => void): Unsubscribe {
      return emitter.subscribe(cb);
    },

    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      channel.removeEventListener('message', onMessage);
      emitter.clear();
      channel.close();
    },
  };
}
