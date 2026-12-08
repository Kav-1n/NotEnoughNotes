/**
 * The `editor.overlay` fill for B3s. One fill hosts three B3s deliverables (B3s-fix ruling 12):
 * - item 4, the transform UI (`TransformOverlay`: box, handles, rotate pill, degree badge, shape nodes, preview);
 * - item 7, the floating selection action bar (`SelectionActionBar`, with its palette row, More menu and page picker);
 * - item 11, the canvas context menu and the `menu.context` action it registers while mounted (`CanvasContextMenu`).
 */
import type { JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { CanvasContextMenu } from './CanvasContextMenu';
import { SelectionActionBar } from './SelectionActionBar';
import { TransformOverlay } from './TransformOverlay';

export function SelectionOverlay({
  engine,
  widthClass,
  hand,
}: SlotMap['editor.overlay']): JSX.Element {
  return (
    <>
      <TransformOverlay engine={engine} />
      <SelectionActionBar engine={engine} widthClass={widthClass} hand={hand} />
      <CanvasContextMenu hand={hand} />
    </>
  );
}
