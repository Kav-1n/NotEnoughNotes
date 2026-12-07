export const COVERS = {
  lavender: { color: 'var(--nen-lavender-500)', name: 'library.coverLavender' },
  obsidian: { color: 'var(--ink-obsidian)', name: 'library.coverObsidian' },
  teal: { color: 'var(--ink-teal)', name: 'library.coverTeal' },
  ivory: { color: 'var(--paper-surface)', name: 'library.coverIvory' },
  forest: { color: 'var(--ink-forest)', name: 'library.coverForest' },
  crimson: { color: 'var(--ink-crimson)', name: 'library.coverCrimson' },
} as const;

export type CoverId = keyof typeof COVERS;
export type Cover = { kind: 'page1' } | { kind: 'palette'; id: CoverId };

export function readCover(value: unknown): Cover {
  if (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'palette' &&
    'id' in value &&
    typeof value.id === 'string' &&
    Object.hasOwn(COVERS, value.id)
  ) {
    return { kind: 'palette', id: value.id as CoverId };
  }
  return { kind: 'page1' };
}
