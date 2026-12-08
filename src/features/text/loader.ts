/** Lazy chunks: the only eager-code doors to TipTap, y-tiptap and the editor-only React UI. */
import type { TextDeps } from './types';
import type * as UiModule from './ui';
import type * as LiveEditorModule from './editor/liveEditor';

type EditorModule = typeof LiveEditorModule;

let deps: TextDeps | null = null;
let registered = false;
let loading: Promise<EditorModule> | null = null;

export function setTextDeps(next: TextDeps | null): void {
  deps = next;
  if (next === null) {
    registered = false;
    loading = null;
  }
}

/** Loads the live editor once and registers its sync origin before any edit starts (A4x). */
export function loadTextEditor(): Promise<EditorModule> {
  loading ??= import('./editor/liveEditor').then((mod) => {
    if (!registered && deps) {
      deps.origins.registerText(mod.ySyncPluginKey);
      registered = true;
    }
    return mod;
  });
  return loading;
}

export function loadTextUi(): Promise<typeof UiModule> {
  return import('./ui');
}
