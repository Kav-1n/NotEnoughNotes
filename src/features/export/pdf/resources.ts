/**
 * Shared PDF resources for the exporter (B7 item 9): ExtGState dictionaries registered once per document and named
 * once per page, plus the page's font and XObject names. Worker code.
 */
import type { PDFDocument, PDFFont, PDFImage, PDFPage, PDFRef } from '@cantoo/pdf-lib';
import type { ExportRaster } from '../protocol';

export type BlendMode = 'Multiply' | 'Screen';

/** Document-wide objects shared by every page. */
export class DocResources {
  readonly doc: PDFDocument;
  private readonly states = new Map<string, PDFRef>();
  readonly images = new Map<string, PDFImage>();
  readonly rasters = new Map<string, PDFImage>();

  constructor(doc: PDFDocument) {
    this.doc = doc;
  }

  /** An ExtGState with fill and stroke opacity `alpha` (rounded to 0.001) and an optional blend mode. */
  state(alpha: number, blend: BlendMode | null): PDFRef {
    const a = Math.round(Math.max(0, Math.min(1, alpha)) * 1000) / 1000;
    const key = `${String(a)}|${blend ?? ''}`;
    let ref = this.states.get(key);
    if (ref === undefined) {
      ref = this.doc.context.register(
        this.doc.context.obj({
          Type: 'ExtGState',
          ca: a,
          CA: a,
          ...(blend !== null ? { BM: blend } : {}),
        }),
      );
      this.states.set(key, ref);
    }
    return ref;
  }
}

/** Resource names of one page (each object is named once per page). */
export class PageResources {
  private readonly page: PDFPage;
  private readonly shared: DocResources;
  private readonly names = new Map<string, string>();

  constructor(page: PDFPage, shared: DocResources) {
    this.page = page;
    this.shared = shared;
  }

  alpha(alpha: number): string {
    return this.stateName(alpha, null);
  }

  blend(blend: BlendMode, alpha: number): string {
    return this.stateName(alpha, blend);
  }

  font(font: PDFFont): string {
    return this.named(`f:${font.ref.toString()}`, () =>
      this.page.node.newFontDictionary('F', font.ref).asString(),
    );
  }

  xobject(ref: PDFRef, tag = 'X'): string {
    return this.named(`x:${ref.toString()}`, () => this.page.node.newXObject(tag, ref).asString());
  }

  image(sha256: string): string | null {
    const image = this.shared.images.get(sha256);
    return image === undefined ? null : this.xobject(image.ref, 'Im');
  }

  raster(raster: ExportRaster): string {
    const image = this.shared.rasters.get(raster.key);
    return image === undefined ? '' : this.xobject(image.ref, 'R');
  }

  private stateName(alpha: number, blend: BlendMode | null): string {
    const ref = this.shared.state(alpha, blend);
    return this.named(`g:${ref.toString()}`, () =>
      this.page.node.newExtGState('G', ref).asString(),
    );
  }

  private named(key: string, make: () => string): string {
    let name = this.names.get(key);
    if (name === undefined) {
      name = make();
      this.names.set(key, name);
    }
    return name;
  }
}
