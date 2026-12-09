import type {
  EngineExtension,
  EngineExtensionContext,
  EngineExtensionRegistry,
  Unsubscribe,
} from '@/engine/types';
import type { AudioService } from './constants';
import type { ReplayHost } from './replay';

export interface AudioInstallDeps {
  readonly extensions: EngineExtensionRegistry;
  readonly audio: AudioService;
  readonly replayHost?: ReplayHost;
}

export type AudioExtensionDeps = AudioInstallDeps;

export const createAudioExtension =
  (deps: AudioInstallDeps) =>
  (ctx: EngineExtensionContext): EngineExtension => {
    let off = false;
    let inner: EngineExtension | null = null;
    void import('./extensionRuntime')
      .then((m) => {
        if (!off) inner = m.mountAudioExtension(ctx, deps);
      })
      .catch(() => undefined);
    return {
      destroy() {
        off = true;
        inner?.destroy();
      },
    };
  };

export const install = (deps: AudioInstallDeps): Unsubscribe =>
  deps.extensions.register('b8.audio', createAudioExtension(deps));

export { install as installAudio };
