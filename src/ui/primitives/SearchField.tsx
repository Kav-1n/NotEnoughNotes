import { useId, useRef, type InputHTMLAttributes, type JSX } from 'react';
import { Icon } from '@/ui/icons';
import { t } from '@/ui/strings';
import styles from './Forms.module.css';
import { IconButton } from './IconButton';

export interface SearchFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'onChange' | 'value'
> {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;
  readonly subtle?: boolean;
  readonly wrapperClassName?: string;
}

export function SearchField({
  value,
  onChange,
  label,
  subtle = true,
  id,
  className,
  wrapperClassName,
  placeholder,
  ...rest
}: SearchFieldProps): JSX.Element {
  const autoId = useId();
  const inputId = id ?? autoId;
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className={[styles.fieldWrap, wrapperClassName ?? ''].filter(Boolean).join(' ')}>
      <div
        className={[styles.fieldBox, subtle ? styles.fieldBoxSubtle : ''].filter(Boolean).join(' ')}
      >
        <Icon name="search" size="sm" />
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(ev) => {
            onChange(ev.currentTarget.value);
          }}
          className={[styles.fieldInput, className ?? ''].filter(Boolean).join(' ')}
          {...rest}
        />
        {value.length > 0 ? (
          <IconButton
            icon="x"
            iconSize="sm"
            label={t('a11y.clearSearch')}
            className={styles.searchClear}
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
