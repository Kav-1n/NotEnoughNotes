import {
  isPurgeValid,
  isTrashExpired,
  isTrashed,
  TRASH_RETENTION_MS,
  type TrashItem,
} from '@/model';
import { DocInUseError } from '@/storage';
import type { AppServices } from '../services';
import { purgeDeps } from './deps';

const queues = new WeakMap<AppServices, Promise<void>>();
const sweeps = new WeakMap<AppServices, Promise<void>>();
const pending = new WeakMap<AppServices, Set<string>>();
const sweptOnMount = new WeakSet<AppServices>();

export function trashDaysLeft(deletedAt: number, now: number): number {
  return Math.max(0, Math.ceil((deletedAt + TRASH_RETENTION_MS - now) / 86_400_000));
}

function serialize(services: AppServices, run: () => Promise<void>): Promise<void> {
  const prev = queues.get(services) ?? Promise.resolve();
  const work = prev.catch(() => undefined).then(run);
  queues.set(services, work);
  return work;
}

async function purgeItems(services: AppServices, items: readonly TrashItem[]): Promise<void> {
  if (services.model.isReadOnly('lib')) return;
  const { accessor } = services.library;
  const retry = pending.get(services) ?? new Set<string>();
  pending.set(services, retry);
  for (const item of items) {
    const current =
      item.kind === 'notebook' ? accessor.notebooks.get(item.id) : accessor.folders.get(item.id);
    // A confirmation only applies to the deletion that the user saw.
    if (
      current === null ||
      !isTrashed(current) ||
      current.deletedAt?.ms !== item.entry.deletedAt?.ms ||
      current.deletedAt?.counter !== item.entry.deletedAt?.counter
    )
      continue;
    accessor.markPurged(item);
    if (item.kind === 'notebook') retry.add(item.id);
    await services.docStore.flush();
  }
  if (retry.size === 0) return;
  const { purgeLocal } = await import('@/storage/purge');
  for (const notebookId of retry) {
    const entry = accessor.notebooks.get(notebookId);
    if (entry !== null && isPurgeValid(entry)) {
      await services.docStore.flush();
      try {
        await purgeLocal(purgeDeps(services), { kind: 'notebook', notebookId });
      } catch (error) {
        if (error instanceof DocInUseError) continue;
        throw error;
      }
    }
    retry.delete(notebookId);
  }
}

export function deleteFromTrash(services: AppServices, item: TrashItem): Promise<void> {
  return serialize(services, () => purgeItems(services, [item]));
}

export function emptyTrash(services: AppServices): Promise<void> {
  return serialize(services, () => purgeItems(services, services.library.accessor.listTrash()));
}

export function runTrashExpirySweep(services: AppServices): Promise<void> {
  const inFlight = sweeps.get(services);
  if (inFlight !== undefined) return inFlight;
  const work = serialize(services, () => {
    const now = services.clock.now();
    return purgeItems(
      services,
      services.library.accessor.listTrash().filter(({ entry }) => isTrashExpired(entry, now)),
    );
  }).finally(() => sweeps.delete(services));
  sweeps.set(services, work);
  return work;
}

export function sweepOnMount(services: AppServices): Promise<void> {
  if (sweptOnMount.has(services) || services.model.isReadOnly('lib')) return Promise.resolve();
  sweptOnMount.add(services);
  return runTrashExpirySweep(services).catch((error: unknown) => {
    sweptOnMount.delete(services);
    throw error;
  });
}
