import type { JSX } from 'react';
import { t } from '@/ui/strings';
import { ToolbarCapsule } from './ToolbarCapsule';
import type { ResolvedRowEntry } from './types';

export interface UtilityPillProps {
  readonly entries: readonly ResolvedRowEntry[];
  readonly onActivate: (id: string) => void;
  readonly className?: string;
}

export function UtilityPill({ entries, onActivate, className }: UtilityPillProps): JSX.Element {
  return (
    <ToolbarCapsule
      entries={entries}
      onActivate={onActivate}
      orientation="horizontal"
      label={t('editor.utilityActions')}
      className={className}
    />
  );
}
