import {
  type DocId,
  isDocId,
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
// Docs whose last release re-runs the pending purges: one `whenReleased` waiter per doc.
const awaitingRelease = new WeakMap<AppServices, Set<DocId>>();
const sweptOnMount = new WeakSet<AppServices>();

// Attempts per pending notebook and run when `DocInUseError` names a doc nobody holds any more
// (let go meanwhile, or it gained ops since the snapshot); a held doc waits for its release.
const PURGE_ATTEMPTS = 2;

export function trashDaysLeft(deletedAt: number, now: number): number {
  return Math.max(0, Math.ceil((deletedAt + TRASH_RETENTION_MS - now) / 86_400_000));
}

function serialize(services: AppServices, run: () => Promise<void>): Promise<void> {
  const prev = queues.get(services) ?? Promise.resolve();
  const work = prev.catch(() => undefined).then(run);
  queues.set(services, work);
  return work;
}

/**
 * Re-runs the pending purges once the last holder of `docId` lets go (a cover render, an editor).
 * One waiter per doc and no timer, so a doc that stays open costs nothing until it is released;
 * the next sweep or launch still finishes the purge. Disposing the services destroys the doc
 * store, which rejects the waiter: no retry runs after that.
 */
function retryOnRelease(services: AppServices, docId: DocId): void {
  const docs = awaitingRelease.get(services) ?? new Set<DocId>();
  awaitingRelease.set(services, docs);
  if (docs.has(docId)) return;
  docs.add(docId);
  services.docStore.whenReleased(docId).then(
    () => {
      docs.delete(docId);
      // A failed retry leaves the purge pending for the next release, sweep or launch.
      serialize(services, () => purgeItems(services, [])).catch(() => undefined);
    },
    () => docs.delete(docId),
  );
}

/** Resolves `true` once `purge` succeeds, `false` while a doc of the notebook is in use. */
async function attemptPurge(services: AppServices, purge: () => Promise<void>): Promise<boolean> {
  for (let attempt = 1; attempt <= PURGE_ATTEMPTS; attempt += 1) {
    await services.docStore.flush();
    try {
      await purge();
      return true;
    } catch (error) {
      if (!(error instanceof DocInUseError)) throw error;
      if (isDocId(error.docId) && services.docStore.isOpen(error.docId)) {
        retryOnRelease(services, error.docId);
        return false;
      }
    }
  }
  return false;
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
      const purge = () => purgeLocal(purgeDeps(services), { kind: 'notebook', notebookId });
      if (!(await attemptPurge(services, purge))) continue;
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
