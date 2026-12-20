import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

interface FlyingItem {
  id: string;
  imageUrl: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

interface FlyToCartContextValue {
  triggerFly: (imageUrl: string, sourceElement?: HTMLElement | null) => void;
}

const FlyToCartContext = createContext<FlyToCartContextValue>({
  triggerFly: () => {},
});

export function useFlyToCart() {
  return useContext(FlyToCartContext);
}

/**
 * Provides an imperative fly-to-drawer animation whenever Buy or Request is triggered.
 * Automatically becomes a no-op under prefers-reduced-motion.
 */
export function FlyToCartProvider({ children }: { children: ReactNode }) {
  const shouldReduceMotion = useReducedMotion();
  const [items, setItems] = useState<FlyingItem[]>([]);

  const triggerFly = useCallback(
    (imageUrl: string, sourceElement?: HTMLElement | null) => {
      if (
        shouldReduceMotion ||
        typeof window === 'undefined' ||
        typeof document === 'undefined'
      ) {
        return;
      }
      const targetEl = document.querySelector(
        '[data-cart-target="true"]',
      ) as HTMLElement | null;
      if (!targetEl) return;

      const targetRect = targetEl.getBoundingClientRect();
      const sourceRect = sourceElement?.getBoundingClientRect();
      const fromX = sourceRect
        ? sourceRect.left + sourceRect.width / 2
        : window.innerWidth / 2;
      const fromY = sourceRect
        ? sourceRect.top + sourceRect.height / 2
        : window.innerHeight * 0.65;
      const toX = targetRect.left + targetRect.width / 2;
      const toY = targetRect.top + targetRect.height / 2;

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [...prev, { id, imageUrl, fromX, fromY, toX, toY }]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, 420);
    },
    [shouldReduceMotion],
  );

  return (
    <FlyToCartContext.Provider value={{ triggerFly }}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="sv-fly-layer" aria-hidden="true">
            <AnimatePresence>
              {items.map((item) => (
                <motion.div
                  key={item.id}
                  initial={{
                    x: item.fromX - 20,
                    y: item.fromY - 20,
                    scale: 1,
                    opacity: 0.95,
                  }}
                  animate={{
                    x: item.toX - 14,
                    y: item.toY - 14,
                    scale: 0.35,
                    opacity: 0.25,
                  }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: 0.36,
                    ease: [0.2, 0.8, 0.2, 1],
                  }}
                  className="sv-fly-ghost"
                >
                  <img src={item.imageUrl} alt="" />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>,
          document.body,
        )}
    </FlyToCartContext.Provider>
  );
}
