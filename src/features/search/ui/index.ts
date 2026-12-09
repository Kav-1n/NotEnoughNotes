/**
 * Editor-only search UI chunk (`loadSearchUi()`): the find bar. It uses editor strings, so it registers the editor
 * catalogues itself (P1 guard: a lazy chunk with editor keys must import `registerEditor`).
 */
import '@/ui/strings/registerEditor';

export { FindBar, type FindBarProps } from './FindBar';
