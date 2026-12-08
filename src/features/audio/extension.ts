import type {
  EngineExtension,
  EngineExtensionContext,
  EngineExtensionRegistry,
  Unsubscribe,
} from '@/engine/types';
import type { AudioService } from './constants';
import { mountAudioExtension } from './extensionRuntime';
import type { ReplayHost } from './replay';

export interface AudioInstallDeps {
  readonly extensions: EngineExtensionRegistry;
  readonly audio: AudioService;
  readonly replayHost?: ReplayHost;
}

export type AudioExtensionDeps = AudioInstallDeps;

export const createAudioExtension =
  (deps: AudioInstallDeps) =>
  (ctx: EngineExtensionContext): EngineExtension =>
    mountAudioExtension(ctx, deps);

export const install = (deps: AudioInstallDeps): Unsubscribe =>
  deps.extensions.register('b8.audio', createAudioExtension(deps));

export { install as installAudio };
