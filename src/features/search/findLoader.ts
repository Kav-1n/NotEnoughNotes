import { createLazyModule } from '@/lib/lazy';
import type * as FindExtensionModule from './extension';

const findMod = createLazyModule<typeof FindExtensionModule>(
  () => import('./extension'),
  (mod) =>
    typeof mod === 'object' &&
    mod !== null &&
    typeof (mod as { mountFindRuntime?: unknown }).mountFindRuntime === 'function',
);

export function peekFindExtension(): typeof FindExtensionModule | null {
  return findMod.peek();
}

export function loadFindExtension(): Promise<typeof FindExtensionModule | null> {
  return findMod.load();
}
