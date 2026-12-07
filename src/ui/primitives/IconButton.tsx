import type { ButtonHTMLAttributes, JSX } from 'react';
import { Icon, type IconName, type IconSize } from '@/ui/icons';
import styles from './Button.module.css';

export type IconButtonVariant = 'ghost' | 'subtle' | 'solid';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  readonly icon: IconName;
  readonly label: string;
  readonly iconSize?: IconSize;
  readonly variant?: IconButtonVariant;
  readonly pressed?: boolean;
  readonly badge?: 'warning' | 'danger';
}

export function IconButton({
  icon,
  label,
  iconSize = 'md',
  variant = 'ghost',
  pressed,
  badge,
  type = 'button',
  className,
  ...rest
}: IconButtonProps): JSX.Element {
  const variantClass =
    variant === 'subtle' ? styles.iconBtnSubtle : variant === 'solid' ? styles.iconBtnSolid : '';

  const classes = [
    styles.iconBtn,
    variantClass,
    pressed === true ? styles.selected : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      aria-label={label}
      aria-pressed={pressed}
      title={rest.title ?? label}
      {...rest}
    >
      <Icon name={icon} size={iconSize} />
      {badge ? (
        <span
          className={[
            styles.badgeDot,
            badge === 'danger' ? styles.badgeDanger : styles.badgeWarning,
          ].join(' ')}
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
