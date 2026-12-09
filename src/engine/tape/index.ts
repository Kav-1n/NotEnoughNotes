export {
  compareStrokeOrder,
  createTapeShieldSession,
  tapeShield,
  type OrderedStroke,
  type TapeShieldSession,
} from './shield';
export {
  pageHasTapeInState,
  setAllTapeRevealed,
  toCoveredColor,
  toggledTapeColor,
  toggleTapeOnPage,
  toRevealedColor,
  withTapeRevealed,
} from './toggle';
export { createTapeTool, TAPE_ID, TAPE_TAP_TOLERANCE_PT } from './tool';
export { createTapeExtension } from './extension';
