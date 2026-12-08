import { lazy, Suspense, type JSX } from 'react';
import { loadLibraryCoverThumbnail } from '@/features/templates/boot';

const LazyLibraryCoverThumbnail = lazy(() =>
  loadLibraryCoverThumbnail().then((m) => ({ default: m.LibraryCoverThumbnail })),
);

export function LibraryCoverThumbnailFill(props: { readonly notebookId: string }): JSX.Element {
  return (
    <Suspense fallback={null}>
      <LazyLibraryCoverThumbnail {...props} />
    </Suspense>
  );
}
