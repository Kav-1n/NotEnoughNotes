/**
 * Pure matching between the user's default template and the New notebook sheet's Template chips
 * (T12b).
 *
 * `NotebookDefaults.template` is stored as `unknown` and comes in the shapes that
 * `parseTemplateSpec` (`src/features/templates/procedural.ts`) accepts: a kind string (`'grid'`), a
 * short object (`{ kind: 'lined' }`), a full procedural spec (`{ kind, spacing, showMargin,
 * lineTint, ... }`) or a custom spec (`{ kind: 'custom', customId, ... }`). The chips carry either
 * the short base values (`templates.ts`) or the fuller values the templates boot registers, so the
 * sheet matches on identity (kind, plus `customId` for custom templates), never on the whole value.
 * The catalogue offers one chip per kind and one per custom template, so identity is unambiguous.
 *
 * Library code only: this module imports nothing, so the library bundle never pulls in editor-side
 * templates modules (ADR-0002, `scripts/check-bundle.ts`).
 */

export interface TemplateChip {
  readonly id: string;
  readonly value: unknown;
}

export interface TemplateIdentity {
  readonly kind: string;
  readonly customId?: string;
}

/** The kind (and custom id) a template value names, or `null` when it names none. */
export function templateIdentity(value: unknown): TemplateIdentity | null {
  if (typeof value === 'string') {
    return value === '' || value === 'custom' ? null : { kind: value };
  }
  if (typeof value !== 'object' || value === null || !('kind' in value)) return null;
  const { kind } = value;
  if (typeof kind !== 'string' || kind === '') return null;
  if (kind !== 'custom') return { kind };
  const customId = 'customId' in value ? value.customId : undefined;
  return typeof customId === 'string' && customId !== '' ? { kind, customId } : null;
}

/**
 * The id of the chip that offers `template`, or `null` when no chip does (an unknown kind, a deleted
 * custom template, or a kind the catalogue has not registered yet).
 */
export function matchTemplateChip(
  chips: readonly TemplateChip[],
  template: unknown,
): string | null {
  const wanted = templateIdentity(template);
  if (wanted === null) return null;
  const chip = chips.find((item) => {
    const offered = templateIdentity(item.value);
    return offered?.kind === wanted.kind && offered.customId === wanted.customId;
  });
  return chip?.id ?? null;
}

/**
 * The chip the sheet shows as selected: the one the user picked, while the catalogue offers it,
 * else the chip of the default template, else none. Deriving it on every render lets the selection
 * follow a catalogue that registers or changes while the sheet is open, without undoing a pick.
 */
export function resolveTemplateChip(
  chips: readonly TemplateChip[],
  picked: string | null,
  defaultId: string | null,
): string | null {
  return picked !== null && chips.some((item) => item.id === picked) ? picked : defaultId;
}

/**
 * The template Create stores. While the default's chip is selected (or none is), that is exactly the
 * stored default, so a variant such as wide spacing is never replaced by the chip's catalogue value.
 * Any other chip stores its own value.
 */
export function templateForCreate(
  selected: TemplateChip | undefined,
  defaultId: string | null,
  defaultTemplate: unknown,
): unknown {
  return selected === undefined || selected.id === defaultId ? defaultTemplate : selected.value;
}
