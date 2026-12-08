/**
 * Structural fake of the app keymap (`Keymap` in `src/app/keyboard/lazyKeymap.ts`, B12 item 6) for
 * `TestServices.keymap`: the platform, no listeners, no conflicts and Escape owners that nothing consults. `src/test` never imports `src/app`;
 * `services.test.tsx` asserts mutual assignability through `TestServices`/`AppServices`. Keymap behaviour tests drive
 * the real `createLazyKeymap` and `createKeyHandler` over a fake target instead.
 */
export type TestKeymapPlatform = 'apple' | 'other';

export interface TestKeymapConflict {
  readonly chord: string;
  readonly ids: readonly [string, string];
}

export interface TestKeymap {
  readonly platform: TestKeymapPlatform;
  conflicts(): readonly TestKeymapConflict[];
  registerEscapeOwner(owns: () => boolean): () => void;
  dispose(): void;
}

export function createTestKeymap(platform: TestKeymapPlatform = 'apple'): TestKeymap {
  return {
    platform,
    conflicts: () => [],
    registerEscapeOwner: () => () => undefined,
    dispose: () => undefined,
  };
}
