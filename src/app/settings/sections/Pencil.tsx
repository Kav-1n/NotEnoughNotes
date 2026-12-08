import type { JSX } from 'react';
import { HoverPreviewRows, WritingHandRows } from '../../editor/tools/settings';
import { OneFingerDragRowGroup, PencilActionRows } from '../../keyboard/SettingsRows';
import { SettingsCard } from '../primitives';
import styles from '../Settings.module.css';

export default function PencilSection(): JSX.Element {
  return (
    <div className={styles.sectionStack}>
      <SettingsCard testId="settings-pencil-one-finger">
        <OneFingerDragRowGroup />
      </SettingsCard>
      <SettingsCard padded testId="settings-pencil-hover">
        <HoverPreviewRows />
      </SettingsCard>
      <SettingsCard padded testId="settings-pencil-hand">
        <WritingHandRows />
      </SettingsCard>
      <SettingsCard testId="settings-pencil-actions">
        <PencilActionRows />
      </SettingsCard>
    </div>
  );
}
