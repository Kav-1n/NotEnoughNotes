// Sections' editor-only keys need the editor catalogue (Test Pad, B3's dock settings).
import '@/ui/strings/registerEditor';
export {
  SettingsScreen as default,
  SettingsScreen,
  SETTINGS_SECTION_META,
  resolveSettingsSection,
  visibleSettingsSections,
} from './SettingsScreen';
export {
  SettingsCard,
  SettingsRow,
  SettingsSwitchRow,
  SettingsSegmentedRow,
  SettingsSliderRow,
  SettingsFootnote,
} from './primitives';
export { SETTINGS_SLOTS, SettingsSectionSlot, useHasSettingsFill } from './slot';
export { hydrateTheme, persistTheme, writeThemeHint, THEME_HINT_KEY } from './themePersistence';
export { parseNewNotebookDefaults, writeNewNotebookDefaults } from './defaults';
export { getAppVersion } from './version';
