/**
 * B7's editor fills (R4): the `b7.pdf` `'editor.overlay'` fill wraps the PDF overlay (missing-blob labels, the
 * unlock placeholder, the external-link chip) in `React.lazy`, so the editor chunk holds no PDF UI and pdf.js still
 * loads only on the first PDF use. Registered from `installs.ts` region B7.
 */
import { lazy, Suspense, type JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import { loadPdfUi } from '@/features/pdf';

const PdfOverlay = lazy(async () => ({ default: (await loadPdfUi()).PdfOverlay }));

/** Draws beneath every other editor overlay: its labels sit on the page, under selection and text chrome. */
export const PDF_OVERLAY_ORDER = -10;

export function PdfOverlayFill({ engine }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <PdfOverlay engine={engine} />
    </Suspense>
  );
}

export { installPdfE2eHooks } from './e2e';
