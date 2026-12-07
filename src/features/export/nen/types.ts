import type { DocId, NotebookEntry } from '@/model';

export interface NenDocInput {
  readonly docId: DocId;
  readonly state: Uint8Array;
}

export interface NenBlobInput {
  readonly sha256: string;
  readonly mime: string;
  readonly data: Blob | Uint8Array;
}

export type NenOmittedEntry =
  | {
      readonly kind: 'doc';
      readonly docId: DocId;
      readonly reason: 'timeout' | 'missing' | 'error';
    }
  | {
      readonly kind: 'blob';
      readonly sha256: string;
      readonly reason: 'timeout' | 'missing' | 'error';
    };

export interface NenManifestDoc {
  readonly docId: DocId;
  readonly sha256: string;
  readonly bytes: number;
}

export interface NenManifestBlob {
  readonly sha256: string;
  readonly mime: string;
  readonly bytes: number;
}

export interface NenManifest {
  readonly format: 'nen';
  readonly version: 1;
  readonly appVersion: string;
  readonly exportedAt: number;
  readonly entry: NotebookEntry;
  readonly docs: readonly NenManifestDoc[];
  readonly blobs: readonly NenManifestBlob[];
  readonly totalBytes: number;
  readonly omitted: readonly NenOmittedEntry[];
}

export interface WriteNenInput {
  readonly entry: NotebookEntry;
  readonly docs: readonly NenDocInput[];
  readonly blobs: readonly NenBlobInput[];
  readonly appVersion: string;
  readonly exportedAt: number;
  readonly omitted?: readonly NenOmittedEntry[];
}

export type WriteNenFn = (input: WriteNenInput) => Promise<Blob>;
