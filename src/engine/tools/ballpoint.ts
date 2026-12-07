/**
 * Built-in ballpoint moved from `src/engine/builtin/ballpoint.ts` (B3 named exception B3-15).
 * Shares the pen core in `pen.ts` so wet ink, committed ink and draw-and-hold never drift (E1).
 */
import { TOOL } from '@/ink';
import type { ToolFactory } from '../types';
import {
  BALLPOINT_DEFAULT_STYLE,
  BALLPOINT_ID,
  audioAtPenDown,
  createPenTool,
  splitForStorage,
} from './pen';

export { BALLPOINT_DEFAULT_STYLE, BALLPOINT_ID, audioAtPenDown, splitForStorage };
export const createBallpoint: ToolFactory = createPenTool(BALLPOINT_ID, TOOL.ballpoint);
