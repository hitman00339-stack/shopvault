import type { Product } from './products';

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

export const DEFAULT_PRODUCT_CATEGORIES: readonly string[] = [
  'Electronics',
  'Fashion',
  'Home Decor',
  'Solar & Lighting',
  'Kitchen',
];

/**
 * Builds deduplicated horizontal category pills starting with 'All'
 * followed by default categories and any custom categories on fetched products.
 */
export function extractProductCategoryPills(products: Product[]): string[] {
  const seen = new Set<string>();
  const result: string[] = ['All'];
  seen.add('all');

  for (const cat of DEFAULT_PRODUCT_CATEGORIES) {
    const key = cat.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cat);
    }
  }

  for (const prod of products) {
    const raw = (prod.category ?? '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(raw);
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
    `${product.name} ${brandName} ${product.reviewInstructions}`.toLowerCase();
  return CATEGORY_KEYWORDS[category].some((kw) => haystack.includes(kw));
}
