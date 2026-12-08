import type { Engine, EngineExtensionContext } from '@/engine';

const contexts = new WeakMap<Engine, EngineExtensionContext>();

export function registerOnboardingEngineContext(ctx: EngineExtensionContext): void {
  contexts.set(ctx.engine, ctx);
}

export function unregisterOnboardingEngineContext(engine: Engine): void {
  contexts.delete(engine);
}

export function getOnboardingEngineContext(engine: Engine): EngineExtensionContext | undefined {
  return contexts.get(engine);
}
