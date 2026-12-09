/**
 * Editor-only recognition UI chunk (`loadRecognitionUi()`): the Convert to Text sheet. It uses editor strings, so it
 * registers the editor catalogues itself (P1 guard: a lazy chunk with editor keys must import `registerEditor`). The
 * Settings card is not here: it loads through `bindRecognitionCard` with core strings only.
 */
import '@/ui/strings/registerEditor';

export { ConvertSheet, type ConvertSheetProps } from './ConvertSheet';
