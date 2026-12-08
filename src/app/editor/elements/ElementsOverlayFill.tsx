/**
 * Lazy `editor.overlay` fill for the Elements picker (`b3e.elementsOverlay`).
 *
 * Loads `ElementsPopover` on demand via `import('./ElementsPopover')` only when opened.
 * Safely handles B14's `vite:preloadError` behaviour where a failed `import()` can resolve to
 * `undefined`: closes cleanly, throws nothing, and leaves the editor working.
 */
import { useEffect, useState, type ComponentType, type JSX } from 'react';
import type { SlotMap } from '@/app/slots';
import type { ElementsPopoverProps } from './ElementsPopover';
import { closeElementsPopover, useElementsUiState } from './store';

export interface ElementsPopoverModule {
  readonly ElementsPopover: ComponentType<ElementsPopoverProps>;
}

export type ElementsPopoverLoader = () => Promise<ElementsPopoverModule | undefined>;

const defaultLoader: ElementsPopoverLoader = () => import('./ElementsPopover');

export type ElementsOverlayFillProps = SlotMap['editor.overlay'] & {
  /** Test seam for simulating a failed or `undefined` lazy chunk load (B14 `vite:preloadError`). */
  readonly loadModule?: ElementsPopoverLoader;
};

export function ElementsOverlayFill({
  engine,
  widthClass,
  hand,
  loadModule = defaultLoader,
}: ElementsOverlayFillProps): JSX.Element | null {
  const { open } = useElementsUiState();
  const [Loaded, setLoaded] = useState<ComponentType<ElementsPopoverProps> | null>(null);

  useEffect(() => {
    if (!open || Loaded !== null) {
      return;
    }
    let cancelled = false;
    void Promise.resolve()
      .then(() => loadModule())
      .then((mod) => {
        if (cancelled) return;
        const Comp = mod?.ElementsPopover;
        if (typeof Comp !== 'function') {
          closeElementsPopover();
          return;
        }
        setLoaded(() => Comp);
      })
      .catch(() => {
        if (!cancelled) {
          closeElementsPopover();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, Loaded, loadModule]);

  if (!open || Loaded === null) {
    return null;
  }

  return <Loaded engine={engine} widthClass={widthClass} hand={hand} />;
}
