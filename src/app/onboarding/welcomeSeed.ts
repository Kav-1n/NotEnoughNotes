import '@/ui/strings/registerEditor';
import { createHlc, createOriginRegistry, SEED_ORIGIN, type ModelContext } from '@/model';
import {
  buildSeedBundle,
  WELCOME_NOTEBOOK_ID,
  WELCOME_SEED_CLIENT_ID,
  WELCOME_SEED_ID,
  type SeedBundle,
} from '@/model/seed';
import { populateWelcomeNotebook } from './welcomeContent';
import { WELCOME_PAGE_IDS, WELCOME_SEED_CREATED_AT } from './welcomeLayout';

const FIXED_CLOCK = {
  now: () => WELCOME_SEED_CREATED_AT.ms,
  monotonicNow: () => 0,
};

function createSeedIds(): { newId(): string } {
  let seq = 1;
  return {
    newId(): string {
      return `WelcomeSeedId${String(seq++).padStart(3, '0')}`;
    },
  };
}

/**
 * Deterministic Welcome notebook seed loader (B13 §10.1, R1, R2, R15).
 * Produces byte-identical V2 updates on every call using fixed ids and `WELCOME_SEED_CLIENT_ID`.
 */
export function buildWelcomeSeedBundle(): SeedBundle {
  const origins = createOriginRegistry();
  const hlc = createHlc({
    clock: FIXED_CLOCK,
    initial: WELCOME_SEED_CREATED_AT,
  });
  const model: ModelContext = {
    origins,
    hlc,
    clock: FIXED_CLOCK,
    ids: createSeedIds(),
    deviceId: WELCOME_SEED_CREATED_AT.node,
    isReadOnly: () => false,
  };

  return buildSeedBundle({
    id: WELCOME_SEED_ID,
    clientId: WELCOME_SEED_CLIENT_ID,
    populate: (openDoc) => {
      populateWelcomeNotebook({
        notebookId: WELCOME_NOTEBOOK_ID,
        pageIds: WELCOME_PAGE_IDS,
        model,
        origin: SEED_ORIGIN,
        openDoc: (docId) => openDoc(docId),
        createdAt: WELCOME_SEED_CREATED_AT,
      });
    },
  });
}

export default async function loadSeed(): Promise<SeedBundle> {
  return Promise.resolve(buildWelcomeSeedBundle());
}
