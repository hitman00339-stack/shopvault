import type { CSSProperties } from 'react';
import { Chip } from '../ui';
import type { SourcePlatform } from '../../data/products';

// brand colors — exception per phase_s2_plan
const BRAND_STYLES: Record<SourcePlatform, CSSProperties> = {
  amazon: {
    color: '#b85d00',
    backgroundColor: 'rgba(217, 119, 6, 0.16)',
  },
  flipkart: {
    color: '#1e62d0',
    backgroundColor: 'rgba(40, 116, 240, 0.16)',
  },
};

export interface SourceBadgeProps {
  platform?: SourcePlatform | '' | null;
  overImage?: boolean;
  className?: string;
}

export function SourceBadge({
  platform,
  overImage = false,
  className = '',
}: SourceBadgeProps) {
  if (platform !== 'amazon' && platform !== 'flipkart') {
    return null;
  }
  const label = platform === 'amazon' ? 'Amazon' : 'Flipkart';

  if (overImage) {
    return (
      <span
        className={`sv-source-glass sv-glass ${className}`.trim()}
      >
        <Chip style={BRAND_STYLES[platform]} className="sv-source-chip">
          {label}
        </Chip>
      </span>
    );
  }

  return (
    <Chip style={BRAND_STYLES[platform]} className={`sv-source-chip ${className}`.trim()}>
      {label}
    </Chip>
  );
}
