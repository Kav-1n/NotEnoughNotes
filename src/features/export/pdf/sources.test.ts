/**
 * Source pages in the export (B7 item 9): `loadSource`, annotation flattening (printable appearances drawn into the
 * page, everything interactive removed) and `embedSourcePages` (one form XObject per page over its visible box,
 * blank pages as null), on hand-made pdf-lib documents.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
  type PDFObject,
  type PDFPage,
  type PDFRef,
} from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';

import { embedSourcePages, flattenAnnotations, loadSource } from './sources';

/** A form XObject appearance stream over `bbox`, with an optional `/Matrix`. */
function appearance(doc: PDFDocument, bbox: number[], matrix?: number[]): PDFRef {
  const dict = doc.context.obj({ Type: 'XObject', Subtype: 'Form', BBox: bbox });
  if (matrix !== undefined) dict.set(PDFName.of('Matrix'), doc.context.obj(matrix));
  return doc.context.register(
    PDFRawStream.of(dict, new TextEncoder().encode('0 0 1 rg 0 0 10 20 re f')),
  );
}

/** Registers an annotation dictionary: a Square unless `entries` names another subtype. */
function annotation(doc: PDFDocument, entries: PDFDict): PDFRef {
  entries.set(PDFName.of('Type'), PDFName.of('Annot'));
  if (!entries.has(PDFName.of('Subtype'))) entries.set(PDFName.of('Subtype'), PDFName.of('Square'));
  return doc.context.register(entries);
}

function setAnnots(doc: PDFDocument, page: PDFPage, annots: readonly PDFObject[]): void {
  page.node.set(PDFName.of('Annots'), doc.context.obj([...annots]));
}

function contentItems(page: PDFPage): PDFObject[] {
  const contents = page.node.Contents();
  return contents instanceof PDFArray ? contents.asArray() : [];
}

/** The text of the page's last content stream (the one flattening adds). */
function lastContent(doc: PDFDocument, page: PDFPage): string {
  const last = doc.context.lookup(contentItems(page).at(-1));
  return last instanceof PDFRawStream
    ? new TextDecoder().decode(decodePDFRawStream(last).decode())
    : '';
}

describe('loadSource', () => {
  it('opens a readable PDF and answers null for anything else', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.addPage([300, 400]);
    doc.addPage([400, 300]);
    const bytes = new Uint8Array(await doc.save());

    const loaded = await loadSource({ hash: 'a', bytes, password: null });
    expect(loaded?.getPageCount()).toBe(2);
    expect(
      await loadSource({ hash: 'b', bytes: new TextEncoder().encode('not a pdf'), password: null }),
    ).toBeNull();
    expect(
      await loadSource({ hash: 'c', bytes: new Uint8Array(0), password: 'secret' }),
    ).toBeNull();
  });
});

describe('flattenAnnotations', () => {
  it('draws printable appearances into the page and removes every annotation', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const page = doc.addPage([600, 800]);
    page.drawRectangle({ x: 10, y: 10, width: 20, height: 20 });
    const original = contentItems(page);
    expect(original).toHaveLength(1);

    const box = appearance(doc, [0, 0, 10, 20]);
    const turned = appearance(doc, [0, 0, 10, 20], [0, 1, -1, 0, 0, 0]);
    const on = appearance(doc, [0, 0, 8, 8]);
    const off = appearance(doc, [0, 0, 4, 4]);
    const notAStream = doc.context.register(doc.context.obj({ Type: 'XObject' }));
    const inlineStream = PDFRawStream.of(
      doc.context.obj({ BBox: [0, 0, 10, 10] }),
      new TextEncoder().encode('0 g'),
    );
    const shown = [
      // 10 × 20 → 50 × 100 at (100, 200).
      annotation(doc, doc.context.obj({ F: 4, Rect: [100, 200, 150, 300], AP: { N: box } })),
      // A turned appearance into a reversed Rect: 2× at (340, 400). Print and NoView: printed all the same.
      annotation(doc, doc.context.obj({ F: 36, Rect: [340, 420, 300, 400], AP: { N: turned } })),
      // The /AS state of a state dictionary: Off, 4 × 4 → 8 × 8 at (10, 10).
      annotation(
        doc,
        doc.context.obj({
          F: 4,
          AS: 'Off',
          Rect: [10, 10, 18, 18],
          AP: { N: { On: on, Off: off } },
        }),
      ),
    ];
    const skipped = [
      annotation(doc, doc.context.obj({ F: 4, Rect: [0, 0, 10, 10], AP: { N: { On: on } } })), // no /AS
      annotation(doc, doc.context.obj({ F: 6, Rect: [0, 0, 10, 10], AP: { N: box } })), // hidden
      annotation(doc, doc.context.obj({ Rect: [0, 0, 10, 10], AP: { N: box } })), // not printable
      annotation(
        doc,
        doc.context.obj({ F: 4, Subtype: 'Popup', Rect: [0, 0, 10, 10], AP: { N: box } }),
      ),
      annotation(doc, doc.context.obj({ F: 4, Rect: [0, 0, 10, 10] })), // no appearance
      annotation(
        doc,
        doc.context.obj({ F: 4, AS: 'On', Rect: [0, 0, 10, 10], AP: { N: { On: notAStream } } }),
      ), // not a stream
      annotation(doc, doc.context.obj({ F: 4, Rect: [0, 0, 10, 10], AP: { N: inlineStream } })), // not a reference
      annotation(doc, doc.context.obj({ F: 4, AP: { N: box } })), // no Rect
      annotation(doc, doc.context.obj({ F: 4, Rect: [0, 0, 'Wide', 10], AP: { N: box } })), // Rect not all numbers
      annotation(
        doc,
        doc.context.obj({ F: 4, Rect: [0, 0, 10, 10], AP: { N: appearance(doc, [0, 0, 0, 10]) } }),
      ), // empty BBox
      annotation(doc, doc.context.obj({ F: 4, Rect: 5, AP: { N: box } })), // malformed: reading the Rect throws
      PDFNumber.of(7), // not a dictionary
    ];
    setAnnots(doc, page, [...shown, ...skipped]);

    expect(flattenAnnotations(doc, page)).toBe(3);
    expect(page.node.Annots()).toBeUndefined();
    expect(contentItems(page)).toEqual(expect.arrayContaining(original));
    const added = lastContent(doc, page).split('\n');
    expect(added).toHaveLength(3);
    expect(added[0]).toMatch(/^q 5 0 0 5 100 200 cm \/NenAnnot-\d+ Do Q$/);
    expect(added[1]).toMatch(/^q 2 0 0 2 340 400 cm \/NenAnnot-\d+ Do Q$/);
    expect(added[2]).toMatch(/^q 2 0 0 2 10 10 cm \/NenAnnot-\d+ Do Q$/);

    // Each name drawn is that annotation's appearance stream in the page's XObject resources.
    const xObjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    const drawn = added.map((line) =>
      xObjects?.get(PDFName.of(/\/(NenAnnot-\d+)/.exec(line)?.[1] ?? '')),
    );
    expect(drawn).toEqual([box, turned, off]);
  });

  it('leaves a page without annotations alone, and adds no content when nothing is printable', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const bare = doc.addPage([200, 200]);
    expect(flattenAnnotations(doc, bare)).toBe(0);
    expect(bare.node.Contents()).toBeUndefined();

    const page = doc.addPage([200, 200]);
    setAnnots(doc, page, [
      annotation(
        doc,
        doc.context.obj({ F: 2, Rect: [0, 0, 10, 10], AP: { N: appearance(doc, [0, 0, 10, 10]) } }),
      ),
    ]);
    expect(flattenAnnotations(doc, page)).toBe(0);
    expect(page.node.Annots()).toBeUndefined();
    expect(page.node.Contents()).toBeUndefined();
  });
});

describe('embedSourcePages', () => {
  it('embeds each wanted page once over its visible box, flattened, and maps a blank page to null', async () => {
    const source = await PDFDocument.create({ updateMetadata: false });
    const first = source.addPage([600, 800]);
    first.drawRectangle({ x: 50, y: 50, width: 100, height: 100 });
    setAnnots(source, first, [
      annotation(
        source,
        source.context.obj({
          F: 4,
          Rect: [0, 0, 10, 10],
          AP: { N: appearance(source, [0, 0, 10, 10]) },
        }),
      ),
    ]);
    source.addPage([300, 300]); // never drawn on: no content stream
    const cropped = source.addPage([500, 700]);
    cropped.drawRectangle({ x: 100, y: 100, width: 50, height: 50 });
    cropped.setCropBox(40, 60, 300, 400);

    const out = await PDFDocument.create({ updateMetadata: false });
    const result = await embedSourcePages(out, source, [2, 0, 0, 1, 5, -1, 1.5]);

    expect([...result.keys()]).toEqual([1, 2, 0]);
    expect(result.get(1)).toBeNull();
    expect(source.getPage(0).node.Annots()).toBeUndefined();
    expect(result.get(0)).toMatchObject({ width: 600, height: 800 });
    expect(result.get(2)).toMatchObject({ width: 300, height: 400 });

    const form = out.context.lookup(result.get(2)?.page.ref);
    expect(form).toBeInstanceOf(PDFStream);
    const bbox =
      form instanceof PDFStream ? form.dict.lookupMaybe(PDFName.of('BBox'), PDFArray) : undefined;
    expect(
      bbox?.asArray().map((value) => (value instanceof PDFNumber ? value.asNumber() : Number.NaN)),
    ).toEqual([40, 60, 340, 460]);
  });

  it('embeds nothing for an empty or out-of-range list', async () => {
    const source = await PDFDocument.create({ updateMetadata: false });
    source.addPage([100, 100]).drawRectangle({ x: 0, y: 0, width: 10, height: 10 });
    const out = await PDFDocument.create({ updateMetadata: false });
    expect((await embedSourcePages(out, source, [])).size).toBe(0);
    expect((await embedSourcePages(out, source, [1, 7, Number.NaN])).size).toBe(0);
  });
});
