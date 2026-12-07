/**
 * Item ordering shared by tiles, `renderPageToCanvas` and the DOM item hosts: live items sorted by their fractional
 * `z` key (then id), split by the layer their registered kind draws on. Items whose kind is not registered are kept
 * in the document but never drawn (they may belong to a newer app version).
 */
import type { ItemRecord } from '@/model';
import type { ItemKind, ItemKindRegistry } from '../types';
import type { CanvasItem } from './tileRenderer';

function compareItems(a: ItemRecord, b: ItemRecord): number {
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Live (not deleted) items in z-order, bottom first. */
export function liveItemsInZOrder(items: readonly ItemRecord[]): ItemRecord[] {
  return items.filter((i) => i.deleted === undefined).sort(compareItems);
}

export interface LayeredItems {
  readonly canvas: readonly CanvasItem[];
  readonly dom: readonly { readonly item: ItemRecord; readonly kind: ItemKind }[];
}

/** Splits live items by layer, each in z-order. */
export function layerItems(
  items: readonly ItemRecord[],
  registry: Pick<ItemKindRegistry, 'get'>,
): LayeredItems {
  const canvas: CanvasItem[] = [];
  const dom: { item: ItemRecord; kind: ItemKind }[] = [];
  for (const item of liveItemsInZOrder(items)) {
    const kind = registry.get(item.kind);
    if (kind === undefined) continue;
    if (kind.layer === 'canvas') canvas.push({ item, kind });
    else dom.push({ item, kind });
  }
  return { canvas, dom };
}
