/**
 * The content table (ADR-0005 §4): every node and mark B5 knows, their attributes and nesting. Yjs only; the
 * static renderer and `checkFragment` read it, and the TipTap schema (`editor/schema.ts`) must match it.
 */
import * as Y from 'yjs';

export type BlockName =
  'paragraph' | 'heading' | 'codeBlock' | 'blockquote' | 'bulletList' | 'orderedList' | 'taskList';
export type ElementName = BlockName | 'listItem' | 'taskItem' | 'hardBreak';

export const BLOCKS: readonly BlockName[] = [
  'paragraph',
  'heading',
  'codeBlock',
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
];

/** Attribute names each element may carry (null attributes are never stored by y-tiptap). */
export const ELEMENT_ATTRS: Readonly<Record<ElementName, readonly string[]>> = {
  paragraph: ['textAlign'],
  heading: ['level', 'textAlign'],
  codeBlock: ['language'],
  blockquote: [],
  bulletList: [],
  orderedList: ['start', 'type'],
  listItem: [],
  taskList: [],
  taskItem: ['checked'],
  hardBreak: [],
};

type Child = 'text' | ElementName;
const INLINE: readonly Child[] = ['text', 'hardBreak'];
const BLOCK_CHILDREN: readonly Child[] = [...BLOCKS];

export const ELEMENT_CHILDREN: Readonly<Record<ElementName, readonly Child[]>> = {
  paragraph: INLINE,
  heading: INLINE,
  codeBlock: ['text'],
  blockquote: BLOCK_CHILDREN,
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  taskList: ['taskItem'],
  listItem: BLOCK_CHILDREN,
  taskItem: BLOCK_CHILDREN,
  hardBreak: [],
};

/** Mark names in schema rank order (outer to inner); the property test pins this to the TipTap schema. */
export const MARK_ORDER = [
  'link',
  'textStyle',
  'bold',
  'code',
  'italic',
  'strike',
  'underline',
  'highlight',
] as const;
export type MarkName = (typeof MARK_ORDER)[number];

export const MARK_ATTRS: Readonly<Record<MarkName, readonly string[]>> = {
  bold: [],
  code: [],
  italic: [],
  strike: [],
  underline: [],
  link: ['href', 'target', 'rel', 'class', 'title'],
  highlight: ['color'],
  textStyle: ['color'],
};

export const ALIGNS = ['left', 'center', 'right', 'justify'] as const;

export function isElementName(n: string): n is ElementName {
  return Object.prototype.hasOwnProperty.call(ELEMENT_ATTRS, n);
}

export function isMarkName(n: string): n is MarkName {
  return (MARK_ORDER as readonly string[]).includes(n);
}

/** y-tiptap suffixes overlapping marks of one type with `--<8 chars>`; the plain name is the mark. */
export function markNameOf(attr: string): string {
  return attr.replace(/--[a-zA-Z0-9+/=]{8}$/, '');
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface MarkRun {
  readonly name: string;
  readonly attrs: Record<string, unknown>;
}

export interface TextSegment {
  readonly text: string;
  readonly marks: readonly MarkRun[];
}

/** Reads an XmlText's delta as segments with marks sorted by schema rank. `null`: contains embeds. */
export function segmentsOf(text: Y.XmlText): TextSegment[] | null {
  const out: TextSegment[] = [];
  for (const op of text.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]) {
    if (typeof op.insert !== 'string') return null;
    const marks: MarkRun[] = [];
    for (const [key, value] of Object.entries(op.attributes ?? {})) {
      if (value === null || value === undefined) continue;
      marks.push({ name: markNameOf(key), attrs: isRecord(value) ? value : {} });
    }
    marks.sort((a, b) => rank(a.name) - rank(b.name));
    out.push({ text: op.insert, marks });
  }
  return out;
}

function rank(name: string): number {
  const i = (MARK_ORDER as readonly string[]).indexOf(name);
  return i < 0 ? MARK_ORDER.length : i;
}

function childName(node: unknown): Child | null {
  if (node instanceof Y.XmlText) return 'text';
  if (node instanceof Y.XmlElement && isElementName(node.nodeName)) return node.nodeName;
  return null;
}

function checkParent(parent: ElementName | 'doc', children: readonly unknown[]): boolean {
  const allowed = parent === 'doc' ? BLOCK_CHILDREN : ELEMENT_CHILDREN[parent];
  for (const node of children) {
    const name = childName(node);
    if (name === null || !allowed.includes(name)) return false;
    if (node instanceof Y.XmlText) {
      const segs = segmentsOf(node);
      if (segs === null) return false;
      for (const seg of segs) {
        if (parent === 'codeBlock' && seg.marks.length > 0) return false;
        for (const mark of seg.marks) {
          if (!isMarkName(mark.name)) return false;
          const known = MARK_ATTRS[mark.name];
          if (Object.keys(mark.attrs).some((k) => !known.includes(k))) return false;
        }
      }
    } else if (node instanceof Y.XmlElement && isElementName(node.nodeName)) {
      const known = ELEMENT_ATTRS[node.nodeName];
      if (Object.keys(node.getAttributes()).some((k) => !known.includes(k))) return false;
      if (!checkParent(node.nodeName, node.toArray())) return false;
    }
  }
  return true;
}

/** `locked` when anything lies outside the table (a newer app wrote it): the box stays static only. */
export function checkFragment(fragment: Y.XmlFragment): 'ok' | 'locked' {
  return checkParent('doc', fragment.toArray()) ? 'ok' : 'locked';
}
