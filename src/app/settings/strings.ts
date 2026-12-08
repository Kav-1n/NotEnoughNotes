import type { IconName } from '@/ui/icons';
import type { ToastTone } from '@/ui/overlays';
import {
  formatString,
  registerStrings,
  type ExtractPlaceholders,
  type StringKey,
} from '@/ui/strings';
import { showToast, type ToastActionInput } from '../status';

/**
 * Settings-route string catalogue (P1 lazy catalogue rule, B13 R11).
 * Registered into the live `t()` catalogue when the lazy Settings chunk loads, so these keys add
 * zero bytes to the library initial JS bundle. Every key carries a `// src:` provenance comment.
 */
export const settingsStrings = {
  // src: docs/design/screens/11-settings.md §1
  'settings.back': 'Settings',
  // src: docs/design/screens/11-settings.md §1
  'settings.navLabel': 'Settings sections',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.themeSystem': 'System',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.themeLight': 'Light',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.themeDark': 'Dark',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.reduceTransparencySub': 'Use solid surfaces instead of translucent glass.',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.newNotebookDefaults': 'New notebook defaults',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.defaultSize': 'Default size',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.defaultTemplate': 'Default template',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.defaultPaper': 'Default paper',
  // src: docs/task-specs/B13.md §3.4
  'settings.customSizeApply': 'Apply',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.tipsSwitch': 'Contextual tips',
  // src: docs/design/screens/11-settings.md §2.1
  'settings.tipsSwitchSub': 'Show quiet one-time hints for gestures and shortcuts.',
  // src: docs/task-specs/B13.md §6
  'settings.textDefaultsHeading': 'Text defaults',
  // src: docs/design/screens/11-settings.md §2.5
  'settings.storageUsageLabel': 'Local storage usage',
  // src: docs/design/screens/11-settings.md §2.5
  'settings.storageUsageValue': '{used} used of {quota} available',
  // src: docs/task-specs/B13.md §7
  'settings.storageUsageUnavailable': 'Storage usage is unavailable in this browser.',
  // src: docs/design/screens/11-settings.md §2.5
  'settings.storageProtectionLabel': 'Storage protection',
  // src: docs/task-specs/B13.md §7
  'settings.protectionGrantedToast': 'Storage protection granted.',
  // src: docs/task-specs/B13.md §7
  'settings.protectionDeniedToast':
    'Safari did not grant storage protection. Adding to your Home Screen helps.',
  // src: docs/task-specs/B13.md §7
  'settings.appUpdatesHeading': 'App updates',
  // src: docs/task-specs/B13.md §7
  'settings.checkForUpdates': 'Check for updates',
  // src: docs/task-specs/B13.md §7
  'settings.updateFound': 'Update available. Reload when ready to switch to the new version.',
  // src: docs/task-specs/B13.md §7
  'settings.updateUpToDate': 'NotEnoughNotes is up to date.',
  // src: docs/task-specs/B13.md §7
  'settings.updateOffline': 'Connect to the internet to check for updates.',
  // src: docs/task-specs/B13.md §7
  'settings.updateUnsupported': 'Automatic updates are unavailable in this browser.',
  // src: docs/design/screens/11-settings.md §2.7
  'settings.helpSection': 'Help',
  // src: docs/design/screens/11-settings.md §2.8
  'settings.version': 'Version {version}',
  // src: docs/task-specs/B13.md §9
  'settings.licensesSearch': 'Filter open-source packages…',
  // src: docs/task-specs/B13.md §9
  'settings.noLicenses': 'No packages match “{query}”.',
  // src: docs/task-specs/B13.md §9
  'settings.licensesCount': '{count} packages',
  // src: docs/task-specs/B13.md R10
  'settings.testPadEquivalents':
    'Keyboard & button equivalents: ⌘Z Undo, ⇧⌘Z Redo, or use the buttons below.',
  // src: docs/task-specs/B13.md R10
  'settings.testPadUndo': 'Undo',
  // src: docs/task-specs/B13.md R10
  'settings.testPadRedo': 'Redo',
  // src: docs/task-specs/B13.md §5.2
  'settings.testPadDetected': '{gesture} detected',
  // src: docs/task-specs/reviews/B13-fix.md ruling 13
  'settings.licensesLoadError': "Couldn't load open-source licences.",
  // src: docs/task-specs/reviews/B13-fix.md ruling 13
  'settings.licensesRetry': 'Retry',
  // src: docs/task-specs/reviews/B13-fix.md ruling 14
  'settings.protectionError': "Couldn't update storage protection.",
  // src: docs/task-specs/reviews/B13-fix.md ruling 14
  'settings.updateError': "Couldn't check for updates.",
  // src: docs/task-specs/reviews/B13-fix.md ruling 16
  'settings.testPadSurfaceLabel': 'Gesture test area',
  // src: docs/task-specs/reviews/B13-fix.md ruling 16
  'settings.testPadChipsLabel': 'Recognised gestures',
  // src: docs/task-specs/reviews/B13-fix.md ruling 16
  'settings.resetGesturesToast': 'Gestures reset to defaults.',
} as const;

export type SettingsStringKey = keyof typeof settingsStrings;

type SettingsKeysWithoutParams = {
  [K in SettingsStringKey]: ExtractPlaceholders<(typeof settingsStrings)[K]> extends never
    ? K
    : never;
}[SettingsStringKey];

type SettingsKeysWithParams = Exclude<SettingsStringKey, SettingsKeysWithoutParams>;

registerStrings(settingsStrings);

export function tSettings<K extends SettingsKeysWithoutParams>(key: K): (typeof settingsStrings)[K];
export function tSettings<K extends SettingsKeysWithParams>(
  key: K,
  params: Readonly<Record<ExtractPlaceholders<(typeof settingsStrings)[K]>, string | number>>,
): string;
export function tSettings(
  key: SettingsStringKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  return formatString(key as unknown as StringKey, params);
}

/**
 * Type-safe toast helper for lazy Settings strings registered above (B13-fix ruling 14).
 */
export function showSettingsToast(options: {
  readonly key: SettingsKeysWithoutParams;
  readonly tone?: ToastTone;
  readonly icon?: IconName;
  readonly durationMs?: number;
  readonly action?: ToastActionInput;
}): () => void {
  return showToast(options as unknown as Parameters<typeof showToast>[0]);
}
