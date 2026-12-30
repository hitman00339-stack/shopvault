import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { DEFAULT_PRODUCT_IMAGE } from '../../data/products';

export interface DualImageCrossfadeProps {
  src: string;
  secondarySrc?: string;
  alt: string;
  className?: string;
}

/**
 * Product image container with crossfade (when a secondary image exists)
 * or subtle curtain sheen sweep + gentle zoom on hover.
 * Falls back to DEFAULT_PRODUCT_IMAGE cleanly on broken image URLs.
 */
export function DualImageCrossfade({
  src,
  secondarySrc,
  alt,
  className = '',
}: DualImageCrossfadeProps) {
  const shouldReduceMotion = useReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [primarySrc, setPrimarySrc] = useState(src || DEFAULT_PRODUCT_IMAGE);
  const [showMonogram, setShowMonogram] = useState(!src?.trim());
  const hasSecondary = Boolean(secondarySrc && secondarySrc !== src);
  const monogram = (alt?.trim().charAt(0) || 'S').toUpperCase();

  useEffect(() => {
    setPrimarySrc(src || DEFAULT_PRODUCT_IMAGE);
    setShowMonogram(!src?.trim());
  }, [src]);

  if (showMonogram) {
    return (
      <div
        className={`sv-dual-image-wrap sv-img-fallback ${className}`.trim()}
        role="img"
        aria-label={alt}
      >
        <span className="sv-img-fallback-monogram" aria-hidden="true">
          {monogram}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`sv-dual-image-wrap ${className}`.trim()}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <motion.img
        src={primarySrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (primarySrc !== DEFAULT_PRODUCT_IMAGE) {
            setPrimarySrc(DEFAULT_PRODUCT_IMAGE);
          } else {
            setShowMonogram(true);
          }
        }}
        animate={
          shouldReduceMotion
            ? undefined
            : {
                scale: hovered && !hasSecondary ? 1.04 : 1,
                opacity: hasSecondary && hovered ? 0 : 1,
              }
        }
        transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
        className="sv-dual-image-primary"
      />

      {hasSecondary && secondarySrc && (
        <motion.img
          src={secondarySrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          initial={{ opacity: 0 }}
          animate={{ opacity: hovered ? 1 : 0 }}
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          className="sv-dual-image-secondary"
        />
      )}

      {!shouldReduceMotion && !hasSecondary && (
        <motion.span
          aria-hidden="true"
          className="sv-curtain-wipe"
          animate={{ x: hovered ? '125%' : '-125%', opacity: hovered ? 0.55 : 0 }}
          transition={{ duration: 0.34, ease: [0.2, 0.8, 0.2, 1] }}
        />
      )}
    </div>
  );
}
