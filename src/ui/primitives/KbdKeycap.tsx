import type { JSX, ReactNode } from 'react';
import styles from './Indicators.module.css';

export interface KbdKeycapProps {
  readonly children: ReactNode;
  readonly className?: string;
}

export function KbdKeycap({ children, className }: KbdKeycapProps): JSX.Element {
  return <kbd className={[styles.kbd, className ?? ''].filter(Boolean).join(' ')}>{children}</kbd>;
}
