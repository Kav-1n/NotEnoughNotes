import { en } from './en';
import type { editorStrings } from './editor';

/**
 * Every key the app can render: the core catalogue (`en.ts`, always in the library entry) plus the
 * editor catalogue (`editor.ts`, registered by `installEditor` when the editor route loads).
 */
export type StringCatalog = typeof en & typeof editorStrings;
export type StringKey = keyof StringCatalog;

/**
 * The live catalogue behind `t()`. It starts as the core catalogue; `registerStrings` merges more in.
 * It is sparse until the editor catalogue registers, so nothing indexes it directly: use `formatString`.
 * Exported from this module only for the registration test; `@/ui/strings` does not re-export it.
 */
export const catalog: StringCatalog = { ...en } as StringCatalog;

/**
 * Merges a lazily loaded catalogue (for example the editor's) into the live catalogue behind `t()`.
 * Idempotent for identical re-registration. Key uniqueness across catalogues is enforced by
 * `scripts/catalogue-guards.test.ts`, not at runtime.
 */
export function registerStrings(extra: Readonly<Record<string, string>>): void {
  Object.assign(catalog, extra);
}

const warnedMissing = new Set<string>();

function lookup(key: StringKey): string {
  const value: string | undefined = (catalog as Readonly<Record<string, string>>)[key];
  if (value !== undefined) return value;
  if (import.meta.env.DEV && !warnedMissing.has(key)) {
    warnedMissing.add(key);
    // Dev-only: a key from a lazily registered catalogue was used before that catalogue loaded.
    console.warn(`[strings] "${key}" is not registered; did library code use an editor-only key?`);
  }
  return key;
}

const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

/**
 * The one formatter behind `t()`, `tPlural()` and toasts: catalogue lookup (a dev warning once and the raw key as
 * fallback when the key is not registered yet), then `{name}` interpolation (an unknown name stays as written).
 * It does not type-check anything: callers must check keys and params themselves, as `t()` and `showToast`'s
 * overloads do.
 */
export function formatString(
  key: StringKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  const template = lookup(key);
  if (!params) return template;
  return template.replace(PLACEHOLDER_RE, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      const value = params[name];
      return value !== undefined ? String(value) : match;
    }
    return match;
  });
}

export type ExtractPlaceholders<S extends string> =
  S extends `${string}{${infer Name}}${infer Rest}` ? Name | ExtractPlaceholders<Rest> : never;

export type ParamsFor<K extends StringKey> =
  ExtractPlaceholders<StringCatalog[K]> extends never
    ? undefined
    : Readonly<Record<ExtractPlaceholders<StringCatalog[K]>, string | number>>;

export type StringKeyWithoutParams = {
  [K in StringKey]: ExtractPlaceholders<StringCatalog[K]> extends never ? K : never;
}[StringKey];

type KeysWithoutParams = StringKeyWithoutParams;

type KeysWithParams = Exclude<StringKey, KeysWithoutParams>;

const enPluralRules = new Intl.PluralRules('en-US');

/**
 * Resolves a string from the English catalog with compile-time placeholder checking.
 * Missing or extra params are TypeScript errors.
 */
export function t<K extends KeysWithoutParams>(key: K): StringCatalog[K];
export function t<K extends KeysWithParams>(
  key: K,
  params: Readonly<Record<ExtractPlaceholders<StringCatalog[K]>, string | number>>,
): string;
export function t(key: StringKey, params?: Readonly<Record<string, string | number>>): string {
  return formatString(key, params);
}

export interface PluralKeySet<
  KZero extends StringKey | undefined = undefined,
  KOne extends StringKey = StringKey,
  KOther extends StringKey = StringKey,
> {
  readonly zero?: KZero;
  readonly one: KOne;
  readonly other: KOther;
}

/**
 * Selects a pluralized catalog entry using `Intl.PluralRules('en-US')` without string concatenation.
 * If `forms.zero` is supplied and `count === 0`, uses `forms.zero`; otherwise selects `one` or `other`.
 */
export function tPlural(
  count: number,
  forms: {
    readonly zero?: StringKey;
    readonly one: StringKey;
    readonly other: StringKey;
  },
  extraParams?: Readonly<Record<string, string | number>>,
): string {
  const chosenKey: StringKey =
    count === 0 && forms.zero !== undefined
      ? forms.zero
      : enPluralRules.select(count) === 'one'
        ? forms.one
        : forms.other;
  return formatString(chosenKey, { count, ...extraParams });
}
