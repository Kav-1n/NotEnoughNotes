import { en, type StringKey } from './en';

export type StringCatalog = typeof en;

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
  const template: string = en[key];
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      const value = params[name];
      return value !== undefined ? String(value) : match;
    }
    return match;
  });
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
  const merged: Record<string, string | number> = { count, ...extraParams };
  const template: string = en[chosenKey];
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(merged, name)) {
      const value = merged[name];
      return value !== undefined ? String(value) : match;
    }
    return match;
  });
}
