import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';

export type InputSize = 'md' | 'lg';

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  type?: 'text' | 'search' | 'email' | 'password' | 'number' | 'tel' | 'url' | 'date';
  size?: InputSize;
  label?: string;
  leftIcon?: ReactNode;
  rightElement?: ReactNode;
  error?: string;
  onClear?: () => void;
}

export function Input({
  type = 'text',
  size = 'md',
  label,
  leftIcon,
  rightElement,
  error,
  onClear,
  value,
  onChange,
  id,
  className = '',
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;

  const resolvedIcon =
    leftIcon ?? (type === 'search' ? <Search className="w-4 h-4" /> : null);
  const hasValue = typeof value === 'string' ? value.length > 0 : false;
  const showClear = type === 'search' && hasValue && (onClear || onChange);

  const handleClear = () => {
    if (onClear) {
      onClear();
      return;
    }
    if (onChange) {
      onChange({
        target: { value: '' },
        currentTarget: { value: '' },
      } as React.ChangeEvent<HTMLInputElement>);
    }
  };

  return (
    <div className={`sv-input-wrap ${className}`.trim()}>
      {label && (
        <label htmlFor={inputId} className="sv-label text-ink">
          {label}
        </label>
      )}
      <div
        className={`sv-input-box ${size === 'lg' ? 'sv-input-box--lg' : ''} ${
          error ? 'sv-input-box--error' : ''
        }`.trim()}
      >
        {resolvedIcon && (
          <span className="sv-input-icon" aria-hidden="true">
            {resolvedIcon}
          </span>
        )}
        <input
          id={inputId}
          type={type}
          value={value}
          onChange={onChange}
          className={`sv-input ${resolvedIcon ? 'sv-input--with-icon' : ''}`.trim()}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...rest}
        />
        {showClear && (
          <button
            type="button"
            onClick={handleClear}
            className="sv-input-clear"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        {rightElement}
      </div>
      {error && (
        <span id={errorId} className="sv-label text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
