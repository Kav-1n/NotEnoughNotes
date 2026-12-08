/** Joins CSS module class names; CSS module keys are typed `string | undefined`, and `false` skips a class. */
export function cx(...names: readonly (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
