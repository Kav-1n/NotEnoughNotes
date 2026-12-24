/**
 * Custom PDF templates (B7 item 7, `PAGE-4`). B4's paper sheet calls the registered `PdfTemplateImporter` with a
 * picked PDF: page 1 is rendered to a PNG whose longest side is at most B4's `MAX_CUSTOM_TEMPLATE_DIM_PX`, then stored the way
 * B4's `importImageTemplate` stores an image (blob, device-local `CustomTemplateRecord`, `sourceKind: 'pdf'`,
 * `naturalSize` in pt). Nothing is written until the PNG exists and fits `MAX_CUSTOM_TEMPLATE_BYTES`. Rejects when
 * storage fails, leaving no record in the list.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  addCustomTemplate,
  MAX_CUSTOM_TEMPLATE_BYTES,
  MAX_CUSTOM_TEMPLATE_DIM_PX,
  type CustomTemplateDeviceStore,
  type CustomTemplateRecord,
  type PdfTemplateImporter,
} from '@/features/templates';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { BlobStore } from '@/storage';
import { PdfError } from './errors';
import { requestPassword } from './passwords';
import { openPdf } from './pdfjs';
import { looksLikePdf, normalizeRotation } from './preflight';

/** Longest sides tried in turn when a PNG is over `MAX_CUSTOM_TEMPLATE_BYTES` (photographic pages). */
export const TEMPLATE_DIM_LADDER: readonly number[] = [
  MAX_CUSTOM_TEMPLATE_DIM_PX,
  Math.round(MAX_CUSTOM_TEMPLATE_DIM_PX / Math.SQRT2),
  Math.round(MAX_CUSTOM_TEMPLATE_DIM_PX / 2),
];

export interface RenderedTemplate {
  readonly png: Blob;
  /** Page 1's displayed size in pt. */
  readonly naturalSize: { readonly w: number; readonly h: number };
}

/** Renders page 1 with its longest side at `maxDimPx` (a seam: Node tests have no canvas). */
export type TemplatePageRenderer = (
  doc: PDFDocumentProxy,
  maxDimPx: number,
) => Promise<RenderedTemplate>;

export interface PdfTemplateImporterDeps {
  readonly blobStore: Pick<BlobStore, 'put'>;
  readonly device: Pick<CustomTemplateDeviceStore, 'get' | 'set'>;
  readonly ids: IdFactory;
  readonly clock: Clock;
  readonly render?: TemplatePageRenderer;
}

interface ImportFailure {
  readonly ok: false;
  readonly errorKey: string;
}

const INVALID: ImportFailure = { ok: false, errorKey: 'pages.customTemplateInvalidType' };
const TOO_LARGE: ImportFailure = { ok: false, errorKey: 'pages.customTemplateTooLarge' };

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) reject(new PdfError('invalid'));
      else resolve(blob);
    }, 'image/png');
  });
}

/** pdf.js paints page 1 on a white canvas; the PNG keeps the page as printed (never inverted). */
export const renderTemplatePage: TemplatePageRenderer = async (doc, maxDimPx) => {
  const page = await doc.getPage(1);
  const canvas = document.createElement('canvas');
  try {
    const rotation = normalizeRotation(page.rotate);
    const unit = page.getViewport({ scale: 1, rotation });
    if (!(unit.width > 0 && unit.height > 0)) throw new PdfError('invalid');
    const scale = maxDimPx / Math.max(unit.width, unit.height);
    const viewport = page.getViewport({ scale, rotation });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await page.render({ canvas, viewport, intent: 'display' }).promise;
    return { png: await canvasToPng(canvas), naturalSize: { w: unit.width, h: unit.height } };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
};

function fileName(file: Blob, fallback: string): string {
  const name = (file as Partial<File>).name;
  return typeof name === 'string' && name.length > 0 ? name : fallback;
}

async function readBytes(file: Blob): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return null;
  }
}

export function createPdfTemplateImporter(deps: PdfTemplateImporterDeps): PdfTemplateImporter {
  const render = deps.render ?? renderTemplatePage;
  return async (file, name) => {
    const bytes = await readBytes(file);
    if (bytes === null || !looksLikePdf(bytes)) return INVALID;
    const filename = fileName(file, name);
    let rendered: RenderedTemplate | null = null;
    try {
      const opened = await openPdf(bytes, {
        onPassword: (wrong) => requestPassword({ filename, wrong }),
      });
      try {
        if (opened.doc.numPages < 1) return INVALID;
        for (const maxDim of TEMPLATE_DIM_LADDER) {
          const attempt = await render(opened.doc, maxDim);
          if (attempt.png.size <= MAX_CUSTOM_TEMPLATE_BYTES) {
            rendered = attempt;
            break;
          }
        }
      } finally {
        void opened.task.destroy().catch(() => undefined);
      }
    } catch {
      // Damaged, locked or cancelled at the password dialog: nothing was written.
      return INVALID;
    }
    if (rendered === null) return TOO_LARGE;
    const blob = await deps.blobStore.put(rendered.png, 'image/png');
    const record: CustomTemplateRecord = {
      id: deps.ids.newId(),
      name: name.trim() || filename.replace(/\.pdf$/iu, '').trim() || filename,
      blob,
      mime: 'image/png',
      bytes: rendered.png.size,
      sourceKind: 'pdf',
      naturalSize: { w: rendered.naturalSize.w, h: rendered.naturalSize.h },
      createdAt: deps.clock.now(),
    };
    await addCustomTemplate(deps.device, record);
    return { ok: true, record };
  };
}
