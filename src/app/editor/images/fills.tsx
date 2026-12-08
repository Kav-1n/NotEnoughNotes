/** Thin `React.lazy` wrapper around B6's crop overlay (editor-only UI); never deep-imports the feature. */
import { lazy, Suspense, type JSX } from 'react';
import { loadImagesUi } from '@/features/images';
import type { SlotMap } from '@/app/slots';

const CropOverlay = lazy(async () => ({ default: (await loadImagesUi()).CropOverlay }));

export function ImagesOverlayFill({ engine }: SlotMap['editor.overlay']): JSX.Element {
  return (
    <Suspense fallback={null}>
      <CropOverlay engine={engine} />
    </Suspense>
  );
}
