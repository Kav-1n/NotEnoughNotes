import { BALLPOINT_ID, createBallpoint } from '@/engine/builtin/ballpoint';
import type { AppServices } from '@/app/services';

export function installEditor(services: AppServices): () => void {
  const cleanups: (() => void)[] = [];
  // region B1b
  cleanups.push(services.tools.register(BALLPOINT_ID, createBallpoint));
  // endregion B1b
  // region B3
  // endregion B3
  // region B3s
  // endregion B3s
  // region B4
  // endregion B4
  // region B5
  // endregion B5
  // region B12
  // endregion B12
  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}
