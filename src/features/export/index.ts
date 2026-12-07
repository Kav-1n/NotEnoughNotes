import type {
  NenBlobInput,
  NenDocInput,
  NenManifest,
  NenManifestBlob,
  NenManifestDoc,
  NenOmittedEntry,
  WriteNenFn,
  WriteNenInput,
} from './nen/types';

export type {
  NenBlobInput,
  NenDocInput,
  NenManifest,
  NenManifestBlob,
  NenManifestDoc,
  NenOmittedEntry,
  WriteNenFn,
  WriteNenInput,
};

/**
 * Lazily loads the `.nen` archive writer so `fflate` stays out of the initial Library JS chunk
 * (`<= 200 KB` gzip, ADR-0003 §10, B2w §6). Extended by B7 in wave 3b.
 */
export async function loadNenWriter(): Promise<WriteNenFn> {
  const { writeNen } = await import('./nen/writer');
  return writeNen;
}
