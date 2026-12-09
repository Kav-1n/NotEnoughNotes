/** The lazy live editor (ADR-0005 §1, §4): TipTap over the item's `Y.XmlFragment`, no yUndoPlugin. */
import { Editor, Extension } from '@tiptap/core';
import { ySyncPlugin, ySyncPluginKey } from '@tiptap/y-tiptap';
import type * as Y from 'yjs';
import type { Point } from '@/lib/pure/geometry';
import type { BlockStyle, ListKind, LiveEditor, LiveEditorCallbacks, TextCommand } from '../types';
import { escapeExtension, tabExtension, textExtensions } from './schema';

export { ySyncPluginKey };

export interface LiveEditorOptions {
  readonly element: HTMLElement;
  readonly fragment: Y.XmlFragment;
  readonly callbacks: LiveEditorCallbacks;
  readonly editable: boolean;
  readonly label: string;
  readonly caretAt?: Point;
}

function ySyncExtension(fragment: Y.XmlFragment, onInvalid: () => void): Extension {
  return Extension.create({
    name: 'nenYSync',
    addProseMirrorPlugins() {
      // The option is mandatory (T16): without it y-tiptap deletes content that does not fit the schema.
      return [ySyncPlugin(fragment, { onInvalidContent: onInvalid })];
    },
  });
}

function blockOf(editor: Editor): BlockStyle {
  for (const level of [1, 2, 3] as const)
    if (editor.isActive('heading', { level }))
      return level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
  if (editor.isActive('paragraph')) return 'paragraph';
  return 'other';
}

function listOf(editor: Editor): ListKind {
  if (editor.isActive('taskList')) return 'task';
  if (editor.isActive('bulletList')) return 'bullet';
  if (editor.isActive('orderedList')) return 'ordered';
  return null;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * A `<base>` start tag in any case. It matches a little more than the HTML tokenizer would (any `\s`, not only its four
 * whitespace characters), and a tag it catches is never schema content.
 */
const BASE_START_TAG = /<base(?=[\s/>])[^>]*>/gi;

/**
 * Pasted or dropped HTML with every `<base>` start tag turned into an empty `<!>` comment (S1-F5). ProseMirror parses
 * clipboard HTML in a detached document that shares the window's policy, so a `<base href>` there fires `base-uri
 * 'none'`: blocked, but reported. One pass suffices, as the comment cannot join the text around it into a new tag
 * (`<ba<base>se href=…>` becomes `<ba<!>se href=…>`, a start tag named `ba<!`), and it never ends an HTML comment.
 */
export function withoutBaseElements(html: string): string {
  return html.replace(BASE_START_TAG, '<!>');
}

/**
 * The colour of the active `textStyle` mark, or `null` when the selection carries none. Only `#RRGGBB` passes, the
 * same rule the schema renders by: a synced or imported document can carry any string as the mark's colour, and the
 * format bar paints this value as a CSS `background` (S1-F2).
 */
function markColorOf(editor: Editor): string | null {
  const color: unknown = editor.getAttributes('textStyle').color;
  return typeof color === 'string' && HEX.test(color) ? color : null;
}

export function createLiveEditor(o: LiveEditorOptions): LiveEditor {
  const cb = o.callbacks;
  let composing = false;
  const editor = new Editor({
    element: o.element,
    extensions: [
      ...textExtensions(),
      ySyncExtension(o.fragment, cb.invalid),
      escapeExtension(cb.escape),
      tabExtension(cb.tabOut),
    ],
    editable: o.editable,
    injectCSS: false,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': o.label },
      transformPastedHTML: withoutBaseElements,
      handleScrollToSelection(view) {
        const c = view.coordsAtPos(view.state.selection.head);
        cb.reveal({ x: c.left, y: c.top, w: 1, h: Math.max(1, c.bottom - c.top) });
        return true;
      },
      handleDOMEvents: {
        beforeinput(_view, event) {
          const type = event.inputType;
          if (type === 'historyUndo' || type === 'historyRedo') {
            event.preventDefault();
            if (type === 'historyUndo') cb.undo();
            else cb.redo();
            return true;
          }
          return false;
        },
        compositionstart() {
          composing = true;
          cb.composing(true);
          return false;
        },
        compositionend() {
          composing = false;
          cb.composing(false);
          return false;
        },
        focusout() {
          cb.blur();
          return false;
        },
      },
    },
  });
  const publish = (): void => {
    cb.state({
      marks: {
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        underline: editor.isActive('underline'),
        strike: editor.isActive('strike'),
      },
      block: blockOf(editor),
      list: listOf(editor),
      markColor: markColorOf(editor),
    });
  };
  editor.on('transaction', ({ transaction }) => {
    if (transaction.docChanged && !transaction.getMeta(ySyncPluginKey)) cb.localEdit();
  });
  editor.on('selectionUpdate', publish);
  editor.on('transaction', publish);
  publish();
  return {
    focus(at) {
      if (at) {
        const hit = editor.view.posAtCoords({ left: at.x, top: at.y });
        if (hit) editor.chain().setTextSelection(hit.pos).focus().run();
        else editor.commands.focus('end');
      } else editor.commands.focus('end');
    },
    isComposing: () => composing,
    restoreFocus() {
      editor.commands.focus();
    },
    setEditable: (editable) => {
      editor.setEditable(editable);
    },
    run(command: TextCommand) {
      const chain = editor.chain().focus();
      switch (command.type) {
        case 'bold':
          chain.toggleBold().run();
          break;
        case 'italic':
          chain.toggleItalic().run();
          break;
        case 'underline':
          chain.toggleUnderline().run();
          break;
        case 'strike':
          chain.toggleStrike().run();
          break;
        case 'blockStyle':
          if (command.block === 'paragraph') chain.setParagraph().run();
          else chain.setHeading({ level: Number(command.block[1]) as 1 | 2 | 3 }).run();
          break;
        case 'list':
          if (command.kind === 'bullet') chain.toggleBulletList().run();
          else if (command.kind === 'ordered') chain.toggleOrderedList().run();
          else chain.toggleTaskList().run();
          break;
        case 'color':
          chain.setMark('textStyle', { color: command.color }).run();
          break;
      }
    },
    destroy() {
      editor.destroy();
    },
  };
}
