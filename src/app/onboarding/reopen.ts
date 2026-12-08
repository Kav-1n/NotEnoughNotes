import {
  isPurgeValid,
  isTrashed,
  LOCAL_ORIGIN,
  notebookDocId,
  pageDocId,
  type libraryOf,
} from '@/model';

type ModelDoc = Parameters<typeof libraryOf>[0];
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import { restoreTrashedNotebook } from '../library/restore';
import type { Router } from '../router';
import type { AppServices } from '../services';
import { populateWelcomeNotebook } from './welcomeContent';

export type ReopenWelcomeOutcome =
  | { readonly path: 'live'; readonly notebookId: string }
  | { readonly path: 'restored'; readonly notebookId: string }
  | { readonly path: 'existingCopy'; readonly notebookId: string }
  | { readonly path: 'createdCopy'; readonly notebookId: string };

let inFlightReopen: Promise<ReopenWelcomeOutcome> | null = null;

/**
 * Reopens the Welcome notebook following R7's strict 4-step order (never re-creating
 * `WELCOME_NOTEBOOK_ID` itself, since Drive may hold a D8 purge marker for it):
 * 1. `WELCOME_NOTEBOOK_ID` live → open;
 * 2. `WELCOME_NOTEBOOK_ID` trashed → B9's `restoreTrashedNotebook`, then open;
 * 3. a live id in device key `onboarding.welcomeCopies` → open the newest;
 * 4. otherwise create a fresh copy with new ids and origin `local`, record it, drop dead ids, open.
 *
 * Single-flight at module level so a double tap never creates two copies (B13-fix ruling 7).
 */
export function reopenWelcome(
  services: AppServices,
  router: Pick<Router, 'navigate'>,
): Promise<ReopenWelcomeOutcome> {
  if (inFlightReopen !== null) {
    return inFlightReopen;
  }
  const run = runReopenWelcome(services, router).finally(() => {
    if (inFlightReopen === run) {
      inFlightReopen = null;
    }
  });
  inFlightReopen = run;
  return run;
}

async function runReopenWelcome(
  services: AppServices,
  router: Pick<Router, 'navigate'>,
): Promise<ReopenWelcomeOutcome> {
  const { accessor } = services.library;

  // Clear onboarding.completed so the Welcome overlay shows again on reopen (B13-fix ruling 11).
  if (services.device.get('onboarding.completed')) {
    await services.device.set('onboarding.completed', false);
  }

  // 1 & 2: check the canonical seeded Welcome notebook
  const seeded = accessor.notebooks.get(WELCOME_NOTEBOOK_ID);
  if (seeded !== null && !isPurgeValid(seeded)) {
    if (!isTrashed(seeded)) {
      router.navigate({ kind: 'editor', notebookId: WELCOME_NOTEBOOK_ID });
      return { path: 'live', notebookId: WELCOME_NOTEBOOK_ID };
    }
    await restoreTrashedNotebook(services, WELCOME_NOTEBOOK_ID);
    router.navigate({ kind: 'editor', notebookId: WELCOME_NOTEBOOK_ID });
    return { path: 'restored', notebookId: WELCOME_NOTEBOOK_ID };
  }

  // 3: check existing copies in device `onboarding.welcomeCopies` (newest last)
  const storedCopies = services.device.get('onboarding.welcomeCopies');
  const liveCopies = storedCopies.filter((id) => {
    const entry = accessor.notebooks.get(id);
    return entry !== null && !isPurgeValid(entry) && !isTrashed(entry);
  });

  if (liveCopies.length > 0) {
    if (liveCopies.length !== storedCopies.length) {
      void services.device.set('onboarding.welcomeCopies', liveCopies);
    }
    const newest = liveCopies[liveCopies.length - 1];
    if (newest !== undefined) {
      router.navigate({ kind: 'editor', notebookId: newest });
      return { path: 'existingCopy', notebookId: newest };
    }
  }

  // 4: create a fresh copy with new ids and origin 'local'
  const newNotebookId = services.ids.newId();
  const page1Id = services.ids.newId();
  const page2Id = services.ids.newId();
  const page3Id = services.ids.newId();
  const pageIds: readonly [string, string, string] = [page1Id, page2Id, page3Id];

  const nbDocId = notebookDocId(newNotebookId);
  const p1DocId = pageDocId(page1Id);
  const p2DocId = pageDocId(page2Id);
  const p3DocId = pageDocId(page3Id);
  const pgDocIds = [p1DocId, p2DocId, p3DocId] as const;
  const [nbDoc, p1Doc, p2Doc, p3Doc] = await Promise.all([
    services.docStore.open(nbDocId),
    services.docStore.open(p1DocId),
    services.docStore.open(p2DocId),
    services.docStore.open(p3DocId),
  ]);

  const docMap = new Map<string, ModelDoc>([
    ['lib', services.library.doc],
    [nbDocId, nbDoc],
    [p1DocId, p1Doc],
    [p2DocId, p2Doc],
    [p3DocId, p3Doc],
  ]);

  // Record the new copy id before populating (appending to liveCopies) so a mid-populate throw
  // never leaves an untracked notebook (B13-fix ruling 7).
  await services.device.set('onboarding.welcomeCopies', [...liveCopies, newNotebookId]);

  try {
    populateWelcomeNotebook({
      notebookId: newNotebookId,
      pageIds,
      model: services.model,
      origin: LOCAL_ORIGIN,
      openDoc: (docId) => {
        const doc = docMap.get(docId);
        if (!doc) {
          throw new Error(`reopenWelcome: unexpected docId ${docId}`);
        }
        return doc;
      },
      createdAt: services.hlc.now(),
    });
    await services.docStore.flush();
  } finally {
    services.docStore.release(nbDocId);
    for (const pgId of pgDocIds) {
      services.docStore.release(pgId);
    }
  }

  router.navigate({ kind: 'editor', notebookId: newNotebookId });
  return { path: 'createdCopy', notebookId: newNotebookId };
}
