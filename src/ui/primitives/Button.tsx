import type { ButtonHTMLAttributes, JSX, ReactNode, Ref } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Button.module.css';

export type ButtonVariant =
  'primary' | 'secondary' | 'ghost' | 'ghostAccent' | 'danger' | 'dangerSolid';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly ref?: Ref<HTMLButtonElement>;
  readonly variant?: ButtonVariant;
  readonly pill?: boolean;
  readonly icon?: IconName;
  readonly iconEnd?: IconName;
  readonly children: ReactNode;
}

const VARIANT_CLASS: Readonly<Record<ButtonVariant, string>> = {
  primary: styles.primary ?? '',
  secondary: styles.secondary ?? '',
  ghost: '',
  ghostAccent: styles.ghostAccent ?? '',
  danger: styles.danger ?? '',
  dangerSolid: styles.dangerSolid ?? '',
};

export function Button({
  variant = 'secondary',
  pill = false,
  icon,
  iconEnd,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps): JSX.Element {
  const classes = [styles.btn, VARIANT_CLASS[variant], pill ? styles.pill : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} className={classes} {...rest}>
      {icon ? <Icon name={icon} size="sm" /> : null}
      <span>{children}</span>
      {iconEnd ? <Icon name={iconEnd} size="sm" /> : null}
    </button>
  );
}
