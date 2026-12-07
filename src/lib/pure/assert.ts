/**
 * Throws an `Error` if `condition` is falsy, narrowing the type for callers.
 * Pure ES2023 helper (no DOM, no Node) compiled under `tsconfig.ink.json`.
 */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Invariant failed: ${message}`);
  }
}

/**
 * Exhaustiveness check for discriminated unions.
 */
export function assertNever(value: never, description = 'unexpected value'): never {
  throw new Error(`Exhaustiveness check failed (${description}): ${String(value)}`);
}
