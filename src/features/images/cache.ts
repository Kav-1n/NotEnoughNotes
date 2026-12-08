/**
 * Decoded-bitmap cache and missing-blob tracker (spec Deliverable 4). Bitmaps are keyed by `sha256` and evicted LRU
 * above `BITMAP_CACHE_MAX_BYTES` (`close()` on every eviction and on destroy). Decoding runs on the scheduler's
 * `visible` lane and never starts during pen/finger contact. A blob that is not in the `BlobStore` is never an error:
 * its item keeps rendering a message, `requestBlob` is asked once per hash (and again when the device comes online).
 */
import type { Scheduler } from '@/lib/scheduler';
import { monotonicNow, scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import type { BlobStore } from '@/storage';
import type { DecodedImage, ImageCodec } from './codec';
import { BITMAP_CACHE_MAX_BYTES, MISSING_FLASH_MS } from './constants';

export type CacheLookup =
  | { readonly state: 'ready'; readonly image: DecodedImage }
  | { readonly state: 'loading' }
  /**
   * `showMessage` is false for the first `MISSING_FLASH_MS`, so a blob that is merely local never flashes text.
   * `unavailable` is the structural `BlobUnavailableError` of the last `requestBlob` (B11 §8), when it rejected.
   */
  | {
      readonly state: 'missing';
      readonly showMessage: boolean;
      readonly unavailable: BlobUnavailable | null;
    }
  | { readonly state: 'failed' };

/** `BlobUnavailableError { reason, device? }` read structurally (B6 imports nothing from `src/sync/**`). */
export interface BlobUnavailable {
  readonly reason: 'offline' | 'notUploadedYet' | 'signedOut';
  readonly device: string | null;
}

function readUnavailable(err: unknown): BlobUnavailable | null {
  if (typeof err !== 'object' || err === null) return null;
  const { reason, device } = err as { reason?: unknown; device?: unknown };
  if (reason !== 'offline' && reason !== 'notUploadedYet' && reason !== 'signedOut') return null;
  return { reason, device: typeof device === 'string' ? device : null };
}

type Entry =
  | { kind: 'ready'; image: DecodedImage; bytes: number }
  | { kind: 'loading'; startedAt: number }
  | { kind: 'missing'; since: number; unavailable: BlobUnavailable | null }
  | { kind: 'failed' };

export interface ImageCacheDeps {
  readonly blobStore: Pick<BlobStore, 'get'>;
  readonly codec: ImageCodec;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly requestBlob?: ((sha256: string) => void | Promise<void>) | undefined;
  /** Called once a hash's state changed (decoded, missing, retried); the caller invalidates the tiles. */
  readonly onChange: (sha256: string) => void;
  readonly maxBytes?: number;
}

export interface ImageCache {
  /** Looks `sha256` up; starts a decode for a miss. Safe to call from `render`. */
  lookup(sha256: string): CacheLookup;
  /** The device came online: ask for every missing blob again. */
  retryMissing(): void;
  /** Bytes held by decoded bitmaps. */
  readonly bytes: number;
  readonly size: number;
  destroy(): void;
}

export function createImageCache(deps: ImageCacheDeps): ImageCache {
  const limit = deps.maxBytes ?? BITMAP_CACHE_MAX_BYTES;
  /** Insertion order = recency (a hit re-inserts). */
  const entries = new Map<string, Entry>();
  const requested = new Set<string>();
  /** Why the last `requestBlob` of a hash rejected; cleared by `retryMissing()`. */
  const unavailableBy = new Map<string, BlobUnavailable>();
  const timers = new Set<TimerCancel>();
  let bytes = 0;
  let destroyed = false;
  const isDestroyed = (): boolean => destroyed;

  function evict(): void {
    for (const [key, entry] of entries) {
      if (bytes <= limit) return;
      if (entry.kind !== 'ready') continue;
      entry.image.close();
      bytes -= entry.bytes;
      entries.delete(key);
    }
  }

  function request(sha256: string, force: boolean): void {
    if (deps.requestBlob === undefined) return;
    if (!force && requested.has(sha256)) return;
    requested.add(sha256);
    const settle = (outcome: { ok: true } | { ok: false; err: unknown }): void => {
      if (destroyed) return;
      const entry = entries.get(sha256);
      if (!outcome.ok) {
        const unavailable = readUnavailable(outcome.err);
        if (unavailable === null) return;
        unavailableBy.set(sha256, unavailable);
        if (entry?.kind !== 'missing') return;
        entries.set(sha256, { ...entry, unavailable });
        deps.onChange(sha256);
        return;
      }
      if (entry?.kind !== 'missing') return;
      // The download finished (or the blob became local): load it again and re-render.
      entries.delete(sha256);
      start(sha256);
    };
    try {
      Promise.resolve(deps.requestBlob(sha256)).then(
        () => {
          settle({ ok: true });
        },
        (err: unknown) => {
          settle({ ok: false, err });
        },
      );
    } catch (err) {
      /* a failing request never loses the item */
      settle({ ok: false, err });
    }
  }

  async function load(sha256: string): Promise<void> {
    try {
      const blob = await deps.blobStore.get(sha256);
      if (destroyed) return;
      if (blob === null) {
        entries.set(sha256, {
          kind: 'missing',
          since: monotonicNow(deps.clock),
          unavailable: unavailableBy.get(sha256) ?? null,
        });
        request(sha256, false);
        deps.onChange(sha256);
        // Re-render once the message may be shown (no flash for a local blob that resolves in time).
        timers.add(
          scheduleClockTimer(deps.clock, MISSING_FLASH_MS + 1, () => {
            if (!destroyed && entries.get(sha256)?.kind === 'missing') deps.onChange(sha256);
          }),
        );
        return;
      }
      const image = await deps.codec.decode(blob);
      if (isDestroyed()) {
        image.close();
        return;
      }
      const size = image.width * image.height * 4;
      entries.set(sha256, { kind: 'ready', image, bytes: size });
      bytes += size;
      evict();
      deps.onChange(sha256);
    } catch (err) {
      if (destroyed) return;
      console.error('[images] decode failed', err);
      entries.set(sha256, { kind: 'failed' });
      deps.onChange(sha256);
    }
  }

  function start(sha256: string): void {
    entries.set(sha256, { kind: 'loading', startedAt: monotonicNow(deps.clock) });
    void deps.scheduler
      .enqueue({
        lane: 'visible',
        label: 'images.decode',
        run: () => {
          if (destroyed) return false;
          if (deps.scheduler.inContact) return true;
          void load(sha256);
          return false;
        },
      })
      .catch(() => undefined);
  }

  return {
    lookup(sha256) {
      const entry = entries.get(sha256);
      if (entry === undefined) {
        if (destroyed) return { state: 'loading' };
        start(sha256);
        return { state: 'loading' };
      }
      switch (entry.kind) {
        case 'ready':
          entries.delete(sha256);
          entries.set(sha256, entry);
          return { state: 'ready', image: entry.image };
        case 'loading':
          return { state: 'loading' };
        case 'missing':
          return {
            state: 'missing',
            showMessage: monotonicNow(deps.clock) - entry.since >= MISSING_FLASH_MS,
            unavailable: entry.unavailable,
          };
        case 'failed':
          return { state: 'failed' };
      }
    },
    retryMissing() {
      if (destroyed) return;
      for (const [sha256, entry] of [...entries]) {
        if (entry.kind !== 'missing') continue;
        unavailableBy.delete(sha256);
        request(sha256, true);
        entries.delete(sha256);
        start(sha256);
      }
    },
    get bytes() {
      return bytes;
    },
    get size() {
      return entries.size;
    },
    destroy() {
      destroyed = true;
      for (const cancel of timers) cancel();
      timers.clear();
      for (const entry of entries.values()) if (entry.kind === 'ready') entry.image.close();
      entries.clear();
      bytes = 0;
    },
  };
}
