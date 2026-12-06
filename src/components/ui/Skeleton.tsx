import type { HTMLAttributes } from 'react';

export type SkeletonVariant = 'text' | 'heading' | 'pill' | 'circle' | 'card';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SkeletonVariant;
}

export function Skeleton({
  variant = 'text',
  className = '',
  ...rest
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`sv-skeleton sv-skel-${variant} ${className}`.trim()}
      {...rest}
    />
  );
}
