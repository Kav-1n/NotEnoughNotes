// @vitest-environment jsdom
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { buildTextContent } from './content';
import { renderStatic } from './static/render';
import { checkFragment } from './table';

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
