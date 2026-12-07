import { useId, type InputHTMLAttributes, type JSX } from 'react';
import { Icon } from '@/ui/icons';
import styles from './Forms.module.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  readonly label?: string;
  readonly error?: string;
  readonly subtle?: boolean;
  readonly wrapperClassName?: string;
}

export function TextField({
  label,
  error,
  subtle = false,
  id,
  className,
  wrapperClassName,
  ...rest
}: TextFieldProps): JSX.Element {
  const autoId = useId();
  const inputId = id ?? autoId;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className={[styles.fieldWrap, wrapperClassName ?? ''].filter(Boolean).join(' ')}>
      {label ? (
        <label htmlFor={inputId} className={styles.fieldLabel}>
          {label}
        </label>
      ) : null}
      <div
        className={[
          styles.fieldBox,
          subtle ? styles.fieldBoxSubtle : '',
          error ? styles.fieldBoxError : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <input
          id={inputId}
          className={[styles.fieldInput, className ?? ''].filter(Boolean).join(' ')}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={errorId ?? rest['aria-describedby']}
          {...rest}
        />
      </div>
      {error ? (
        <div id={errorId} className={styles.fieldError} role="status">
          <Icon name="circle-exclamation-point" size="sm" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
