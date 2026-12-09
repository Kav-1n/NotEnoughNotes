import type { JSX } from 'react';
import type { SettingsSection } from '../router';
import { Slot, useSlotFills, type SlotName } from '../slots';

/**
 * Per-section extension slots (B13 §2, R5).
 * Wave-3b features register their Settings cards via `registerSlotFill(SETTINGS_SLOTS[section], …)`.
 */
export const SETTINGS_SLOTS = {
  general: 'settings.general',
  pencil: 'settings.pencil',
  gestures: 'settings.gestures',
  toolbar: 'settings.toolbar',
  sync: 'settings.sync',
  recognition: 'settings.recognition',
  help: 'settings.help',
  about: 'settings.about',
} as const satisfies Readonly<Record<SettingsSection, SlotName>>;

export type SettingsSlotName = (typeof SETTINGS_SLOTS)[SettingsSection];

export function useHasSettingsFill(section: SettingsSection): boolean {
  return useSlotFills(SETTINGS_SLOTS[section]).length > 0;
}

export function SettingsSectionSlot({
  section,
}: {
  readonly section: SettingsSection;
}): JSX.Element {
  return <Slot name={SETTINGS_SLOTS[section]} />;
}
