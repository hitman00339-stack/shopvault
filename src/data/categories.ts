import type { Product } from './products';
import {
  PRODUCT_CATEGORIES,
  type ProductCategory,
} from '../lib/constants';

export { PRODUCT_CATEGORIES, type ProductCategory };

export type StoreCategory =
  | 'All'
  | 'Electronics'
  | 'Home'
  | 'Fashion'
  | 'Beauty';

export const STORE_CATEGORIES: StoreCategory[] = [
  'All',
  'Electronics',
  'Home',
  'Fashion',
  'Beauty',
];

const CATEGORY_KEYWORDS: Record<Exclude<StoreCategory, 'All'>, string[]> = {
  Electronics: [
    'headphone',
    'earbud',
    'buds',
    'keyboard',
    'mouse',
    'charger',
    'gan',
    'ssd',
    'usb',
    'hub',
    'watch',
    'speaker',
    'audio',
    'camera',
    'laptop',
    'phone',
    'pencil',
    'monitor',
    'dac',
    'tech',
    'electronics',
    'sony',
    'apple',
    'anker',
    'keychron',
    'logitech',
    'samsung',
    'nothing',
    'ugreen',
  ],
  Home: [
    'home',
    'kitchen',
    'lamp',
    'light',
    'bar',
    'desk',
    'organizer',
    'vacuum',
    'blender',
    'kettle',
    'coffee',
    'decor',
    'chair',
    'pillow',
    'bed',
    'bottle',
    'benq',
  ],
  Fashion: [
    'fashion',
    'shirt',
    't-shirt',
    'jacket',
    'hoodie',
    'jeans',
    'shoe',
    'sneaker',
    'bag',
    'backpack',
    'wallet',
    'sunglass',
    'watch',
    'cap',
    'apparel',
    'wear',
  ],
  Beauty: [
    'beauty',
    'skin',
    'serum',
    'cream',
    'moisturizer',
    'face',
    'wash',
    'sunscreen',
    'hair',
    'shampoo',
    'trimmer',
    'grooming',
    'lip',
    'perfume',
    'fragrance',
    'makeup',
  ],
};

export const DEFAULT_PRODUCT_CATEGORIES: readonly string[] = PRODUCT_CATEGORIES;

/**
 * Normalizes and matches a product's category against the selected filter pill.
 */
export function matchesProductCategory(
  product: Product,
  selectedCategory: string,
): boolean {
  const selected = selectedCategory.trim().toLowerCase();
  if (!selected || selected === 'all') return true;
  const productCategory = (product.category ?? 'Electronics').trim().toLowerCase();
  return productCategory === selected;
}

/**
 * Builds deduplicated horizontal category pills starting with 'All'
 * followed by canonical categories (and any custom categories) that have at least one visible product.
 */
export function extractProductCategoryPills(products: Product[]): string[] {
  const presentByKey = new Map<string, string>();
  for (const prod of products) {
    if (prod.status === 'paused' || prod.isVisible === false) continue;
    const raw = (prod.category ?? 'Electronics').trim() || 'Electronics';
    const key = raw.toLowerCase();
    if (!presentByKey.has(key)) {
      presentByKey.set(key, raw);
    }
  }

  const result: string[] = ['All'];
  const consumed = new Set<string>(['all']);

  for (const canonical of PRODUCT_CATEGORIES) {
    const key = canonical.toLowerCase();
    if (presentByKey.has(key) && !consumed.has(key)) {
      consumed.add(key);
      result.push(canonical);
    }
  }

  for (const [key, label] of presentByKey.entries()) {
    if (!consumed.has(key)) {
      consumed.add(key);
      result.push(label);
    }
  }

  return result;
}

export function matchesStoreCategory(
  product: Product,
  category: StoreCategory,
  brandName = '',
): boolean {
  if (category === 'All') return true;
  const haystack =
    `${product.name} ${brandName} ${product.reviewInstructions ?? ''}`.toLowerCase();
  return CATEGORY_KEYWORDS[category].some((kw) => haystack.includes(kw));
}
