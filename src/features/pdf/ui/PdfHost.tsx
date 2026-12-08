import { lazy, Suspense, useSyncExternalStore, type JSX } from 'react';
import { isPdfHostActive, subscribePdfHostActive } from '../runtime';

const PdfHostUi = lazy(async () => ({ default: (await import('./PdfHostUi')).PdfHostUi }));

/**
 * The `b7.pdfHost` `'app.overlay'` fill (B7 items 1 to 3). It is in the library entry, so it renders nothing and loads
 * nothing until the PDF host store first has something to show; then its lazy UI (password dialog, import pills)
 * stays mounted for the rest of the session.
 */
export function PdfHost(): JSX.Element | null {
  const active = useSyncExternalStore(subscribePdfHostActive, isPdfHostActive, isPdfHostActive);
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <PdfHostUi />
    </Suspense>
  );
}
