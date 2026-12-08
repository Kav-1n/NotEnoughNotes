import * as Y from 'yjs';
import { type DocId, isDocId } from '@/model';
import { parseAppProperties } from '@/sync/format/appProperties';
import { verifyAndDecode } from '@/sync/format/container';
import type { FakeFileView } from '@/sync/testing/fakeDrive';
import type { SimDevice, Simulator } from '@/sync/testing/simulator';

/**
 * Convergence oracle for the B11 simulator tests (Deliverable 12, SYNC-2).
 *
 * "Bit-identical" is checked on the CRDT state: two devices hold the same doc when their states
 * have equal state vectors and delete sets (`Y.equalSnapshots`) and neither holds pending
 * structs. Yjs content is a pure function of that item set, so this is stricter than comparing
 * rendered content and, unlike raw update bytes, independent of how items were merged locally.
 */

function scratch(update: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  if (update.byteLength > 0) {
    Y.applyUpdateV2(doc, update);
  }
  return doc;
}

function incomplete(doc: Y.Doc): boolean {
  return doc.store.pendingStructs !== null || doc.store.pendingDs !== null;
}

function hasItems(doc: Y.Doc): boolean {
  return doc.store.clients.size > 0;
}

/** True when two V2 states hold exactly the same items and deletions. */
export function sameState(a: Uint8Array, b: Uint8Array): boolean {
  const docA = scratch(a);
  const docB = scratch(b);
  try {
    return (
      !incomplete(docA) && !incomplete(docB) && Y.equalSnapshots(Y.snapshot(docA), Y.snapshot(docB))
    );
  } finally {
    docA.destroy();
    docB.destroy();
  }
}

/** Every doc id with a compacted state or an op on `device`, sorted. */
export async function localDocIds(sim: Simulator, device: SimDevice): Promise<DocId[]> {
  const store = device.services().store;
  return sim.drain(
    store.tx(['docs', 'ops'], 'readonly', async (t) => {
      const ids = new Set<DocId>();
      for (const key of await t.objectStore('docs').getAllKeys()) {
        if (isDocId(key)) {
          ids.add(key);
        }
      }
      for (const op of await t.objectStore('ops').getAll()) {
        if (isDocId(op.docId)) {
          ids.add(op.docId);
        }
      }
      return [...ids].sort();
    }),
    'localDocIds',
  );
}

/** Docs that differ between devices (or are incomplete anywhere); empty when converged. */
export async function convergenceProblems(sim: Simulator): Promise<string[]> {
  const problems: string[] = [];
  const ids = new Set<DocId>();
  for (const device of sim.devices) {
    for (const id of await localDocIds(sim, device)) {
      ids.add(id);
    }
  }
  for (const docId of [...ids].sort()) {
    const states: Uint8Array[] = [];
    for (const device of sim.devices) {
      states.push(await device.state(docId));
    }
    const [first, ...rest] = states;
    if (first === undefined) {
      continue;
    }
    const firstDoc = scratch(first);
    if (incomplete(firstDoc)) {
      problems.push(`${docId}: device 0 holds pending structs`);
    }
    firstDoc.destroy();
    rest.forEach((state, offset) => {
      if (!sameState(first, state)) {
        problems.push(`${docId}: device ${String(offset + 1)} differs from device 0`);
      }
    });
  }
  return problems;
}

export interface LiveSyncFile {
  readonly file: FakeFileView;
  readonly kind: 'log' | 'snap';
  readonly doc: string;
}

/** Live (not trashed, directly or through a folder) log and snapshot files. */
export function liveSyncFiles(sim: Simulator): LiveSyncFile[] {
  const out: LiveSyncFile[] = [];
  for (const file of sim.drive.files(sim.account.sub)) {
    if (file.effectiveTrashed) {
      continue;
    }
    const props = parseAppProperties(file.appProperties);
    if (props?.doc === undefined || (props.k !== 'log' && props.k !== 'snap')) {
      continue;
    }
    out.push({ file, kind: props.k, doc: props.doc });
  }
  return out;
}

/** Live log/snapshot files that fail §7.3 verification (hash, checksum, container, header). */
export async function driveProblems(sim: Simulator): Promise<string[]> {
  const problems: string[] = [];
  for (const { file } of liveSyncFiles(sim)) {
    const props = parseAppProperties(file.appProperties);
    const result = await sim.drain(
      verifyAndDecode(file.content, {
        sha: props?.sha,
        sha256Checksum: file.sha256Checksum,
        doc: props?.doc,
        dev: props?.dev,
      }),
      'verify',
    );
    if (result.status !== 'ok') {
      problems.push(`${file.name}: ${result.status} (${result.reason})`);
    }
  }
  return problems;
}

/**
 * "Live files plus snapshots reconstruct every confirmed upload": merging the payloads of every
 * live log and snapshot of a doc gives exactly `device`'s state, for every doc with content.
 */
export async function reconstructionProblems(
  sim: Simulator,
  device: SimDevice = sim.device(0),
): Promise<string[]> {
  const problems: string[] = [];
  const payloads = new Map<string, Uint8Array[]>();
  for (const { file, doc } of liveSyncFiles(sim)) {
    const props = parseAppProperties(file.appProperties);
    const result = await sim.drain(
      verifyAndDecode(file.content, {
        sha: props?.sha,
        sha256Checksum: file.sha256Checksum,
        doc: props?.doc,
        dev: props?.dev,
      }),
      'verify',
    );
    if (result.status !== 'ok') {
      continue;
    }
    const list = payloads.get(doc) ?? [];
    list.push(result.payload);
    payloads.set(doc, list);
  }
  const docIds = new Set<string>([...payloads.keys(), ...(await localDocIds(sim, device))]);
  for (const docId of [...docIds].sort()) {
    if (!isDocId(docId)) {
      problems.push(`${docId}: not a doc id`);
      continue;
    }
    const local = await device.state(docId);
    const list = payloads.get(docId) ?? [];
    const merged = list.length === 0 ? new Uint8Array(0) : Y.mergeUpdatesV2(list);
    if (list.length === 0) {
      const localDoc = scratch(local);
      const empty = !hasItems(localDoc);
      localDoc.destroy();
      if (!empty) {
        problems.push(`${docId}: local content but no live file on Drive`);
      }
      continue;
    }
    if (!sameState(merged, local)) {
      problems.push(`${docId}: live Drive files do not reconstruct the local state`);
    }
  }
  return problems;
}

/** Shas without a live, untrashed blob file on Drive whose bytes hash to the sha (S9). */
export function blobProblems(sim: Simulator, shas: Iterable<string>): string[] {
  const live = new Map<string, FakeFileView>();
  for (const file of sim.drive.files(sim.account.sub)) {
    const props = parseAppProperties(file.appProperties);
    if (!file.effectiveTrashed && props?.k === 'blob' && props.sha !== undefined) {
      live.set(props.sha, file);
    }
  }
  const problems: string[] = [];
  for (const sha of new Set(shas)) {
    const file = live.get(sha);
    if (file === undefined) {
      problems.push(`blob ${sha}: no live file on Drive`);
    } else if (file.sha256Checksum !== sha) {
      problems.push(`blob ${sha}: stored bytes hash to ${file.sha256Checksum}`);
    }
  }
  return problems;
}

/** Ids of Drive files rewritten in place, except device files and PDF exports (S2). */
export function rewriteProblems(sim: Simulator): string[] {
  return sim.drive
    .rewrites(sim.account.sub)
    .filter((file) => {
      const kind = parseAppProperties(file.appProperties)?.k;
      return kind !== 'dev' && kind !== 'export';
    })
    .map((file) => `${file.name} (${file.id}) rewritten ${String(file.contentWrites)} times`);
}
