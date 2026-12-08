import { createTextKind } from './kind';
import { createTextExtension } from './extension';
import { setTextDeps } from './loader';
import { createTextTool, TEXT_TOOL_ID } from './tool';
import type { TextDeps } from './types';

/** Composition step 4 (ARCH §6.7): registers the kind, the tool and the extension; returns the uninstall. */
export function install(deps: TextDeps): () => void {
  setTextDeps(deps);
  const offs = [
    deps.items.register(createTextKind()),
    deps.tools.register(TEXT_TOOL_ID, createTextTool),
    deps.extensions.register('text', createTextExtension(deps)),
  ];
  return () => {
    for (const off of offs.reverse()) off();
    setTextDeps(null);
  };
}

export { textStateOf, textControllerOf } from './state';
export { loadTextEditor, loadTextUi } from './loader';
export { buildTextContent, type TextDocJSON } from './content';
export { isSafeLinkHref, openSafeLink } from './link';
export { measureText, type MeasuredTextRun } from './measure';
export { fontFileKey } from './fonts';
export { parseTextStyle, parseTextDefaults, type TextBoxStyle, type NoteFace } from './style';
export type { TextSnapshot } from './types';
