import type { InputHTMLAttributes, ReactNode } from 'react';

export interface FormFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  helperEn?: string;
  helperHi?: string;
  error?: string | null;
  icon?: ReactNode;
}

export function FormField({
  id,
  label,
  helperEn,
  helperHi,
  error,
  icon,
  className = '',
  ...rest
}: FormFieldProps) {
  const describedBy: string[] = [];
  if (error) describedBy.push(`${id}-err`);
  else if (helperEn || helperHi) describedBy.push(`${id}-help`);

  return (
    <div className="rf-field">
      <label htmlFor={id} className="rf-field-label">
        {label}
      </label>
      <div
        className={`rf-field-control ${error ? 'rf-field-control--error' : ''} ${className}`.trim()}
      >
        {icon && (
          <span className="text-ink-tertiary shrink-0 inline-flex" aria-hidden="true">
            {icon}
          </span>
        )}
        <input
          id={id}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy.length > 0 ? describedBy.join(' ') : undefined}
          className="rf-field-input"
          {...rest}
        />
      </div>
      {error ? (
        <p id={`${id}-err`} role="alert" className="rf-field-error">
          {error}
        </p>
      ) : (
        (helperEn || helperHi) && (
          <p id={`${id}-help`} className="rf-field-helper">
            {helperEn}
            {helperEn && helperHi ? ' · ' : ''}
            {helperHi && <span className="rf-hi-text">{helperHi}</span>}
          </p>
        )
      )}
    </div>
  );
}
