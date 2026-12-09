// Generates B7's PDF fixtures with @cantoo/pdf-lib (MIT). Run from the repo root:
//   node e2e/fixtures/pdf/generate.mjs
//   node e2e/fixtures/pdf/generate.mjs fonts    (only the named fixtures)
// The outputs are committed (each well under 1 MB); `locked.pdf` differs on every run (random encryption salt).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
} from '@cantoo/pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const OUT = dirname(fileURLToPath(import.meta.url));
const FIXED_DATE = new Date(Date.UTC(2026, 11, 1, 12, 0, 0));

async function createDoc(title) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle(title);
  doc.setProducer('NotEnoughNotes B7 fixtures');
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  return doc;
}

async function save(doc, name) {
  const bytes = await doc.save({ useObjectStreams: false });
  writeFileSync(join(OUT, name), bytes);
  console.log(`${name}: ${String(bytes.length)} bytes`);
}

function xyzDest(doc, page) {
  return doc.context.obj([page.ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]);
}

function addAnnotation(doc, page, dict) {
  const ref = doc.context.register(doc.context.obj(dict));
  const existing = page.node.Annots();
  if (existing) existing.push(ref);
  else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
}

/**
 * `links.pdf`: three pages of mixed sizes and rotation, an internal link (page 1 to page 3), an external link, a solid
 * square, a 0.25 pt hairline for the 400 % sharpness check and a two-level outline.
 */
async function links() {
  const doc = await createDoc('Links fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const one = doc.addPage([612, 792]);
  one.drawText('Chapter one', { x: 72, y: 700, size: 28, font: bold });
  one.drawText('Go to chapter three', { x: 72, y: 640, size: 18, font, color: rgb(0.2, 0.2, 0.7) });
  one.drawText('example.com/docs', { x: 72, y: 600, size: 18, font, color: rgb(0.2, 0.2, 0.7) });
  one.drawRectangle({ x: 300, y: 300, width: 144, height: 144, color: rgb(0, 0, 0) });
  // 2 device px wide at 400 % on a 2x screen, so it reads near-black only when the PDF renders at the tile's scale (a
  // raster stretched from the fit zoom shows it as a grey smear).
  one.drawLine({
    start: { x: 480, y: 300 },
    end: { x: 480, y: 444 },
    thickness: 0.25,
    color: rgb(0, 0, 0),
  });
  one.drawText('PDF annotation fixture', { x: 72, y: 250, size: 14, font });

  const two = doc.addPage([612, 792]);
  two.setRotation(degrees(90));
  two.drawText('Page two is rotated', { x: 72, y: 700, size: 24, font: bold });

  const three = doc.addPage([842, 595]);
  three.drawText('Chapter three', { x: 72, y: 500, size: 28, font: bold });
  three.drawText('Section 3.1', { x: 72, y: 440, size: 18, font });

  addAnnotation(doc, one, {
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [68, 632, 260, 662],
    Border: [0, 0, 0],
    Dest: xyzDest(doc, three),
  });
  addAnnotation(doc, one, {
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [68, 592, 230, 622],
    Border: [0, 0, 0],
    A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/docs') },
  });

  const outlinesRef = doc.context.nextRef();
  const firstRef = doc.context.nextRef();
  const thirdRef = doc.context.nextRef();
  const sectionRef = doc.context.nextRef();
  doc.context.assign(
    firstRef,
    doc.context.obj({
      Title: PDFHexString.fromText('Chapter one'),
      Parent: outlinesRef,
      Next: thirdRef,
      Dest: xyzDest(doc, one),
    }),
  );
  doc.context.assign(
    thirdRef,
    doc.context.obj({
      Title: PDFHexString.fromText('Chapter three'),
      Parent: outlinesRef,
      Prev: firstRef,
      First: sectionRef,
      Last: sectionRef,
      Count: 1,
      Dest: xyzDest(doc, three),
    }),
  );
  doc.context.assign(
    sectionRef,
    doc.context.obj({
      Title: PDFHexString.fromText('Section 3.1'),
      Parent: thirdRef,
      Dest: xyzDest(doc, three),
    }),
  );
  doc.context.assign(
    outlinesRef,
    doc.context.obj({ Type: 'Outlines', First: firstRef, Last: thirdRef, Count: 3 }),
  );
  doc.catalog.set(PDFName.of('Outlines'), outlinesRef);
  await save(doc, 'links.pdf');
}

/** `hundred.pdf`: 100 letter pages, each with its number (first-page time, insert at page N). */
async function hundred() {
  const doc = await createDoc('Hundred pages');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 100; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Page ${String(i)} of 100`, { x: 72, y: 700, size: 24, font });
    page.drawLine({ start: { x: 72, y: 690 }, end: { x: 540, y: 690 }, thickness: 1 });
  }
  await save(doc, 'hundred.pdf');
}

/** `locked.pdf`: one page behind the user password `nen-pass-1234` (AES-256). */
async function locked() {
  const doc = await createDoc('Locked fixture');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('Locked page', { x: 72, y: 700, size: 28, font });
  doc.encrypt({ userPassword: 'nen-pass-1234', ownerPassword: 'nen-owner-5678' });
  await save(doc, 'locked.pdf');
}

/**
 * The fontkit pdf-lib registers, with subsets that keep pdf-lib on fontkit's `encodeStream` path (the same adapter as
 * `src/features/export/pdf/fonts.ts`: `@pdf-lib/fontkit` 1.1.1 subsets otherwise throw while pdf-lib writes them).
 */
const subsetSafeFontkit = {
  create(data, postscriptName) {
    const font = fontkit.create(data, postscriptName);
    const createSubset = font.createSubset.bind(font);
    font.createSubset = () => {
      const subset = createSubset();
      return {
        includeGlyph: (glyph) => subset.includeGlyph(glyph),
        get cff() {
          return subset.cff;
        },
        encodeStream: () => subset.encodeStream(),
      };
    };
    return font;
  },
};

/** `fonts.pdf`: one page of text in an embedded subset of Inter (OFL-1.1) for the header-CSP probe. */
async function fonts() {
  const doc = await createDoc('Embedded font fixture');
  doc.registerFontkit(subsetSafeFontkit);
  const require = createRequire(import.meta.url);
  const file = require.resolve('@fontsource/inter/files/inter-latin-400-normal.woff');
  const font = await doc.embedFont(readFileSync(file), { subset: true });
  const page = doc.addPage([612, 792]);
  page.drawText('Embedded font fixture', { x: 72, y: 690, size: 32, font });
  page.drawText('Searchable text under the header policy', { x: 72, y: 640, size: 18, font });
  page.drawRectangle({ x: 72, y: 420, width: 160, height: 160, color: rgb(0, 0, 0) });
  await save(doc, 'fonts.pdf');
}

/** `corrupt.pdf`: a PDF header followed by a truncated body (no xref, no pages). */
function corrupt() {
  const text =
    '%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pa';
  writeFileSync(join(OUT, 'corrupt.pdf'), Buffer.from(text, 'latin1'));
  console.log(`corrupt.pdf: ${String(text.length)} bytes`);
}

const builders = { links, hundred, locked, fonts, corrupt };
const wanted = process.argv.slice(2);
for (const [name, build] of Object.entries(builders)) {
  if (wanted.length === 0 || wanted.includes(name)) await build();
}
