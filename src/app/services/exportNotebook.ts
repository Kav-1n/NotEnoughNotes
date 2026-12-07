import {
  loadNenWriter,
  type NenBlobInput,
  type NenDocInput,
  type NenOmittedEntry,
} from '@/features/export';
import { type Clock, scheduleClockTimer } from '@/lib/clock';
import {
  compareHlc,
  isPurgeValid,
  isTrashed,
  type LibraryAccessor,
  type ModelContext,
  notebookDocId,
  type NotebookEntry,
  notebookOf,
  pageDocId,
} from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore } from '@/storage';
import type { AppSession } from './session';

/** 2 s read timeout race per ARCH §8 and B2w §6 so a retrying LocalStore never blocks Export. */
export const EXPORT_READ_TIMEOUT_MS = 2_000;

const RESERVED_DOS_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i] ?? '';
    } else {
      out += ' ';
    }
  }
  return out;
}

function formatUtcDate(ms: number): string {
  const safeMs = Number.isFinite(ms) ? ms : 0;
  return new Date(safeMs).toISOString().slice(0, 10);
}

/**
 * Formats a safe `.nen` download filename from a notebook title, falling back to
 * `NotEnoughNotes-<yyyy-mm-dd>.nen` when the sanitized title is empty (B2w §6).
 */
export function formatNenFileName(title: string, exportedAt: number): string {
  const cleaned = stripControlChars(title)
    .replace(/[/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120)
    .replace(/[.\s]+$/g, '');

  if (cleaned.length === 0 || RESERVED_DOS_NAMES.has(cleaned.toUpperCase())) {
    return `NotEnoughNotes-${formatUtcDate(exportedAt)}.nen`;
  }
  return `${cleaned}.nen`;
}

/**
 * Resolves the target notebook entry in B2w §6 priority order:
 * 1. Explicit `notebookId` when supplied
 * 2. `session.currentNotebookId` (current `#/n/<id>` route)
 * 3. `session.lastNotebookId` (last opened in this tab this session)
 * 4. Most recently modified live notebook in `lib`
 * Returns `null` when no exportable notebook exists.
 */
export function resolveExportTarget(options: {
  readonly explicitId?: string | undefined;
  readonly session: Pick<AppSession, 'currentNotebookId' | 'lastNotebookId'>;
  readonly library: LibraryAccessor;
}): NotebookEntry | null {
  const { explicitId, session, library } = options;

  if (explicitId !== undefined) {
    const direct = library.notebooks.get(explicitId);
    return direct !== null && !isPurgeValid(direct) ? direct : null;
  }

  if (session.currentNotebookId !== null) {
    const current = library.notebooks.get(session.currentNotebookId);
    if (current !== null && !isPurgeValid(current)) {
      return current;
    }
  }

  if (session.lastNotebookId !== null) {
    const last = library.notebooks.get(session.lastNotebookId);
    if (last !== null && !isPurgeValid(last) && !isTrashed(last)) {
      return last;
    }
  }

  const live = library.notebooks.list();
  if (live.length === 0) {
    return null;
  }

  const sorted = [...live].sort((a, b) => {
    const modA = a.lastModifiedMs ?? a.createdAt.ms;
    const modB = b.lastModifiedMs ?? b.createdAt.ms;
    if (modB !== modA) {
      return modB - modA;
    }
    const hlcCmp = compareHlc(b.createdAt, a.createdAt);
    if (hlcCmp !== 0) {
      return hlcCmp;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return sorted[0] ?? null;
}

type TimedReadOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: 'timeout' | 'error' };

async function raceWithClockTimeout<T>(
  work: Promise<T>,
  clock: Clock,
  timeoutMs: number,
): Promise<TimedReadOutcome<T>> {
  const timerHolder: { cancel: (() => void) | null } = { cancel: null };
  const timeoutPromise = new Promise<TimedReadOutcome<T>>((resolve) => {
    timerHolder.cancel = scheduleClockTimer(clock, timeoutMs, () => {
      resolve({ ok: false, reason: 'timeout' });
    });
  });

  const valuePromise: Promise<TimedReadOutcome<T>> = work.then(
    (value) => ({ ok: true, value }),
    () => ({ ok: false, reason: 'error' }),
  );

  try {
    return await Promise.race([valuePromise, timeoutPromise]);
  } finally {
    timerHolder.cancel?.();
  }
}

export interface ExportNotebookDeps {
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly library: LibraryAccessor;
  readonly session: AppSession;
  readonly bridge: PlatformBridge;
  readonly clock: Clock;
  readonly appVersion: string;
  readonly readTimeoutMs?: number;
}

/**
 * Exports a notebook to a `.nen` archive and saves it through `bridge.saveFile` (D7, B2w §6).
 * Loaded docs read purely from memory via `docStore.exportState` (including unsaved strokes);
 * IndexedDB-backed reads race a 2 s timeout and list any missed doc/blob in `manifest.omitted`.
 */
export async function exportNotebookFromMemory(
  deps: ExportNotebookDeps,
  explicitNotebookId?: string,
): Promise<boolean> {
  const timeoutMs = deps.readTimeoutMs ?? EXPORT_READ_TIMEOUT_MS;
  const target = resolveExportTarget({
    explicitId: explicitNotebookId,
    session: deps.session,
    library: deps.library,
  });

  if (target === null) {
    return false;
  }

  const docs: NenDocInput[] = [];
  const blobs: NenBlobInput[] = [];
  const omitted: NenOmittedEntry[] = [];

  const nbId = notebookDocId(target.id);
  let timedOutNbOpen = false;
  const rawNbOpenPromise = deps.docStore.open(nbId);
  rawNbOpenPromise.then(
    () => {
      if (timedOutNbOpen) {
        deps.docStore.release(nbId);
      }
    },
    () => {
      /* ignore background rejection after timeout */
    },
  );

  const nbOpenOutcome = await raceWithClockTimeout(rawNbOpenPromise, deps.clock, timeoutMs);
  let pageIds: string[] = [];
  let assets: { readonly sha256: string; readonly mime: string }[] = [];

  if (!nbOpenOutcome.ok) {
    timedOutNbOpen = true;
    omitted.push({
      kind: 'doc',
      docId: nbId,
      reason: nbOpenOutcome.reason,
    });
  } else {
    const nbDoc = nbOpenOutcome.value;
    try {
      const nbAcc = notebookOf(nbDoc, deps.model);
      pageIds = nbAcc.pages.list({ includeTrashed: true }).map((p) => p.id);
      assets = nbAcc.assets().map((a) => ({ sha256: a.sha256, mime: a.mime }));
      const nbState = await deps.docStore.exportState(nbId);
      docs.push({ docId: nbId, state: nbState });
    } finally {
      deps.docStore.release(nbId);
    }
  }

  // Start cold reads together so a storage outage costs one timeout window.
  // Loaded pages still export from memory, even when every cold read fails.
  const [pageReads, assetReads] = await Promise.all([
    Promise.all(
      pageIds.map(async (pageId) => {
        const docId = pageDocId(pageId);
        const outcome = await raceWithClockTimeout(
          deps.docStore.exportState(docId),
          deps.clock,
          timeoutMs,
        );
        return { docId, outcome };
      }),
    ),
    Promise.all(
      assets.map(async ({ sha256, mime }) => {
        const outcome = await raceWithClockTimeout(
          deps.blobStore.get(sha256).then(async (blob) => {
            if (blob === null) return null;
            return {
              sha256,
              mime: mime || blob.type || 'application/octet-stream',
              data: new Uint8Array(await blob.arrayBuffer()),
            };
          }),
          deps.clock,
          timeoutMs,
        );
        return { sha256, outcome };
      }),
    ),
  ]);

  for (const { docId, outcome } of pageReads) {
    if (outcome.ok) {
      docs.push({ docId, state: outcome.value });
    } else {
      omitted.push({ kind: 'doc', docId, reason: outcome.reason });
    }
  }

  for (const { sha256, outcome } of assetReads) {
    if (!outcome.ok) {
      omitted.push({ kind: 'blob', sha256, reason: outcome.reason });
    } else if (outcome.value === null) {
      omitted.push({ kind: 'blob', sha256, reason: 'missing' });
    } else {
      blobs.push(outcome.value);
    }
  }

  const exportedAt = deps.clock.now();
  const writeNen = await loadNenWriter();
  const archiveBlob = await writeNen({
    entry: target,
    docs,
    blobs,
    appVersion: deps.appVersion,
    exportedAt,
    omitted,
  });

  const fileName = formatNenFileName(target.title, exportedAt);
  await deps.bridge.saveFile(archiveBlob, fileName);
  return true;
}
