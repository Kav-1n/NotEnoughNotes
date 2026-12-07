/** Public surface of `engine/registries` (no engine core; compose imports it eagerly). */
export {
  createBackgroundRegistry,
  createEngineExtensionRegistry,
  createItemKindRegistry,
  createStrokeFilterRegistry,
  createToolRegistry,
} from './registries';
export type { RegistryOptions } from './registries';
export type {
  BackgroundEnv,
  BackgroundFactory,
  BackgroundKind,
  Ctx2D,
  EngineExtension,
  EngineExtensionContext,
  EngineExtensionFactory,
  EngineExtensionRegistry,
  ExportEnv,
  ExportItem,
  Frame,
  ItemEnv,
  ItemKind,
  ItemKindRegistry,
  ItemMount,
  MeasuredTextRun,
  PageBackground,
  PageBackgroundRegistry,
  PageRecord,
  PageTone,
  RegisterAsset,
  StrokeEndCandidate,
  StrokeEndFilter,
  StrokeFilterFactory,
  StrokeFilterRegistry,
  TileView,
  Tool,
  ToolContext,
  ToolFactory,
  ToolId,
  ToolRegistry,
} from '../types';

export { createEditorRegistries } from './editorRegistries';
