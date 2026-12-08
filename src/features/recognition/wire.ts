/**
 * The recognition wiring (B10 items 9 and 11): the client facade (`services.recognition`) and the Settings card.
 * `bootRecognition` loads this chunk with `import()` right after step 7, and the editor installer imports it
 * statically (`ensureRecognition`), so Convert works on a deep link before the chunk would have arrived. Once per boot.
 */
import { recognitionBoot, type RecognitionBoot } from './boot';
import { createRecognitionClient } from './client';
import type { RecognitionClient } from './types';
import { bindRecognitionCard } from './ui/bindCard';

/** Sets `services.recognition` and fills the Settings slot, once per boot; `undefined` after the boot's cleanup. */
export function wireRecognition(boot: RecognitionBoot): RecognitionClient | undefined {
  const { services, options } = boot;
  if (boot.disposed) return undefined;
  if (boot.off !== null) return services.recognition;
  const { win } = options;
  const recognition = createRecognitionClient({
    device: services.device,
    scheduler: services.scheduler,
    clock: services.clock,
    createWorker: options.createWorker,
    // Every model and ORT file comes from our origin's `BASE_URL` (B10 item 8, R5).
    baseUrl: new URL(import.meta.env.BASE_URL, win.location.href).href,
    online: () => win.navigator.onLine,
    caches: win.caches ?? null,
    store: services.store,
    docStore: services.docStore,
    model: services.model,
    library: services.library,
    session: services.session,
    idle: services.idle,
    // Read live: the runtime asks for the index holder when it loads, after both wires landed.
    get search() {
      return services.search;
    },
  });
  services.recognition = recognition;
  const unregister = options.registerCard(bindRecognitionCard(recognition));
  boot.off = () => {
    unregister();
    recognition.dispose();
    if (services.recognition === recognition) delete services.recognition;
  };
  return recognition;
}

/** `services.recognition` for the editor installer: wires the live boot now if its chunk has not arrived yet. */
export function ensureRecognition(): RecognitionClient | undefined {
  const boot = recognitionBoot();
  return boot === null ? undefined : wireRecognition(boot);
}
