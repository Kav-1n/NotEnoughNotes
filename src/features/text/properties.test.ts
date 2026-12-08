// @vitest-environment jsdom
import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import fc from 'fast-check';
import { DOMSerializer } from '@tiptap/pm/model';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { textExtensions } from './editor/schema';
import { captureText, prepareTextClone } from './clone';
import type { ItemRecord, PageAccessor } from '@/model';
import { buildTextContent, type TextDocJSON, type TextDocNode } from './content';
import { alongAxis, frameForTarget, MIN_BOX_WIDTH_PT, moveFrame, resizeFrame } from './handles';
import { renderStatic } from './static/render';

const schema = getSchema(textExtensions());
const MARKS = ['bold', 'italic', 'underline', 'strike', 'code', 'highlight'] as const;

const textNode = fc
  .record({
    text: fc.stringMatching(/^[a-z ]{1,8}$/),
    marks: fc.subarray([...MARKS]),
  })
  .map((r): TextDocNode => ({
    type: 'text',
    text: r.text,
    ...(r.marks.length > 0 ? { marks: r.marks.map((type) => ({ type })) } : {}),
  }));
const inline = fc.array(textNode, { minLength: 1, maxLength: 3 });
const block: fc.Arbitrary<TextDocNode> = fc.oneof(
  inline.map((content): TextDocNode => ({ type: 'paragraph', content })),
  fc
    .record({ level: fc.constantFrom(1, 2, 3), content: inline })
    .map((r): TextDocNode => ({ type: 'heading', attrs: { level: r.level }, content: r.content })),
  fc.array(inline, { minLength: 1, maxLength: 2 }).map((items): TextDocNode => ({
    type: 'bulletList',
    content: items.map((c): TextDocNode => ({
      type: 'listItem',
      content: [{ type: 'paragraph', content: c }],
    })),
  })),
);
const doc: fc.Arbitrary<TextDocJSON> = fc
  .array(block, { minLength: 1, maxLength: 3 })
  .map((content) => ({ type: 'doc', content }));

const str = (f: unknown): string => (f as { toString(): string }).toString();

function normalised(root: HTMLElement): string {
  return root.innerHTML.replace(/ (class|style|data-[a-z-]+)="[^"]*"/g, '');
}

describe('content properties', () => {
  it('buildTextContent equals prosemirrorJSONToYXmlFragment', () => {
    fc.assert(
      fc.property(doc, (d) => {
        const mine = new Y.Doc();
        mine.getMap('m').set('f', buildTextContent(d));
        const theirs = new Y.Doc();
        const f = theirs.getXmlFragment('f');
        prosemirrorJSONToYXmlFragment(schema, d, f);
        // y-tiptap writes unset attributes as the string "null"; the builder omits them (equivalent content).
        const strip = (x: string): string => x.replace(/ [a-z]+="null"/g, '');
        expect(strip(str(mine.getMap('m').get('f')))).toBe(strip(str(f)));
      }),
      { numRuns: 60 },
    );
  });

  it('the static render equals DOMSerializer on the TipTap schema', () => {
    fc.assert(
      fc.property(doc, (d) => {
        const ydoc = new Y.Doc();
        const frag = buildTextContent(d);
        ydoc.getMap('m').set('f', frag);
        const mine = document.createElement('div');
        renderStatic(frag, mine);
        const theirs = document.createElement('div');
        theirs.appendChild(
          DOMSerializer.fromSchema(schema).serializeFragment(schema.nodeFromJSON(d).content),
        );
        expect(normalised(mine)).toBe(normalised(theirs));
      }),
      { numRuns: 60 },
    );
  });

  it('concurrent edits converge', () => {
    fc.assert(
      fc.property(
        doc,
        fc.stringMatching(/^[a-z]{1,5}$/),
        fc.stringMatching(/^[a-z]{1,5}$/),
        (d, a, b) => {
          const base = new Y.Doc();
          base.getMap('m').set('f', buildTextContent(d));
          const one = new Y.Doc();
          const two = new Y.Doc();
          Y.applyUpdate(one, Y.encodeStateAsUpdate(base));
          Y.applyUpdate(two, Y.encodeStateAsUpdate(base));
          const first = (doc2: Y.Doc): Y.XmlText => {
            const f = doc2.getMap('m').get('f') as Y.XmlFragment;
            const para = f.get(0) as Y.XmlElement;
            const item =
              para.nodeName === 'bulletList' ? (para.get(0) as Y.XmlElement).get(0) : para;
            return (item as Y.XmlElement).get(0) as Y.XmlText;
          };
          first(one).insert(0, a);
          first(two).insert(0, b);
          Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
          Y.applyUpdate(two, Y.encodeStateAsUpdate(one));
          expect(str(one.getMap('m').get('f'))).toBe(str(two.getMap('m').get('f')));
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe('handle geometry properties', () => {
  const frame = fc.record({
    x: fc.integer({ min: -500, max: 500 }),
    y: fc.integer({ min: -500, max: 500 }),
    w: fc.integer({ min: MIN_BOX_WIDTH_PT, max: 600 }),
    h: fc.integer({ min: 20, max: 400 }),
    rot: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  });

  it('resize keeps the opposite edge fixed, even rotated, and never goes below the minimum', () => {
    fc.assert(
      fc.property(
        frame,
        fc.constantFrom('start' as const, 'end' as const),
        fc.integer({ min: -900, max: 900 }),
        (f, edge, delta) => {
          const r = resizeFrame(f, edge, delta);
          expect(r.w).toBeGreaterThanOrEqual(MIN_BOX_WIDTH_PT);
          const anchor = (g: typeof f): [number, number] => {
            const sign = edge === 'end' ? -1 : 1;
            return [
              g.x + g.w / 2 + sign * Math.cos(g.rot) * (g.w / 2),
              g.y + g.h / 2 + sign * Math.sin(g.rot) * (g.w / 2),
            ];
          };
          const [ax, ay] = anchor(f);
          const [bx, by] = anchor(r);
          expect(bx).toBeCloseTo(ax, 6);
          expect(by).toBeCloseTo(ay, 6);
        },
      ),
    );
  });

  it('a move target lands the grip on the tap; moves preserve size', () => {
    fc.assert(
      fc.property(
        frame,
        fc.integer({ min: -900, max: 900 }),
        fc.integer({ min: -900, max: 900 }),
        (f, tx, ty) => {
          const m = frameForTarget(f, 'move', { x: tx, y: ty });
          expect([m.w, m.h, m.rot]).toEqual([f.w, f.h, f.rot]);
          const gx = m.x + m.w / 2 + Math.sin(m.rot) * (m.h / 2);
          const gy = m.y + m.h / 2 - Math.cos(m.rot) * (m.h / 2);
          expect(gx).toBeCloseTo(tx, 6);
          expect(gy).toBeCloseTo(ty, 6);
        },
      ),
    );
  });

  it('alongAxis scales inversely with zoom; moveFrame is additive', () => {
    expect(alongAxis(100, 0, 0, 2)).toBe(50);
    expect(alongAxis(0, 100, Math.PI / 2, 4)).toBeCloseTo(25, 9);
    expect(moveFrame({ x: 1, y: 2, w: 3, h: 4, rot: 0 }, 5, 6)).toEqual({
      x: 6,
      y: 8,
      w: 3,
      h: 4,
      rot: 0,
    });
  });
});

describe('capture and clone properties (T18)', () => {
  const item = {
    id: 'i',
    kind: 'text',
    frame: { x: 1, y: 2, w: 3, h: 4, rot: 0 },
    style: { v: 1 },
    autoWidth: true,
  } as unknown as ItemRecord;

  function host(d: TextDocJSON): Y.XmlFragment {
    const ydoc = new Y.Doc();
    ydoc.getMap('m').set('f', buildTextContent(d));
    return ydoc.getMap('m').get('f') as Y.XmlFragment;
  }
  async function paste(payload: Uint8Array): Promise<Y.XmlFragment> {
    const input = await prepareTextClone(item, payload);
    const target = new Y.Doc();
    target.getMap('m').set('f', (input as { content: Y.XmlFragment }).content);
    return target.getMap('m').get('f') as Y.XmlFragment;
  }
  const json = (f: Y.XmlFragment): unknown => yXmlFragmentToProsemirrorJSON(f);

  it('copy once, paste twice, cut and paste, duplicate and move all equal the source; the source never changes', async () => {
    await fc.assert(
      fc.asyncProperty(doc, async (d) => {
        const source = host(d);
        const sourceDoc = source.doc;
        if (!sourceDoc) throw new Error('no doc');
        const bytes = (): string =>
          Array.from(Y.encodeStateAsUpdate(sourceDoc), (b) => b.toString(16).padStart(2, '0')).join(
            '',
          );
        const expected = json(source);
        const before = bytes();
        const page = { textFragment: () => source } as unknown as PageAccessor;
        const payload = captureText(item, page);
        const first = await paste(payload);
        const second = await paste(payload);
        expect(json(first)).toEqual(expected);
        expect(json(second)).toEqual(expected);
        expect(bytes()).toBe(before);
        // cut: the source is deleted afterwards, the payload still pastes the same content
        sourceDoc.transact(() => {
          source.delete(0, source.length);
        });
        expect(json(await paste(payload))).toEqual(expected);
        // the clone is independent of the source and of its sibling clone
        first.delete(0, first.length);
        expect(json(second)).toEqual(expected);
      }),
      { numRuns: 40 },
    );
  });
});
