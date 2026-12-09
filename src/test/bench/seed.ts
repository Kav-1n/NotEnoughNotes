/**
 * Seeds generated notebooks into `createTestServices()` stores for the Q1 Node benches (`*.bench.ts` only).
 */
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import type { TestServices } from '../services';
import type { BenchNotebook } from './fixtures';

export interface SeededNotebook {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
  readonly strokes: number;
  readonly strokeBytes: number;
}

/**
 * Writes `nb` as a library entry, an `nb:` document and one `pg:` document per page (strokes under their fixture ids),
 * then flushes and releases every document so the next open replays from the store.
 */
export async function seedBenchNotebook(
  services: TestServices,
  nb: BenchNotebook,
  template: unknown = { kind: 'blank' },
): Promise<SeededNotebook> {
  const notebookId = services.ids.newId();
  const nbDocId = notebookDocId(notebookId);
  const notebook = notebookOf(await services.docStore.open(nbDocId), services.model);
  notebook.ensureMeta(
    { notebookId, defaults: { size: { w: 612, h: 792 }, template, paper: 'white' } },
    'local',
  );
  services.library.accessor.create(
    {
      id: notebookId,
      title: nb.title,
      folder: null,
      cover: { kind: 'page1' },
      pageCount: nb.pages.length,
    },
    'local',
  );
  const pageIds: string[] = [];
  let strokes = 0;
  let strokeBytes = 0;
  for (const generated of nb.pages) {
    const pageId = notebook.pages.create({}, 'local').id;
    const docId = pageDocId(pageId);
    const page = pageOf(await services.docStore.open(docId), services.model);
    page.ensureMeta({ pageId, notebookId }, 'local');
    for (const stroke of generated.strokes) {
      page.setStroke(stroke.id, stroke.bytes, 'local');
      strokes += 1;
      strokeBytes += stroke.bytes.byteLength;
    }
    await services.docStore.flush();
    services.docStore.release(docId);
    pageIds.push(pageId);
  }
  await services.docStore.flush();
  services.docStore.release(nbDocId);
  return { notebookId, pageIds, strokes, strokeBytes };
}

interface CpuProcess {
  cpuUsage?(): { readonly user: number; readonly system: number };
}

/** Process CPU time in ms (user + system), or NaN outside Node. */
export function cpuMs(): number {
  const usage = (globalThis as { process?: CpuProcess }).process?.cpuUsage?.();
  return usage === undefined ? NaN : (usage.user + usage.system) / 1000;
}
