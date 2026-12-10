import { createLazyModule } from '@/lib/lazy';
import type * as IngestModule from './ingest';

const ingestMod = createLazyModule<typeof IngestModule>(
  () => import('./ingest'),
  (mod) =>
    typeof mod === 'object' &&
    mod !== null &&
    typeof (mod as { insertImageFiles?: unknown }).insertImageFiles === 'function',
);

export function peekImageIngest(): typeof IngestModule | null {
  return ingestMod.peek();
}

export function loadImageIngest(): Promise<typeof IngestModule | null> {
  return ingestMod.load();
}
