declare const __NEN_APP_VERSION__: string;

/**
 * Typed app version helper (B13 §9.1, R9).
 * Uses Vite's `__NEN_APP_VERSION__` define rather than importing `package.json`.
 */
export function getAppVersion(): string {
  return typeof __NEN_APP_VERSION__ === 'string' && __NEN_APP_VERSION__.length > 0
    ? __NEN_APP_VERSION__
    : '0.1.0';
}
