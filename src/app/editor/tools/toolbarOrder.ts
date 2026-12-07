/**
 * Pure toolbar tool-cluster reorder & hide helper (B3 item 12, B3-5).
 *
 * Permutes tool items ONLY within the tools cluster (`pen`, `highlighter`, `eraser`, `lasso`,
 * `shapes`, `text`, `image`) by reassigning their `slot` ids so `overflowFor` / `dockRowFor`
 * inside U1 `EditorChrome` keep exact slot counts and widths. Hidden tools are omitted from
 * `items` and returned as `MoreRowItem`s in group `'tools'`.
 */
import type { MoreRowItem, ToolbarItem, ToolbarSlotId } from '@/ui/toolbar';

export const TOOL_CLUSTER_SLOTS: readonly ToolbarSlotId[] = Object.freeze([
  'pen',
  'highlighter',
  'eraser',
  'lasso',
  'shapes',
  'text',
  'image',
]);

const TOOL_CLUSTER_SET = new Set<string>(TOOL_CLUSTER_SLOTS);

export interface ApplyToolbarOrderResult {
  readonly items: readonly ToolbarItem[];
  readonly hiddenMoreItems: readonly MoreRowItem[];
}

export function applyToolbarOrder(
  items: readonly ToolbarItem[],
  order: readonly string[],
  hidden: readonly string[],
): ApplyToolbarOrderResult {
  const hiddenSet = new Set(hidden);
  const nonTools: ToolbarItem[] = [];
  const presentTools = new Map<ToolbarSlotId, ToolbarItem>();

  for (const item of items) {
    if (TOOL_CLUSTER_SET.has(item.slot)) {
      presentTools.set(item.slot, item);
    } else {
      nonTools.push(item);
    }
  }

  // Canonical order of present tools, permuted by user `order`.
  const orderedSlots: ToolbarSlotId[] = [];
  for (const slot of order) {
    if (TOOL_CLUSTER_SET.has(slot) && presentTools.has(slot as ToolbarSlotId)) {
      orderedSlots.push(slot as ToolbarSlotId);
    }
  }
  for (const slot of TOOL_CLUSTER_SLOTS) {
    if (presentTools.has(slot) && !orderedSlots.includes(slot)) {
      orderedSlots.push(slot);
    }
  }

  const visibleItems: ToolbarItem[] = [];
  const hiddenMoreItems: MoreRowItem[] = [];
  for (const slot of orderedSlots) {
    const item = presentTools.get(slot);
    if (!item) continue;
    if (hiddenSet.has(slot)) {
      hiddenMoreItems.push({
        id: item.id,
        label: item.label,
        icon: item.icon,
        group: 'tools',
        ...(item.pressed !== undefined ? { pressed: item.pressed } : {}),
        ...(item.disabled !== undefined ? { disabled: item.disabled } : {}),
        ...(item.ariaKeyShortcuts !== undefined ? { ariaKeyShortcuts: item.ariaKeyShortcuts } : {}),
      });
    } else {
      visibleItems.push(item);
    }
  }

  // Reassign visible tool items onto the leading cluster slots so slot counts stay identical.
  const targetSlots = TOOL_CLUSTER_SLOTS.filter((s) => presentTools.has(s));
  const reassignedTools: ToolbarItem[] = visibleItems.map((item, idx) => ({
    ...item,
    slot: targetSlots[idx] ?? item.slot,
  }));

  return {
    items: [...nonTools, ...reassignedTools],
    hiddenMoreItems,
  };
}
