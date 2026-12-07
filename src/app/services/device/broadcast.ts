import { createEmitter, type Unsubscribe } from '@/lib/emitter';

/**
 * Cross-tab `nen-device` broadcast wrapper matching the `{ post, subscribe, close }` shape
 * of B2's `createDocBroadcast` (`src/storage/broadcast.ts`), so unit tests can pass
 * `createMemoryBroadcastHub<DeviceBroadcastMessage>().connect()` directly (B2w §5).
 *
 * Why a same-shape wrapper instead of calling `createDocBroadcast('nen-device')` directly:
 * B2's `createDocBroadcast` validates incoming payloads with `isValidDocsMessage`
 * (`type: 'update' | 'committed'`), rejecting `{ key }` device-preference notifications.
 */

export interface DeviceBroadcastMessage {
  readonly key: string;
}

export interface DeviceBroadcast {
  post(message: DeviceBroadcastMessage): void;
  subscribe(cb: (message: DeviceBroadcastMessage) => void): Unsubscribe;
  close(): void;
}

export interface CreateDeviceBroadcastOptions {
  readonly BroadcastChannel?: typeof BroadcastChannel | undefined;
  readonly onInvalidMessage?: (reason: string) => void;
}

export function isValidDeviceBroadcastMessage(raw: unknown): raw is DeviceBroadcastMessage {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const key = (raw as { readonly key?: unknown }).key;
  return typeof key === 'string' && key.length > 0;
}

export function createDeviceBroadcast(
  name = 'nen-device',
  options?: CreateDeviceBroadcastOptions,
): DeviceBroadcast {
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

  const emitter = createEmitter<DeviceBroadcastMessage>();
  const channel = new ChannelCtor(name);
  let closed = false;

  const onMessage = (event: MessageEvent<unknown>): void => {
    if (closed) {
      return;
    }
    const payload: unknown = event.data;
    if (!isValidDeviceBroadcastMessage(payload)) {
      options?.onInvalidMessage?.('Received malformed message on nen-device channel.');
      return;
    }
    emitter.emit({ key: payload.key });
  };

  channel.addEventListener('message', onMessage);

  return {
    post(message: DeviceBroadcastMessage): void {
      if (closed) {
        return;
      }
      try {
        channel.postMessage(message);
      } catch {
        // Channel closed externally; ignore safely.
      }
    },

    subscribe(cb: (message: DeviceBroadcastMessage) => void): Unsubscribe {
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
