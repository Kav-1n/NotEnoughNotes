/** Thin `React.lazy` wrapper around B6's crop overlay (editor-only UI); never deep-imports the feature. */
import { lazy, Suspense, useEffect, type JSX } from 'react';
import { useServices } from '@/app/services/context';
import { loadImagesUi } from '@/features/images';
import type { SlotMap } from '@/app/slots';

const CropOverlay = lazy(async () => ({ default: (await loadImagesUi()).CropOverlay }));

export function ImagesOverlayFill({ engine }: SlotMap['editor.overlay']): JSX.Element {
  const services = useServices();
  useEffect(() => {
    if (import.meta.env.MODE !== 'e2e') return undefined;
    let active = true;
    let dispose: (() => void) | undefined;
    void import('./e2e').then(({ installImagesHooks }) => {
      if (active) dispose = installImagesHooks(engine, services.blobStore);
    });
    return () => {
      active = false;
      dispose?.();
    };
  }, [engine, services.blobStore]);
  return (
    <Suspense fallback={null}>
      <CropOverlay engine={engine} />
    </Suspense>
  );
}
