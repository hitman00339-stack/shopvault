import type { HTMLAttributes, KeyboardEvent, ReactNode } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tappable?: boolean;
  media?: ReactNode;
  elevated?: boolean;
}

export function Card({
  tappable = false,
  media,
  elevated = false,
  onClick,
  onKeyDown,
  children,
  className = '',
  role,
  tabIndex,
  ...rest
}: CardProps) {
  const isInteractive = tappable || Boolean(onClick);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (
      !e.defaultPrevented &&
      isInteractive &&
      onClick &&
      (e.key === 'Enter' || e.key === ' ')
    ) {
      e.preventDefault();
      e.currentTarget.click();
    }
  };

  return (
    <div
      className={`sv-card ${media ? 'sv-card--media' : ''} ${
        elevated ? 'sv-card--elevated' : ''
      } ${isInteractive ? 'sv-card--tappable' : ''} ${className}`.trim()}
      onClick={onClick}
      onKeyDown={isInteractive ? handleKeyDown : onKeyDown}
      role={isInteractive ? (role ?? 'button') : role}
      tabIndex={isInteractive ? (tabIndex ?? 0) : tabIndex}
      {...rest}
    >
      {media ? (
        <>
          <div className="sv-card-media">{media}</div>
          <div className="sv-card-body">{children}</div>
        </>
      ) : (
        children
      )}
    </div>
  );
}
