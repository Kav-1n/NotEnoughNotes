/** Thin `React.lazy` wrapper around B6's crop overlay (editor-only UI); never deep-imports the feature. */
import { lazy, Suspense, useEffect, type JSX } from 'react';
import { useServices } from '@/app/services/context';
import { installImagesHooks } from './e2e';
import { loadImagesUi } from '@/features/images';
import type { SlotMap } from '@/app/slots';

const CropOverlay = lazy(async () => ({ default: (await loadImagesUi()).CropOverlay }));

export function ImagesOverlayFill({ engine }: SlotMap['editor.overlay']): JSX.Element {
  const services = useServices();
  useEffect(() => installImagesHooks(engine, services.blobStore), [engine, services.blobStore]);
  return (
    <Suspense fallback={null}>
      <CropOverlay engine={engine} />
    </Suspense>
  );
}
