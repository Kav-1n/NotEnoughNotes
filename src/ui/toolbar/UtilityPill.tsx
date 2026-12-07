import type { JSX } from 'react';
import { t } from '@/ui/strings';
import { ToolbarCapsule } from './ToolbarCapsule';
import type { AnchorRect, ResolvedRowEntry } from './types';

export interface UtilityPillProps {
  readonly entries: readonly ResolvedRowEntry[];
  readonly onActivate: (id: string, anchorRect: AnchorRect) => void;
  readonly onItemMenu?: ((id: string, anchorRect: AnchorRect) => void) | undefined;
  readonly longPressMs?: number | undefined;
  readonly className?: string;
}

export function UtilityPill({
  entries,
  onActivate,
  onItemMenu,
  longPressMs,
  className,
}: UtilityPillProps): JSX.Element {
  return (
    <ToolbarCapsule
      entries={entries}
      onActivate={onActivate}
      onItemMenu={onItemMenu}
      longPressMs={longPressMs}
      orientation="horizontal"
      label={t('editor.utilityActions')}
      className={className}
    />
  );
}
