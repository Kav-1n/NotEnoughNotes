export type { AudioService, AudioServiceDeps } from './constants';
export { createAudioService } from './service';

export function loadAudioUi() {
  return import('./ui');
}
