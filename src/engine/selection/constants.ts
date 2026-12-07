/** Selection constants. Every value is provisional; Q1 tunes them. */
import { INPUT_CONFIG } from '../input/config';

/** Rotate handle snaps to 0/90/180/270 within this many degrees; provisional; Q1 tunes. */
export const ROTATE_SNAP_DEG: number = INPUT_CONFIG.angleLockToleranceDeg.value;
/** Paste and Duplicate offset in pt; provisional; Q1 tunes. */
export const PASTE_OFFSET_PT = 16;
/** Size Stepper step in percent; provisional; Q1 tunes. */
export const SIZE_STEP_PCT = 10;
/** Tap hit tolerance in pt for items and strokes. */
export const TAP_TOLERANCE_PT = 8;
/** Arrow nudge distances in pt. */
export const NUDGE_PT = 1;
export const NUDGE_FAR_PT = 10;
