/** TipTap schema for the live box; must match `table.ts` exactly (the property tests prove it). */
import { Extension, type AnyExtension } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import StarterKit from '@tiptap/starter-kit';
import { resolveInkColor } from '@/ink/color';
import { isSafeLinkHref } from '../link';

const HEX = /^#[0-9a-fA-F]{6}$/;

function colorAttr(
  role: 'pen' | 'highlighter',
  light: string,
  dark: string,
): {
  default: null;
  parseHTML: (el: HTMLElement) => string | null;
  renderHTML: (attrs: Record<string, unknown>) => Record<string, string>;
} {
  return {
    default: null,
    parseHTML: (el) => {
      const v = el.getAttribute('data-color');
      return v !== null && HEX.test(v) ? v : null;
    },
    renderHTML: (attrs) => {
      const hex = attrs.color;
      if (typeof hex !== 'string' || !HEX.test(hex)) return {};
      return {
        'data-color': hex,
        style: `${light}:${resolveInkColor(hex, 'light', role)};${dark}:${resolveInkColor(hex, 'dark', role)}`,
      };
    },
  };
}

const NenTextStyle = TextStyle.extend({
  addAttributes() {
    return { color: colorAttr('pen', '--nen-text-light', '--nen-text-dark') };
  },
});

const NenHighlight = Highlight.extend({
  addAttributes() {
    return { color: colorAttr('highlighter', '--nen-hl-light', '--nen-hl-dark') };
  },
});

export function textExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      undoRedo: false,
      horizontalRule: false,
      trailingNode: false,
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ['http', 'https', 'mailto'],
        isAllowedUri: (url: string) => isSafeLinkHref(url),
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    NenTextStyle,
    NenHighlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['paragraph', 'heading'] }),
  ];
}

/** Escape always exits (J12 chain); the controller decides what that means. */
export function escapeExtension(onEscape: () => void): Extension {
  return Extension.create({
    name: 'nenEscape',
    addKeyboardShortcuts() {
      return {
        Escape: () => {
          onEscape();
          return true;
        },
      };
    },
  });
}

/**
 * Tab (item 7): inside a list the list kit indents and outdents (and Tab never leaves the box); elsewhere Tab
 * moves focus to the format bar. Lower priority than the list kit, so its handlers run first.
 */
export function tabExtension(onTabOut: () => void): Extension {
  const inList = (editor: { isActive(name: string): boolean }): boolean =>
    editor.isActive('bulletList') || editor.isActive('orderedList') || editor.isActive('taskList');
  return Extension.create({
    name: 'nenTab',
    priority: 50,
    addKeyboardShortcuts() {
      return {
        Tab: ({ editor }) => {
          if (!inList(editor)) onTabOut();
          return true;
        },
        'Shift-Tab': ({ editor }) => inList(editor),
      };
    },
  });
}
