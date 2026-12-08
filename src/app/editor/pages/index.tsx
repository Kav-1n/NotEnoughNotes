import { lazy, Suspense, type JSX } from 'react';
import { loadLibraryCoverThumbnail, loadTemplatesUi } from '@/features/templates/boot';
import type { SlotMap } from '@/app/slots';

const LazyPageIndicatorPill = lazy(() =>
  loadTemplatesUi().then((m) => ({ default: m.PageIndicatorPill })),
);
const LazyAddPageEndCard = lazy(() =>
  loadTemplatesUi().then((m) => ({ default: m.AddPageEndCard })),
);
const LazyPagesOverlay = lazy(() => loadTemplatesUi().then((m) => ({ default: m.PagesOverlay })));
const LazyLibraryCoverThumbnail = lazy(() =>
  loadLibraryCoverThumbnail().then((m) => ({ default: m.LibraryCoverThumbnail })),
);

export function PageIndicatorSlotFill(props: SlotMap['editor.pageIndicator']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LazyPageIndicatorPill {...props} />
    </Suspense>
  );
}

export function ColumnFooterSlotFill(props: SlotMap['editor.columnFooter']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LazyAddPageEndCard {...props} />
    </Suspense>
  );
}

export function PagesOverlaySlotFill(props: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LazyPagesOverlay {...props} />
    </Suspense>
  );
}

export function LibraryCoverThumbnailFill(props: { readonly notebookId: string }): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LazyLibraryCoverThumbnail {...props} />
    </Suspense>
  );
}
