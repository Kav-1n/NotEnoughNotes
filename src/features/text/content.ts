/** `buildTextContent`: a prelim `Y.XmlFragment` built from the table, for B10 and B13 (and the property tests). */
import * as Y from 'yjs';
import { isElementName, isMarkName, isRecord } from './table';

export interface TextDocMark {
  readonly type: string;
  readonly attrs?: Record<string, unknown>;
}
export interface TextDocNode {
  readonly type: string;
  readonly attrs?: Record<string, unknown>;
  readonly content?: readonly TextDocNode[];
  readonly text?: string;
  readonly marks?: readonly TextDocMark[];
}
export interface TextDocJSON {
  readonly type: 'doc';
  readonly content?: readonly TextDocNode[];
}

function setAttrs(node: Y.XmlElement, attrs: Record<string, unknown> | undefined): void {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) node.setAttribute(k, v as string);
  }
}

function fill(parent: Y.XmlElement | Y.XmlFragment, nodes: readonly TextDocNode[]): void {
  let run: { text: Y.XmlText; length: number } | null = null;
  const children: (Y.XmlElement | Y.XmlText)[] = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      const text = n.text ?? '';
      if (text === '') continue;
      if (run === null) {
        run = { text: new Y.XmlText(), length: 0 };
        children.push(run.text);
      }
      const attrs: Record<string, unknown> = {};
      for (const mark of n.marks ?? []) {
        if (isMarkName(mark.type)) attrs[mark.type] = isRecord(mark.attrs) ? { ...mark.attrs } : {};
      }
      run.text.insert(run.length, text, Object.keys(attrs).length > 0 ? attrs : undefined);
      run.length += text.length;
    } else if (isElementName(n.type)) {
      run = null;
      const element = new Y.XmlElement(n.type);
      setAttrs(element, n.attrs);
      if (n.content) fill(element, n.content);
      children.push(element);
    }
  }
  if (children.length > 0) parent.insert(0, children);
}

function fromString(input: string): TextDocNode[] {
  return input.split(/\r\n|\r|\n/).map((line) => ({
    type: 'paragraph',
    content: line === '' ? [] : [{ type: 'text', text: line }],
  }));
}

export function buildTextContent(input: string | TextDocJSON): Y.XmlFragment {
  const fragment = new Y.XmlFragment();
  fill(fragment, typeof input === 'string' ? fromString(input) : (input.content ?? []));
  return fragment;
}
