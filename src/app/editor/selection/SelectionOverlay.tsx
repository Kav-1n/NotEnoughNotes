/** The `editor.overlay` fill: the transform layer and the selection action bar (B3s items 4 and 7). */
import type { JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { SelectionActionBar } from './SelectionActionBar';
import { CanvasContextMenu } from './CanvasContextMenu';
import { TransformOverlay } from './TransformOverlay';

export function SelectionOverlay({ engine, widthClass }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <>
      <TransformOverlay engine={engine} />
      <SelectionActionBar engine={engine} widthClass={widthClass} />
      <CanvasContextMenu />
    </>
  );
}
