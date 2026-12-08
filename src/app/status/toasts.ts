import { useSyncExternalStore } from 'react';
import type { IconName } from '@/ui/icons';
import type { ToastTone } from '@/ui/overlays';
import {
  formatString,
  type ExtractPlaceholders,
  type StringCatalog,
  type StringKey,
} from '@/ui/strings';

type KeysWithoutParams = {
  [K in StringKey]: ExtractPlaceholders<StringCatalog[K]> extends never ? K : never;
}[StringKey];

type KeysWithParams = Exclude<StringKey, KeysWithoutParams>;

export interface ToastActionInput {
  readonly key: KeysWithoutParams;
  readonly run: () => void;
}

export type ShowToastOptions<K extends StringKey = StringKey> = (K extends KeysWithoutParams
  ? {
      readonly key: K;
      readonly params?: never;
    }
  : {
      readonly key: K;
      readonly params: Readonly<Record<ExtractPlaceholders<StringCatalog[K]>, string | number>>;
    }) & {
  readonly tone?: ToastTone;
  readonly icon?: IconName;
  readonly durationMs?: number;
  readonly action?: ToastActionInput;
};

export interface ActiveToastRecord {
  readonly id: number;
  readonly message: string;
  readonly tone: ToastTone;
  readonly icon?: IconName;
  readonly durationMs?: number;
  readonly action?: {
    readonly label: string;
    readonly onAction: () => void;
  };
}

let nextToastId = 1;
let queue: readonly ActiveToastRecord[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

/**
 * Enqueues an app-wide FIFO toast rendered once outside the router (survives navigation).
 * Accepts catalog keys and params only — never raw user-facing strings.
 * Returns a dismiss function for the enqueued toast.
 */
export function showToast<K extends KeysWithoutParams>(options: ShowToastOptions<K>): () => void;
export function showToast<K extends KeysWithParams>(options: ShowToastOptions<K>): () => void;
export function showToast(options: {
  readonly key: StringKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone?: ToastTone;
  readonly icon?: IconName;
  readonly durationMs?: number;
  readonly action?: ToastActionInput;
}): () => void {
  const id = nextToastId++;
  const message = formatString(options.key, options.params);
  const record: ActiveToastRecord = {
    id,
    message,
    tone: options.tone ?? 'neutral',
    ...(options.icon !== undefined ? { icon: options.icon } : {}),
    ...(options.durationMs !== undefined ? { durationMs: options.durationMs } : {}),
    ...(options.action !== undefined
      ? {
          action: {
            label: formatString(options.action.key),
            onAction: options.action.run,
          },
        }
      : {}),
  };

  queue = [...queue, record];
  emit();

  return () => {
    dismissToast(id);
  };
}

export function dismissToast(id: number): void {
  if (!queue.some((item) => item.id === id)) {
    return;
  }
  queue = queue.filter((item) => item.id !== id);
  emit();
}

export function getActiveToast(): ActiveToastRecord | null {
  return queue[0] ?? null;
}

export function getToastQueueLength(): number {
  return queue.length;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useActiveToast(): ActiveToastRecord | null {
  return useSyncExternalStore(subscribeToasts, getActiveToast, getActiveToast);
}

/** Clears the toast queue (called by `compose().dispose()` and unit tests). */
export function resetToasts(): void {
  queue = [];
  emit();
}
