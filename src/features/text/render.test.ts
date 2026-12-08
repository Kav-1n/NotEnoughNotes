// @vitest-environment jsdom
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { buildTextContent } from './content';
import { renderStatic } from './static/render';
import { checkFragment } from './table';
import { measureText } from './measure';
import { createTextKind } from './kind';
import type { ExportEnv } from '@/engine/types';
import type { TextItemRecord } from '@/model';

function integrated(fragment: Y.XmlFragment): Y.XmlFragment {
  const doc = new Y.Doc();
  doc.getMap('m').set('f', fragment);
  return fragment;
}

function html(fragment: Y.XmlFragment): string {
  const root = document.createElement('div');
  renderStatic(integrated(fragment), root);
  return root.innerHTML;
}

describe('static renderer', () => {
  it('renders marks, headings and lists from a built fragment', () => {
    const out = html(
      buildTextContent({
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Hi' }] },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'a', marks: [{ type: 'bold' }] },
              { type: 'text', text: 'b', marks: [{ type: 'bold' }, { type: 'italic' }] },
            ],
          },
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
              },
            ],
          },
        ],
      }),
    );
    expect(out).toContain('<h2>Hi</h2>');
    expect(out).toContain('<p><strong>a<em>b</em></strong></p>');
    expect(out).toContain('data-checked="true"');
  });

  it('drops unsafe links to a plain span and keeps the text', () => {
    const out = html(
      buildTextContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'x',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
        ],
      }),
    );
    expect(out).toBe('<p><span>x</span></p>');
  });

  it('builds paragraphs from a string and passes checkFragment', () => {
    const f = integrated(buildTextContent('one\ntwo'));
    expect(f.length).toBe(2);
    expect(checkFragment(f)).toBe('ok');
  });

  it('locks on an unknown element, mark or attribute', () => {
    const doc = new Y.Doc();
    const f = doc.getXmlFragment('content');
    f.insert(0, [new Y.XmlElement('mystery')]);
    expect(checkFragment(f)).toBe('locked');
    const g = new Y.Doc().getXmlFragment('content');
    const p = new Y.XmlElement('paragraph');
    g.insert(0, [p]);
    p.setAttribute('weird', '1');
    expect(checkFragment(g)).toBe('locked');
    const h = new Y.Doc().getXmlFragment('content');
    const q = new Y.XmlElement('paragraph');
    h.insert(0, [q]);
    const t = new Y.XmlText();
    q.insert(0, [t]);
    t.insert(0, 'x', { sparkle: {} });
    expect(checkFragment(h)).toBe('locked');
  });
});

describe('static renderer: rich content', () => {
  const rich = (): Y.XmlFragment =>
    buildTextContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'safe',
              marks: [{ type: 'link', attrs: { href: 'https://a.b' } }],
            },
            {
              type: 'text',
              text: 'bad',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
            {
              type: 'text',
              text: 'hl',
              marks: [
                { type: 'highlight', attrs: { color: '#FFF59D' } },
                { type: 'underline' },
                { type: 'strike' },
              ],
            },
            {
              type: 'text',
              text: 'col',
              marks: [{ type: 'textStyle', attrs: { color: '#C0392B' } }, { type: 'code' }],
            },
          ],
        },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        {
          type: 'orderedList',
          attrs: { start: 3 },
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'n' }] }],
            },
          ],
        },
        { type: 'blockquote', content: [{ type: 'paragraph' }] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'x = 1' }] },
        { type: 'horizontalRule' },
      ],
    } as never);

  it('renders safe links as anchors and unsafe ones as plain spans', () => {
    const out = html(rich());
    expect(out).toContain('href="https://a.b"');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('<script');
  });
  it('re-renders without leaking nodes', () => {
    const root = document.createElement('div');
    const f = integrated(rich());
    renderStatic(f, root);
    const first = root.innerHTML;
    renderStatic(f, root);
    expect(root.innerHTML).toBe(first);
  });
  it('degrades unknown elements instead of throwing', () => {
    const f = integrated(new Y.XmlFragment());
    const weird = new Y.XmlElement('mystery');
    f.insert(0, [weird]);
    weird.insert(0, [new Y.XmlText('inner')]);
    const root = document.createElement('div');
    expect(() => {
      renderStatic(f, root);
    }).not.toThrow();
    expect(root.textContent).toContain('inner');
  });
  it('measures runs with markers and marks', async () => {
    Range.prototype.getClientRects = () =>
      [{ left: 1, top: 2, width: 3, height: 4 }] as unknown as DOMRectList;
    const item = {
      id: 'i',
      kind: 'text',
      frame: { x: 0, y: 0, w: 200, h: 50, rot: 0 },
      style: { v: 1, face: 'inter', size: 17, color: '#191820' },
      autoWidth: true,
    } as unknown as TextItemRecord;
    const runs = await measureText(item, integrated(rich()));
    expect(runs.map((r) => r.text)).toEqual(expect.arrayContaining(['safe', 'hl', 'n']));
    expect(runs.find((r) => r.text === 'safe')?.link).toBe('https://a.b');
    expect(runs.find((r) => r.text === 'hl')).toMatchObject({
      underline: true,
      strike: true,
      highlight: '#FFF59D',
    });
    expect(runs.find((r) => r.text === 'n')?.marker).toBe('number');
    expect(document.body.children).toHaveLength(0);
    const fixed = await measureText(
      { ...item, autoWidth: false },
      integrated(buildTextContent('x')),
    );
    expect(fixed).toHaveLength(1);
  });

  it('exportPart measures the item fragment from env.page and returns no runs without it (ruling 2)', async () => {
    const item = {
      id: 'i',
      kind: 'text',
      frame: { x: 1, y: 2, w: 200, h: 50, rot: 0 },
      style: { v: 1, face: 'inter', size: 17, color: '#191820' },
      autoWidth: true,
    } as unknown as TextItemRecord;
    const fragment = integrated(buildTextContent('export me'));
    const env = (frag: Y.XmlFragment | null): ExportEnv =>
      ({
        page: { textFragment: () => frag },
        readBlob: () => Promise.reject(new Error('unused')),
        fontBytes: () => Promise.reject(new Error('unused')),
      }) as unknown as ExportEnv;
    const part = await createTextKind().exportPart(item, env(fragment));
    expect(part).toMatchObject({ kind: 'text', frame: item.frame });
    expect(part.kind === 'text' ? part.runs.map((r) => r.text) : []).toEqual(['export me']);
    const none = await createTextKind().exportPart(item, env(null));
    expect(none).toEqual({ kind: 'text', frame: item.frame, runs: [] });
  });
});
