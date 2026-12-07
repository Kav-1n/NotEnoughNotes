import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { dockRowFor, HORIZONTAL_ROWS, overflowFor, TOOLBAR_GEOMETRY, VERTICAL_ROWS } from './index';
import type { HorizontalToolbarRow, ToolbarItem, ToolbarSlotId, VerticalToolbarRow } from './types';

interface RawToolbarRowsJson {
  geometry: Record<string, number>;
  horizontalRows: HorizontalToolbarRow[];
  verticalRows: VerticalToolbarRow[];
}

const ALL_SLOTS: readonly ToolbarSlotId[] = [
  'back',
  'pen',
  'highlighter',
  'eraser',
  'lasso',
  'shapes',
  'text',
  'image',
  'previousTool',
  'preset1',
  'preset2',
  'preset3',
  'preset4',
  'undo',
  'redo',
  'record',
  'addPage',
  'pageNavigator',
  'share',
  'focus',
  'more',
];

function makeFullItems(): ToolbarItem[] {
  return ALL_SLOTS.map((slot) => ({
    id: `act.${slot}`,
    slot,
    label: slot,
    icon: 'pencil',
  }));
}

function loadSpecJson(): RawToolbarRowsJson {
  const fs = getNodeFs();
  const path = getNodePath();
  const raw = fs.readFileSync(
    path.join(getRepoRoot(), 'docs', 'design', 'toolbar-rows.json'),
    'utf8',
  );
  return JSON.parse(raw) as RawToolbarRowsJson;
}

describe('src/ui/toolbar — overflowFor & dockRowFor parity against docs/design/toolbar-rows.json', () => {
  it('ports geometry, all 18 horizontalRows, and all 7 verticalRows verbatim from toolbar-rows.json', () => {
    const spec = loadSpecJson();
    expect(TOOLBAR_GEOMETRY).toEqual(spec.geometry);
    expect(HORIZONTAL_ROWS).toEqual(spec.horizontalRows);
    expect(VERTICAL_ROWS).toEqual(spec.verticalRows);
  });

  it('matches every horizontal row at minWidth, mid, maxWidth, plus 319 and 1600', () => {
    const spec = loadSpecJson();
    const items = makeFullItems();

    // Below 320 -> first row
    expect(overflowFor(319, items).row.id).toBe(spec.horizontalRows[0]?.id);
    // Wide 1600 -> last row
    expect(overflowFor(1600, items).row.id).toBe(
      spec.horizontalRows[spec.horizontalRows.length - 1]?.id,
    );

    for (const expectedRow of spec.horizontalRows) {
      const maxW = expectedRow.maxWidth ?? expectedRow.minWidth + 100;
      const midW = Math.floor((expectedRow.minWidth + maxW) / 2);
      for (const w of [expectedRow.minWidth, midW, maxW]) {
        const res = overflowFor(w, items);
        expect(res.row.id).toBe(expectedRow.id);
        expect(res.leftTokens).toEqual(expectedRow.left);
        expect(res.centerTokens).toEqual(expectedRow.center);
        expect(res.rightTokens).toEqual(expectedRow.right);
        expect(res.bottomCorner).toEqual(expectedRow.bottomCorner);
        expect(res.moreItems.map((it) => it.slot)).toEqual(expectedRow.moreItems);
        expect(res.syncPresentation).toBe(expectedRow.syncPresentation);
        expect(res.syncLabelStyle).toBe(expectedRow.syncLabelStyle);
        expect(res.row.computedMinWidth).toBeLessThanOrEqual(w);
      }
    }
  });

  it('computes documentSyncPresentation per width (Amendment 4) and largeText override (D3 item 5)', () => {
    const items = makeFullItems();

    // Compact (< 507): null (More badge + More row instead)
    expect(overflowFor(320, items).documentSyncPresentation).toBeNull();
    expect(overflowFor(506, items).documentSyncPresentation).toBeNull();
    // Medium & early regular (507..911): icon
    expect(overflowFor(507, items).documentSyncPresentation).toBe('icon');
    expect(overflowFor(744, items).documentSyncPresentation).toBe('icon');
    expect(overflowFor(911, items).documentSyncPresentation).toBe('icon');
    // 912..1365: chipShort
    expect(overflowFor(912, items).documentSyncPresentation).toBe('chipShort');
    expect(overflowFor(1180, items).documentSyncPresentation).toBe('chipShort');
    expect(overflowFor(1365, items).documentSyncPresentation).toBe('chipShort');
    // >= 1366: chipFull
    expect(overflowFor(1366, items).documentSyncPresentation).toBe('chipFull');

    // largeText >= 150%: forces icon presentation and title in More at every width >= 912
    const large1180 = overflowFor(1180, items, { largeText: true });
    expect(large1180.documentSyncPresentation).toBe('icon');
    expect(large1180.showTitleInMore).toBe(true);
    expect(large1180.leftTokens).not.toContain('title');

    const large1366 = overflowFor(1366, items, { largeText: true });
    expect(large1366.documentSyncPresentation).toBe('icon');
    expect(large1366.showTitleInMore).toBe(true);
  });

  it('skips unsupplied items without altering row selection or leftSlotWidth (zero jitter)', () => {
    const full = makeFullItems();
    const partial = full.filter((it) => it.slot !== 'image' && it.slot !== 'preset3');

    const rFull = overflowFor(1180, full);
    const rPartial = overflowFor(1180, partial);
    expect(rPartial.row.id).toBe(rFull.row.id);
    expect(rPartial.leftSlotWidth).toBe(rFull.leftSlotWidth);
    expect(rPartial.center.some((e) => e.kind === 'item' && e.item.slot === 'image')).toBe(false);
    // Left slot width is strictly a pure function of viewport width & row
    expect(rFull.leftSlotWidth).toBeGreaterThan(0);
  });

  it('matches every vertical dock row in toolbar-rows.json', () => {
    const spec = loadSpecJson();
    const items = makeFullItems();

    expect(dockRowFor(300, items).row.id).toBe(spec.verticalRows[0]?.id);
    expect(dockRowFor(1024, items).row.id).toBe(
      spec.verticalRows[spec.verticalRows.length - 1]?.id,
    );

    for (const vrow of spec.verticalRows) {
      const maxH = vrow.maxHeight ?? vrow.minHeight + 100;
      const midH = Math.floor((vrow.minHeight + maxH) / 2);
      for (const h of [vrow.minHeight, midH, maxH]) {
        const res = dockRowFor(h, items);
        expect(res.row.id).toBe(vrow.id);
        expect(res.tokens).toEqual(vrow.items);
        expect(res.moreItems.map((it) => it.slot)).toEqual(vrow.moreItems);
        expect(res.hasUndoRedoGap).toBe(true);
      }
    }
  });
});
