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
