import { IMAGE_EXTENSIONS, IMAGE_MIME_TYPES } from './constants';

/**
 * The MIME type to treat `file` as: its own, or one derived from the extension when it is empty. Only the table's
 * own keys count, so a name such as `x.__proto__` or `x.constructor` gets `null`, not an inherited value (S1-F3).
 */
export function acceptedImageMime(
  file: Pick<Blob, 'type'> & { readonly name?: string },
): string | null {
  const type = file.type.toLowerCase();
  if ((IMAGE_MIME_TYPES as readonly string[]).includes(type)) return type;
  if (type !== '') return null;
  const ext = file.name?.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(IMAGE_EXTENSIONS, ext) ? (IMAGE_EXTENSIONS[ext] ?? null) : null;
}

/** `accepts` of the paste source: true when any type is an accepted image MIME type. */
export function acceptsImageTypes(types: readonly string[]): boolean {
  return types.some((t) => (IMAGE_MIME_TYPES as readonly string[]).includes(t.toLowerCase()));
}
