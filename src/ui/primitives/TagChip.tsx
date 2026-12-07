import type { JSX } from 'react';
import { Icon } from '@/ui/icons';
import { IconButton } from './IconButton';
import styles from './Indicators.module.css';

export interface TagChipProps {
  readonly label: string;
  readonly count?: number;
  readonly selected?: boolean;
  readonly onClick?: () => void;
  readonly onRemove?: () => void;
  readonly removeLabel?: string;
  readonly className?: string;
}

export function TagChip({
  label,
  count,
  selected = false,
  onClick,
  onRemove,
  removeLabel,
  className,
}: TagChipProps): JSX.Element {
  const groupClasses = [
    styles.tagChipGroup,
    selected ? styles.tagChipGroupActive : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const innerContent = (
    <>
      <Icon name={selected ? 'check' : 'tag'} size="sm" />
      <span>{label}</span>
      {count !== undefined ? (
        <span className={styles.tagChipCount}>
          <bdi>{String(count)}</bdi>
        </span>
      ) : null}
    </>
  );

  return (
    <span className={groupClasses}>
      {onClick ? (
        <button
          type="button"
          aria-pressed={selected}
          className={[styles.tagChipBtn, selected ? styles.tagChipBtnActive : '']
            .filter(Boolean)
            .join(' ')}
          onClick={onClick}
        >
          {innerContent}
        </button>
      ) : (
        <span
          className={[styles.tagChipBtn, selected ? styles.tagChipBtnActive : '']
            .filter(Boolean)
            .join(' ')}
        >
          {innerContent}
        </span>
      )}
      {onRemove && removeLabel ? (
        <IconButton icon="x" iconSize="sm" label={removeLabel} onClick={onRemove} />
      ) : null}
    </span>
  );
}
