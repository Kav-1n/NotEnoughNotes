/**
 * Static renderer (ADR-0005 §4): walks a `Y.XmlFragment` through the content table with `createElement` and
 * `textContent` only (no HTML parsing, no ProseMirror). Unknown elements and marks degrade to a plain `div` or
 * `span` so no text vanishes.
 */
import * as Y from 'yjs';
import { resolveInkColor } from '@/ink/color';
import { ALIGNS, isElementName, isMarkName, segmentsOf, type MarkRun } from '../table';
import { isSafeLinkHref } from '../link';

const HEX = /^#[0-9a-fA-F]{6}$/;

function el(doc: Document, tag: string): HTMLElement {
  return doc.createElement(tag);
}

function colorVars(
  node: HTMLElement,
  hex: unknown,
  role: 'pen' | 'highlighter',
  light: string,
  dark: string,
): void {
  if (typeof hex !== 'string' || !HEX.test(hex)) return;
  node.dataset.color = hex;
  node.style.setProperty(light, resolveInkColor(hex, 'light', role));
  node.style.setProperty(dark, resolveInkColor(hex, 'dark', role));
}

function markElement(doc: Document, mark: MarkRun): HTMLElement {
  const a = mark.attrs;
  if (!isMarkName(mark.name)) return el(doc, 'span');
  switch (mark.name) {
    case 'bold':
      return el(doc, 'strong');
    case 'italic':
      return el(doc, 'em');
    case 'strike':
      return el(doc, 's');
    case 'underline':
      return el(doc, 'u');
    case 'code':
      return el(doc, 'code');
    case 'link': {
      if (!isSafeLinkHref(a.href)) return el(doc, 'span');
      const link = el(doc, 'a');
      link.setAttribute('href', a.href.trim());
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
      return link;
    }
    case 'highlight': {
      const m = el(doc, 'mark');
      colorVars(m, a.color, 'highlighter', '--nen-hl-light', '--nen-hl-dark');
      return m;
    }
    case 'textStyle': {
      const s = el(doc, 'span');
      colorVars(s, a.color, 'pen', '--nen-text-light', '--nen-text-dark');
      return s;
    }
  }
}

function sameMark(a: MarkRun, b: MarkRun): boolean {
  return a.name === b.name && JSON.stringify(a.attrs) === JSON.stringify(b.attrs);
}

function renderText(doc: Document, parent: HTMLElement, text: Y.XmlText): void {
  const segments = segmentsOf(text);
  if (segments === null) {
    parent.append(doc.createTextNode(String(text.toString())));
    return;
  }
  const open: { mark: MarkRun; node: HTMLElement }[] = [];
  for (const seg of segments) {
    let keep = 0;
    while (keep < open.length && keep < seg.marks.length) {
      const o = open[keep];
      const m = seg.marks[keep];
      if (!o || !m || !sameMark(o.mark, m)) break;
      keep += 1;
    }
    open.length = keep;
    let host: HTMLElement = (keep > 0 ? open[keep - 1]?.node : undefined) ?? parent;
    for (let i = keep; i < seg.marks.length; i += 1) {
      const mark = seg.marks[i];
      if (!mark) continue;
      const node = markElement(doc, mark);
      host.append(node);
      open.push({ mark, node });
      host = node;
    }
    host.append(doc.createTextNode(seg.text));
  }
}

function align(node: HTMLElement, value: unknown): void {
  if (typeof value === 'string' && (ALIGNS as readonly string[]).includes(value))
    node.style.textAlign = value;
}

function num(v: unknown, fallback: number): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function renderChildren(
  doc: Document,
  parent: HTMLElement,
  children: readonly unknown[],
  inline: boolean,
): void {
  for (const child of children) {
    if (child instanceof Y.XmlText) renderText(doc, parent, child);
    else if (child instanceof Y.XmlElement)
      renderElement(doc, parent, child as Y.XmlElement, inline);
  }
}

function renderElement(
  doc: Document,
  parent: HTMLElement,
  node: Y.XmlElement,
  inline: boolean,
): void {
  const name = node.nodeName;
  const attrs = node.getAttributes() as Record<string, unknown>;
  if (!isElementName(name)) {
    const generic = el(doc, inline ? 'span' : 'div');
    parent.append(generic);
    renderChildren(doc, generic, node.toArray(), inline);
    return;
  }
  const kids = node.toArray();
  switch (name) {
    case 'paragraph': {
      const p = el(doc, 'p');
      align(p, attrs.textAlign);
      parent.append(p);
      renderChildren(doc, p, kids, true);
      return;
    }
    case 'heading': {
      const level = Math.min(3, Math.max(1, Math.trunc(num(attrs.level, 1))));
      const h = el(doc, `h${String(level)}`);
      align(h, attrs.textAlign);
      parent.append(h);
      renderChildren(doc, h, kids, true);
      return;
    }
    case 'codeBlock': {
      const pre = el(doc, 'pre');
      const code = el(doc, 'code');
      if (typeof attrs.language === 'string' && /^[\w+#.-]{1,32}$/.test(attrs.language)) {
        code.className = `language-${attrs.language}`;
      }
      pre.append(code);
      parent.append(pre);
      renderChildren(doc, code, kids, true);
      return;
    }
    case 'blockquote': {
      const q = el(doc, 'blockquote');
      parent.append(q);
      renderChildren(doc, q, kids, false);
      return;
    }
    case 'bulletList':
    case 'taskList': {
      const ul = el(doc, 'ul');
      if (name === 'taskList') ul.dataset.type = 'taskList';
      parent.append(ul);
      renderChildren(doc, ul, kids, false);
      return;
    }
    case 'orderedList': {
      const ol = el(doc, 'ol');
      const start = Math.trunc(num(attrs.start, 1));
      if (start !== 1) ol.setAttribute('start', String(start));
      if (typeof attrs.type === 'string' && attrs.type !== '1') ol.setAttribute('type', attrs.type);
      parent.append(ol);
      renderChildren(doc, ol, kids, false);
      return;
    }
    case 'listItem': {
      const li = el(doc, 'li');
      parent.append(li);
      renderChildren(doc, li, kids, false);
      return;
    }
    case 'taskItem': {
      const li = el(doc, 'li');
      const checked = attrs.checked === true;
      li.dataset.type = 'taskItem';
      li.dataset.checked = String(checked);
      const label = el(doc, 'label');
      const box = el(doc, 'input') as HTMLInputElement;
      box.type = 'checkbox';
      box.checked = checked;
      box.setAttribute('role', 'checkbox');
      box.setAttribute('aria-checked', String(checked));
      box.tabIndex = -1;
      label.append(box, el(doc, 'span'));
      const content = el(doc, 'div');
      li.append(label, content);
      parent.append(li);
      renderChildren(doc, content, kids, false);
      return;
    }
    case 'hardBreak':
      parent.append(el(doc, 'br'));
      return;
  }
}

/** Replaces the root's children with the fragment's static DOM. */
export function renderStatic(fragment: Y.XmlFragment, root: HTMLElement): void {
  const doc = root.ownerDocument;
  const next = el(doc, 'div');
  renderChildren(doc, next, fragment.toArray(), false);
  root.replaceChildren(...Array.from(next.childNodes));
}
