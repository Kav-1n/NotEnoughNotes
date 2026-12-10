import { createLazyModule } from '@/lib/lazy';
import type * as ConvertModule from './convert';

const convertMod = createLazyModule<typeof ConvertModule>(
  () => import('./convert'),
  (mod) =>
    typeof mod === 'object' &&
    mod !== null &&
    typeof (mod as { createConvertController?: unknown }).createConvertController === 'function',
);

export function peekConvert(): typeof ConvertModule | null {
  return convertMod.peek();
}

export function loadConvert(): Promise<typeof ConvertModule | null> {
  return convertMod.load();
}
