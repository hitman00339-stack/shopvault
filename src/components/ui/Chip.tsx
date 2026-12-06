import type { ButtonHTMLAttributes, HTMLAttributes } from 'react';

export type ChipTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'neutral'
  | 'info'
  | 'blue'
  | 'orange'
  | 'purple';

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: ChipTone;
  pulse?: boolean;
  interactive?: boolean;
  active?: boolean;
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
}

export function Chip({
  tone = 'neutral',
  pulse = false,
  interactive = false,
  active = false,
  onClick,
  children,
  className = '',
  ...rest
}: ChipProps) {
  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`sv-chip sv-chip--interactive ${
          active ? 'sv-chip--active' : `sv-chip--${tone}`
        } ${className}`.trim()}
      >
        {pulse && <span className="sv-chip-dot" aria-hidden="true" />}
        {children}
      </button>
    );
  }

  return (
    <span className={`sv-chip sv-chip--${tone} ${className}`.trim()} {...rest}>
      {pulse && <span className="sv-chip-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
