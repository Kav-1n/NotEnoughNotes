import { PAPER_TOKENS, type PaperId } from '@/design/tokens';
import {
  DEFAULT_PAGE_SIZE,
  notebookDocId,
  notebookOf,
  type NotebookDefaults,
  type NotebookEntry,
} from '@/model';
import { t } from '@/ui/strings';
import { formatDate } from '@/ui/strings/format';
import { showToast } from '../status';
import type { AppServices } from '../services';
import type { Cover } from './covers';
import { purgeDeps } from './deps';

export interface NewNotebook {
  readonly title: string;
  readonly folder: string | null;
  readonly cover: Cover;
  readonly defaults: NotebookDefaults;
}

export function notebookDefaults(services: AppServices): NotebookDefaults & { paper: PaperId } {
  const raw: unknown = services.prefs.accessor.get('defaults');
  const prefs = typeof raw === 'object' && raw !== null ? raw : {};
  const size = 'size' in prefs ? prefs.size : undefined;
  const validSize =
    typeof size === 'object' &&
    size !== null &&
    'w' in size &&
    'h' in size &&
    typeof size.w === 'number' &&
    Number.isFinite(size.w) &&
    size.w > 0 &&
    typeof size.h === 'number' &&
    Number.isFinite(size.h) &&
    size.h > 0;
  const paper = 'paper' in prefs ? prefs.paper : undefined;
  return {
    size: validSize ? { w: size.w as number, h: size.h as number } : DEFAULT_PAGE_SIZE,
    template: 'template' in prefs && prefs.template != null ? prefs.template : { kind: 'lined' },
    paper:
      typeof paper === 'string' && Object.hasOwn(PAPER_TOKENS, paper)
        ? (paper as PaperId)
        : 'white',
  };
}

export async function createNotebook(
  services: AppServices,
  input: NewNotebook,
  commitLibrary: (write: () => NotebookEntry) => NotebookEntry,
): Promise<NotebookEntry> {
  let effectiveDefaults: NotebookDefaults = input.defaults;
  let customAsset: {
    readonly sha256: string;
    readonly mime: string;
    readonly bytes: number;
  } | null = null;

  const rawTpl = input.defaults.template;
  if (
    typeof rawTpl === 'object' &&
    rawTpl !== null &&
    'blob' in rawTpl &&
    typeof (rawTpl as { readonly blob?: unknown }).blob === 'string' &&
    (rawTpl as { readonly blob: string }).blob.length > 0
  ) {
    const tplRec = rawTpl as {
      readonly blob: string;
      readonly mime?: unknown;
      readonly bytes?: unknown;
    };
    const mimeStr = typeof tplRec.mime === 'string' && tplRec.mime.length > 0 ? tplRec.mime : null;
    const bytesNum =
      typeof tplRec.bytes === 'number' && Number.isFinite(tplRec.bytes) && tplRec.bytes >= 0
        ? tplRec.bytes
        : null;
    if (mimeStr !== null && bytesNum !== null) {
      const exists = await services.blobStore.has(tplRec.blob);
      if (exists) {
        customAsset = {
          sha256: tplRec.blob,
          mime: mimeStr,
          bytes: bytesNum,
        };
      } else {
        effectiveDefaults = { ...input.defaults, template: { kind: 'lined' } };
        showToast({ key: 'pages.customTemplateMissingFallback', tone: 'warning' });
      }
    } else {
      const stored = await services.blobStore.get(tplRec.blob);
      if (stored) {
        customAsset = {
          sha256: tplRec.blob,
          mime: mimeStr ?? (stored.type || 'image/png'),
          bytes: bytesNum ?? stored.size,
        };
      } else {
        effectiveDefaults = { ...input.defaults, template: { kind: 'lined' } };
        showToast({ key: 'pages.customTemplateMissingFallback', tone: 'warning' });
      }
    }
  }

  const id = services.ids.newId();
  const docId = notebookDocId(id);
  const doc = await services.docStore.open(docId);
  try {
    const accessor = notebookOf(doc, services.model);
    doc.transact(() => {
      accessor.ensureMeta({ notebookId: id, defaults: effectiveDefaults }, 'local');
      if (customAsset) {
        accessor.registerAsset(
          {
            sha256: customAsset.sha256,
            kind: 'template',
            mime: customAsset.mime,
            bytes: customAsset.bytes,
          },
          'local',
        );
      }
      accessor.pages.create({}, 'local');
    }, 'local');
    // The first page and defaults must be durable before publishing the notebook in lib.
    await services.docStore.flush();
    const lib = services.library.accessor;
    const folder = lib.folders.list().some((entry) => entry.id === input.folder)
      ? input.folder
      : null;
    const entry = commitLibrary(() =>
      lib.create({ id, title: input.title, folder, cover: input.cover }, 'local'),
    );
    // Publishing is durable via the lib doc's own debounced/hidden flush; do not block opening on it.
    services.docStore.flush().catch(() => undefined);
    return entry;
  } finally {
    services.docStore.release(docId);
  }
}

export function quickNoteInput(services: AppServices, folder: string | null): NewNotebook {
  return {
    title: t('library.quickNoteTitle', { date: formatDate(services.clock.now()) }),
    folder,
    cover: { kind: 'page1' },
    defaults: notebookDefaults(services),
  };
}

export async function duplicateNotebooks(
  services: AppServices,
  entries: readonly NotebookEntry[],
): Promise<void> {
  const { copyNotebookWithNewIds } = await import('@/storage/purge');
  for (const notebook of entries) {
    await copyNotebookWithNewIds(purgeDeps(services), notebook.id, {
      title: t('library.duplicateSuffix', { title: notebook.title }),
      origin: 'local',
    });
  }
}

export function recordRecent(services: AppServices, notebookId: string): Promise<void> {
  const key = 'library.recents';
  const recents = services.device.get(key);
  return services.device.set(
    key,
    [
      { notebookId, openedAt: services.clock.now() },
      ...recents.filter((entry) => entry.notebookId !== notebookId),
    ].slice(0, 50),
  );
}
