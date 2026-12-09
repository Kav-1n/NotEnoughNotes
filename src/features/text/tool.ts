/** The `text` tool (J10): a pen or mouse tap inserts or edits; drags do nothing; no stroke. */
import type { CancelReason, Tool, ToolContext, ToolPointer } from '@/engine/types';
import { textControllerOf } from './state';
import { PAN_SLOP_PT } from './controller';

export const TEXT_TOOL_ID = 'text';

export function createTextTool(ctx: ToolContext): Tool {
  let down: { id: number; x: number; y: number; suppress: boolean } | null = null;
  const controller = () => textControllerOf(ctx.engine);
  return {
    onPointerDown(p: ToolPointer): void {
      down = {
        id: p.pointerId,
        x: p.client.x,
        y: p.client.y,
        suppress: controller()?.consumeEndedEdit() ?? false,
      };
    },
    onPointerMove(p: ToolPointer): void {
      if (
        down?.id === p.pointerId &&
        Math.hypot(p.client.x - down.x, p.client.y - down.y) > PAN_SLOP_PT
      ) {
        down = null;
      }
    },
    onPointerUp(p: ToolPointer): void {
      const d = down;
      down = null;
      if (d?.id !== p.pointerId || d.suppress || p.pointerType === 'touch') return;
      void controller()?.insertAt(p.client);
    },
    onPointerCancel(_p: ToolPointer, _reason: CancelReason): void {
      down = null;
    },
    cursor: () => ({ css: 'text' }),
    deactivate(): void {
      down = null;
      controller()?.clearEndedEdit();
    },
  };
}
