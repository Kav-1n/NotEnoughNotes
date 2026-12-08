import type { Engine } from '@/engine';
import type { Unsubscribe } from '@/engine/types';
import type { AudioSnapshot } from './constants';

export interface EngineAudioBinding {
  getSnapshot(): AudioSnapshot;
  subscribe(cb: () => void): Unsubscribe;
}

const FALLBACK: AudioSnapshot = {
  notebookId: '',
  state: { kind: 'idle' },
  hasLiveRecordings: false,
  recordings: [],
  strokeTicks: [],
  replayRedrawCount: 0,
  lastReplayRedrawMs: 0,
};

const bindings = /* @__PURE__ */ new WeakMap<Engine, EngineAudioBinding>();

export const bindEngineAudio = (engine: Engine, b: EngineAudioBinding): void => {
  bindings.set(engine, b);
};
export const unbindEngineAudio = (engine: Engine): void => {
  bindings.delete(engine);
};
export const audioStateOf = (engine: Engine): AudioSnapshot =>
  bindings.get(engine)?.getSnapshot() ?? FALLBACK;
export const subscribeAudio = (engine: Engine, cb: () => void): Unsubscribe =>
  bindings.get(engine)?.subscribe(cb) ?? (() => undefined);
