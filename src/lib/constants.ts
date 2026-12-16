export const PRODUCT_CATEGORIES = [
  'Electronics',
  'Fashion',
  'Home Decor',
  'Storage & Organizers',
  'Solar & Lighting',
  'Kitchen',
  'Other',
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];
