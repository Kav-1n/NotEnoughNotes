import { createActionRegistry } from '../actions';
import { plainBackground } from '../builtin/plainBackground';
import {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from './registries';

export function createEditorRegistries() {
  const backgrounds = createBackgroundRegistry();
  backgrounds.register('template', plainBackground);
  return {
    actions: createActionRegistry(),
    tools: createToolRegistry(),
    backgrounds,
    items: createItemKindRegistry(),
    strokeFilters: createStrokeFilterRegistry(),
    extensions: createEngineExtensionRegistry(),
  };
}
