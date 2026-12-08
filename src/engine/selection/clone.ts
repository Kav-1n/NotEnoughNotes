/** The one record clone shared by paste, duplicate and Move to page (B3s-fix ruling 17). */
import type { CreateItemInput, ItemRecord } from '@/model';

/** Record fields that are bookkeeping of the stored item, not creation input. */
const NOT_INPUT = new Set(['id', 'createdAt', 'edits', 'deleted', 'unknownFields', 'content']);

/**
 * A `CreateItemInput` carrying every field of `record` except `id` and `createdAt` (the writer assigns both), the
 * item's CRDT bookkeeping and an integrated rich-text `content` (a kind's `prepareClone` and `payload` carry that).
 * Unknown fields travel as `extra`. No kind is special-cased.
 */
export function cloneRecordInput(record: ItemRecord): CreateItemInput {
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!NOT_INPUT.has(key)) {
      input[key] = value;
    }
  }
  if (record.unknownFields !== undefined && Object.keys(record.unknownFields).length > 0) {
    input.extra = { ...record.unknownFields };
  }
  return input as unknown as CreateItemInput;
}
