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
/** A keyboard nudge group closes after this long without a key repeat. */
export const NUDGE_GROUP_IDLE_MS = 1000;
/** Pen quick widths in pt; the selection's width Stepper steps by index over these (ruling 5). */
export const QUICK_WIDTHS_PT: readonly number[] = [1, 2, 4];
/** A contact that moves less than this (pt) is a tap; the input layer's pan slop. */
export const PAN_SLOP_PT: number = INPUT_CONFIG.panSlopPt.value;
