import { createIdFactory } from '@/lib/ids';
import {
  buildSeedBundle,
  createHlc,
  createOriginRegistry,
  libraryOf,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  SEED_ORIGIN,
  type SeedBundle,
} from '@/model';
import { createFakeClock } from './fakeClock';

export const TEST_SEED_ID = 'fixture-welcome-v1';
export const TEST_SEED_CLIENT_ID = 0x1e57_5eed;
export const TEST_SEED_NOTEBOOK_ID = 'seedNotebook0001';
export const TEST_SEED_PAGE_ID = 'seedPage00000001';
export const TEST_SEED_STROKE_ID = 'seedStroke000001';

/**
 * Deterministic test-only `SeedBundle` fixture (`src/test/data/seedFixture.ts`, B2 §2 & §Tests).
 * Shipped code contains zero placeholder Welcome content.
 */
export function createTestSeedBundle(seedId = TEST_SEED_ID): SeedBundle {
  const clock = createFakeClock(1_700_000_000_000, 0);
  const hlc = createHlc({ clock, initial: { ms: 1_700_000_000_000, counter: 0 } });
  const origins = createOriginRegistry();
  let seq = 1;
  const ids = createIdFactory((buf) => {
    for (let i = 0; i < buf.length; i++) {
      buf[i] = (seq + i * 17) & 0xff;
    }
    seq += 1;
  });

  const ctx: ModelContext = {
    origins,
    hlc,
    clock,
    ids,
    deviceId: 'seedBuilderDev01',
    isReadOnly: () => false,
  };

  return buildSeedBundle({
    id: seedId,
    clientId: TEST_SEED_CLIENT_ID,
    populate(openDoc) {
      const libDoc = openDoc('lib');
      const lib = libraryOf(libDoc, ctx);
      lib.notebooks.create(
        {
          id: TEST_SEED_NOTEBOOK_ID,
          title: 'Seeded Fixture Notebook',
          pageCount: 1,
        },
        SEED_ORIGIN,
      );

      const nbDoc = openDoc(notebookDocId(TEST_SEED_NOTEBOOK_ID));
      const nb = notebookOf(nbDoc, ctx);
      nb.ensureMeta({ notebookId: TEST_SEED_NOTEBOOK_ID }, SEED_ORIGIN);
      nb.pages.create({ id: TEST_SEED_PAGE_ID }, SEED_ORIGIN);

      const pgDoc = openDoc(pageDocId(TEST_SEED_PAGE_ID));
      const pg = pageOf(pgDoc, ctx);
      pg.ensureMeta(
        { pageId: TEST_SEED_PAGE_ID, notebookId: TEST_SEED_NOTEBOOK_ID },
        SEED_ORIGIN,
      );
      pg.setStroke(TEST_SEED_STROKE_ID, new Uint8Array([1, 1, 0, 0, 1, 2, 3, 4]), SEED_ORIGIN);
    },
  });
}
