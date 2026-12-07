import type * as Y from 'yjs';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { DocId } from './docId';
import type { Hlc } from './hlc';
import type { OriginRegistry } from './origins';

/**
 * Shared model context and provider contracts (ARCHITECTURE §6.2 as amended for B2).
 */

export interface DocProvider {
  open(id: DocId): Promise<Y.Doc>;
  retain(id: DocId): void;
  release(id: DocId): void;
  isReadOnly(id: DocId): boolean;
}

export interface ModelContext {
  readonly origins: OriginRegistry;
  readonly hlc: Hlc;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly deviceId: string;
  isReadOnly(id: DocId): boolean;
}

export interface IdDiff {
  readonly added: readonly string[];
  readonly updated: readonly string[];
  readonly removed: readonly string[];
}

export class ReadOnlyDocError extends Error {
  readonly docId: DocId;

  constructor(docId: DocId) {
    super(`Document "${docId}" is read-only and cannot be modified.`);
    this.name = 'ReadOnlyDocError';
    this.docId = docId;
  }
}

export class FolderCycleError extends Error {
  readonly folderId: string;
  readonly targetParentId: string;

  constructor(folderId: string, targetParentId: string) {
    super(
      `Cannot move folder "${folderId}" into "${targetParentId}" because it would create a cycle.`,
    );
    this.name = 'FolderCycleError';
    this.folderId = folderId;
    this.targetParentId = targetParentId;
  }
}

export function assertWritable(ctx: ModelContext, docId: DocId): void {
  if (ctx.isReadOnly(docId)) {
    throw new ReadOnlyDocError(docId);
  }
}
