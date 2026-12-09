import {
  formatString,
  registerStrings,
  type ExtractPlaceholders,
  type StringKey,
} from '@/ui/strings';

/**
 * Onboarding & Welcome notebook string catalogue (P1 lazy catalogue rule, B13 R11).
 * Registered into the live catalogue when onboarding or the Welcome seed loads.
 * Every key carries a `// src:` provenance comment.
 */
export const onboardingStrings = {
  // src: docs/design/screens/10-onboarding.md §2
  'onboarding.mastheadSubtitle': 'Learn five quiet shortcuts right on this page—or skip anytime.',
  // src: docs/design/screens/10-onboarding.md §2
  'onboarding.typoWord': 'typooo',
  // src: docs/design/screens/10-onboarding.md §2
  'onboarding.secretNote': 'Secret note: Made by Kav1n · 100% free & offline',
  /*
   * Frozen Welcome seed text (welcome-v1). ADR-0003 §1: a shipped seed never changes. These two
   * strings build Exercise 4 on the seeded Welcome page 2; editing them changes the seed bytes and
   * fails the golden SHA-256 in welcomeSeed.test.ts. The exercises card shows the live en.ts
   * `onboarding.ex4Title` / `onboarding.ex4Hint` instead. New note wording needs a Welcome v2 seed
   * (new seed id, client id, notebook and page ids).
   */
  // src: docs/design/ia.md §8, v1 onboarding.ex4Title (frozen welcome-v1 seed, ADR-0003 §1)
  'onboarding.seedV1Ex4Title': 'Draw a rough circle and pause briefly',
  // src: docs/design/ia.md §8, v1 onboarding.ex4Hint (frozen welcome-v1 seed, ADR-0003 §1)
  'onboarding.seedV1Ex4Hint':
    'Hold your tip still for half a second to snap clean lines, rectangles, and circles — or use the Shapes tool.',
  // src: docs/design/screens/10-onboarding.md §2
  'onboarding.allDone': 'All 5 exercises done — keep writing here or open your Library.',
  // src: docs/task-specs/B13.md §11.3
  'onboarding.exercisesListLabel': 'Welcome exercises',
  // src: docs/task-specs/B13.md §11.2
  'onboarding.ex2Passed': 'Undo & Redo work ✓',
  // src: docs/task-specs/B13.md §11.2
  'onboarding.ex3Passed': 'Scribble to erase works ✓',
  // src: docs/task-specs/B13.md §11.2
  'onboarding.ex4Passed': 'Draw & hold shape snap works ✓',
  // src: docs/task-specs/B13.md §11.2
  'onboarding.ex5Passed': 'Pinch to zoom works ✓',
  // src: docs/task-specs/B13.md §11.3
  'onboarding.ex3Action': 'Erase typo',
  // src: docs/task-specs/B13.md §11.3
  'onboarding.ex4Action': 'Snap circle',
  // src: docs/task-specs/reviews/B13-fix.md ruling 11
  'onboarding.startWritingCta': 'Start writing',
} as const;

export type OnboardingStringKey = keyof typeof onboardingStrings;

type OnboardingKeysWithoutParams = {
  [K in OnboardingStringKey]: ExtractPlaceholders<(typeof onboardingStrings)[K]> extends never
    ? K
    : never;
}[OnboardingStringKey];

type OnboardingKeysWithParams = Exclude<OnboardingStringKey, OnboardingKeysWithoutParams>;

registerStrings(onboardingStrings);

export function tOnboarding<K extends OnboardingKeysWithoutParams>(
  key: K,
): (typeof onboardingStrings)[K];
export function tOnboarding<K extends OnboardingKeysWithParams>(
  key: K,
  params: Readonly<Record<ExtractPlaceholders<(typeof onboardingStrings)[K]>, string | number>>,
): string;
export function tOnboarding(
  key: OnboardingStringKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  return formatString(key as unknown as StringKey, params);
}
