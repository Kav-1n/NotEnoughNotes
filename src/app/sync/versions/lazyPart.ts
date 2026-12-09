import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const nothing = (): null => null;

/**
 * `React.lazy` that renders nothing when its chunk cannot load (offline before the service worker cached it, or a
 * deploy removed it), so Settings and the overlay slot never crash because a B11v chunk is missing. Render it inside
 * a `<Suspense>`.
 */
export function lazyOrNothing<P extends object>(
  load: () => Promise<ComponentType<P>>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy<ComponentType<P>>(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: nothing };
    }
  });
}
