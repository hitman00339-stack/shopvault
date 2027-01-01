export type SourcePlatform = 'amazon' | 'flipkart';
export type ProductStatus = 'active' | 'paused' | 'sold_out';
export type ProductDealType = 'review' | 'rating' | 'both';
export type DealCategory = 'STANDARD' | 'EXCHANGE' | 'EMPTY_BOX';
export type DealModel = 'MARGIN' | 'COMMISSION';
export type AdminEarningType = DealModel;
export type PricingMode = 'FIXED' | 'REQUEST';
export type CatalogType = 'NORMAL' | 'FIXED';
export type DirectOrderStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'DELIVERED'
  | 'CANCELLED';
export type PriceRequestStatus = 'PENDING' | 'QUOTED' | 'ACCEPTED' | 'REJECTED';

export interface DirectOrder {
  id: string;
  orderNumber: string;
  productId: string;
  productName: string;
  productImage: string;
  category: string;
  userId: string | null;
  orderedByRole: 'guest' | 'user' | 'mediator' | 'admin' | string;
  customerName: string;
  phone: string;
  deliveryAddress: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  note?: string;
  status: DirectOrderStatus;
  priceRequestId?: string;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    role: string;
  };
}

export interface PriceRequest {
  id: string;
  productId: string;
  requesterId: string;
  requesterRole: 'USER' | 'MEDIATOR' | string;
  status: PriceRequestStatus;
  quotedMrp?: number | null;
  quotedOfferPrice?: number | null;
  quotedDealFee?: number | null;
  quotedSellerCommission?: number | null;
  quotedMediatorCommission?: number | null;
  adminNote?: string | null;
  createdAt: string;
  updatedAt: string;
  product?: Partial<Product> & {
    brandName?: string;
    brandId?: string;
  };
  requester?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    role: string;
  };
}

export interface Brand {
  id: string;
  name: string;
  sellerWhatsappNumber?: string;
  amountReceived?: number;
  amountReceivedFromSeller?: number;
  productCount?: number;
}

export interface ProductMediatorCommission {
  id: string;
  productId: string;
  mediatorId: string;
  commissionAmount: number;
}

export interface Product {
  id: string;
  publicUrl?: string;
  name: string;
  imageUrl: string;
  description?: string;
  sourcePlatform: SourcePlatform | '';
  sourceUrl: string;
  amazonAsin?: string | null;
  available: number;
  actualPrice: number;
  offerPrice: number;
  visiblePrice?: number | null;
  mrp?: number | null;
  discountPercent?: number;
  pricingMode?: PricingMode;
  catalogType?: CatalogType;
  myRequest?: PriceRequest | null;
  status: ProductStatus;
  isVisible?: boolean;
  dealEndsAt?: string | null;
  commissionAmount?: number;
  brandId?: string | null;
  dealType: ProductDealType;
  dealCategory?: DealCategory;
  category?: string;
  reviewInstructions: string;
  dealModel?: DealModel;
  sellerCommission?: number;
  sellerDealAmount?: number;
  dealFee?: number;
  adminProfit?: number;
  adminEarningType?: AdminEarningType;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus = 'pending' | 'approved' | 'rejected';
export type DealType = 'review' | 'rating';
export type SubmittedDealType = 'REVIEW' | 'RATING';
export type VerificationStatus = 'pending' | 'verified' | 'rejected';
export type AdminVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';
export type PayoutStatus = 'PENDING' | 'PAID_TO_USER' | 'COMMISSION_PAID';
export type TriplePayoutStatus = 'UNPAID' | 'PAID';
export type RefundStatus = 'NONE' | 'REQUESTED' | 'APPROVED' | 'REJECTED';
export type ReviewApprovalStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

export interface MediatorVerification {
  status: VerificationStatus;
  verifiedAt?: string;
  note?: string;
}

export interface OrderUserBank {
  name: string;
  email: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
}

export interface OrderSubmission {
  id: string;
  productId: string;
  userId: string;
  submittedAt: string;
  createdAt?: string;
  deadline: string;
  orderId: string;
  platformOrderId?: string;
  userEmail: string;
  reviewerProfileName: string;
  whatsappNumber: string;
  forUserName?: string;
  forUserPhone?: string;
  createdByRole?: 'user' | 'mediator' | 'admin';
  orderDate: string;
  orderAmount: number;
  offerPrice?: number;
  visibleAmount?: number | null;
  amountToPayUser?: number;
  amountToPayUserUnavailable?: boolean;
  isCompleted?: boolean;
  dealType: DealType;
  submittedDealType?: SubmittedDealType;
  mediatorName: string;
  screenshotUrl: string;
  status: OrderStatus;
  mediatorVerification: MediatorVerification;
  userReviewText: string;
  mediatorCommission?: number;
  dealFee?: number;
  adminVerificationStatus?: AdminVerificationStatus;
  payoutStatus?: PayoutStatus;
  userPayoutStatus?: TriplePayoutStatus;
  userPayoutPaidAt?: string | null;
  userPayoutNotifiedAt?: string | null;
  mediatorPayoutStatus?: TriplePayoutStatus;
  sellerPaymentStatus?: TriplePayoutStatus;
  refundStatus?: RefundStatus;
  amountReceived?: boolean;
  reviewLink?: string;
  finalReviewScreenshotUrl?: string;
  reviewSubmittedAt?: string;
  reviewApprovalStatus?: ReviewApprovalStatus;
  priceRequestId?: string;
  quotedMrp?: number;
  quotedOfferPrice?: number;
  quotedSellerCommission?: number;
  daysOverdue?: number;
  tenDayDeadlineAt?: string;
  user?: {
    id?: string;
    name: string;
    email: string;
    phone?: string | null;
    role?: string;
  };
  mediator?: {
    id?: string;
    name: string;
    email?: string;
    phone?: string;
  };
  sentToSeller?: boolean;
  adminNotifiedAt?: string;
  mediatorReminderSentAt?: string;
  mediatorReminderChannel?: string | null;
  mediatorReminderStatus?: string | null;
  mediatorReminderCount?: number;
  userBank?: OrderUserBank;
  productName?: string | null;
  productImage?: string | null;
  brandName?: string | null;
  sourcePlatform?: string | null;
  product?: Partial<Product> & { brand?: { id: string; name: string } | null };
}

export { AVAILABLE_MEDIATORS } from './mediator';

export const DEMO_USER_ID = 'demo-user';

export const DEFAULT_PRODUCT_IMAGE =
  'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80';

// TODO: wire to API
export const INITIAL_BRANDS: Brand[] = [
  { id: 'brand-sony', name: 'Sony' },
  { id: 'brand-keychron', name: 'Keychron' },
  { id: 'brand-apple', name: 'Apple' },
  { id: 'brand-benq', name: 'BenQ' },
  { id: 'brand-anker', name: 'Anker' },
  { id: 'brand-logitech', name: 'Logitech' },
  { id: 'brand-samsung', name: 'Samsung' },
  { id: 'brand-nothing', name: 'Nothing' },
  { id: 'brand-ugreen', name: 'UGREEN' },
];

// TODO: wire to API
export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'prod-sony-wh1000',
    name: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones',
    imageUrl: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80',
    sourcePlatform: 'amazon',
    sourceUrl: 'https://www.amazon.in/dp/B09XS7JWHH',
    available: 12,
    actualPrice: 34990,
    offerPrice: 24990,
    status: 'active',
    brandId: 'brand-sony',
    dealType: 'review',
    reviewInstructions:
      'Write a detailed 3-line review covering active noise cancellation, battery life, and fit after delivery.',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-05T04:00:00.000Z',
  },
  {
    id: 'prod-keychron-k2',
    name: 'Keychron K2 Pro QMK/VIA Mechanical Keyboard',
    imageUrl: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=800&q=80',
    sourcePlatform: 'amazon',
    sourceUrl: 'https://www.amazon.in/dp/B0B2DP321N',
    available: 3,
    actualPrice: 10999,
    offerPrice: 7899,
    status: 'active',
    brandId: 'brand-keychron',
    dealType: 'both',
    reviewInstructions:
      'Mention tactile key feel, Bluetooth multi-device pairing, and build weight in your verified Amazon submission.',
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-05T03:00:00.000Z',
  },
  {
    id: 'prod-apple-pencil',
    name: 'Apple Pencil (USB-C) Precision Stylus',
    imageUrl: 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=800&q=80',
    sourcePlatform: 'flipkart',
    sourceUrl: 'https://www.flipkart.com/apple-pencil-usb-c/p/itm9c3a',
    available: 8,
    actualPrice: 7900,
    offerPrice: 4899,
    status: 'active',
    brandId: 'brand-apple',
    dealType: 'review',
    reviewInstructions:
      'Highlight low-latency note-taking, magnetic snap attachment, and USB-C charging experience on Flipkart.',
    createdAt: '2026-12-02T10:00:00.000Z',
    updatedAt: '2026-12-05T02:00:00.000Z',
  },
  {
    id: 'prod-benq-screenbar',
    name: 'BenQ ScreenBar LED Asymmetric Monitor Light',
    imageUrl: 'https://images.unsplash.com/photo-1593640495253-23196b27a87f?w=800&q=80',
    sourcePlatform: 'amazon',
    sourceUrl: 'https://www.amazon.in/dp/B076VNFZJG',
    available: 15,
    actualPrice: 12990,
    offerPrice: 8990,
    status: 'active',
    brandId: 'brand-benq',
    dealType: 'both',
    reviewInstructions:
      'Describe zero monitor glare at night, color-temperature dial responsiveness, and desk clamp fit.',
    createdAt: '2026-12-02T11:30:00.000Z',
    updatedAt: '2026-12-05T01:00:00.000Z',
  },
  {
    id: 'prod-anker-gan',
    name: 'Anker 735 Nano II 65W 3-Port GaN Fast Charger',
    imageUrl: 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=800&q=80',
    sourcePlatform: 'flipkart',
    sourceUrl: 'https://www.flipkart.com/anker-735-65w-gan-charger/p/itma44',
    available: 19,
    actualPrice: 4499,
    offerPrice: 1849,
    status: 'active',
    brandId: 'brand-anker',
    dealType: 'rating',
    reviewInstructions:
      'Submit a verified 5-star Flipkart rating focusing on compact size and dual laptop/phone charging speed.',
    createdAt: '2026-12-03T07:00:00.000Z',
    updatedAt: '2026-12-04T22:00:00.000Z',
  },
  {
    id: 'prod-logitech-mx3s',
    name: 'Logitech MX Master 3S Performance Wireless Mouse',
    imageUrl: 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=800&q=80',
    sourcePlatform: 'amazon',
    sourceUrl: 'https://www.amazon.in/dp/B0B11LJ69K',
    available: 0,
    actualPrice: 10995,
    offerPrice: 7495,
    status: 'sold_out',
    brandId: 'brand-logitech',
    dealType: 'review',
    reviewInstructions:
      'Note quiet click tactile dampening, MagSpeed scroll wheel precision, and ergonomic palm support.',
    createdAt: '2026-12-03T12:00:00.000Z',
    updatedAt: '2026-12-04T20:00:00.000Z',
  },
  {
    id: 'prod-samsung-t7',
    name: 'Samsung T7 Shield 1TB Rugged Portable SSD',
    imageUrl: 'https://images.unsplash.com/photo-1597872200969-2b65d56bd16b?w=800&q=80',
    sourcePlatform: 'flipkart',
    sourceUrl: 'https://www.flipkart.com/samsung-t7-shield-1tb-ssd/p/itm78b',
    available: 4,
    actualPrice: 11499,
    offerPrice: 6999,
    status: 'active',
    brandId: 'brand-samsung',
    dealType: 'both',
    reviewInstructions:
      'Share real file transfer throughput observations and durable rubberized grip impression.',
    createdAt: '2026-12-04T06:00:00.000Z',
    updatedAt: '2026-12-04T19:00:00.000Z',
  },
  {
    id: 'prod-nothing-ear',
    name: 'Nothing Ear (a) Active Noise Cancelling Buds',
    imageUrl: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=800&q=80',
    sourcePlatform: 'flipkart',
    sourceUrl: 'https://www.flipkart.com/nothing-ear-a-anc/p/itm51f',
    available: 11,
    actualPrice: 7999,
    offerPrice: 4299,
    status: 'active',
    brandId: 'brand-nothing',
    dealType: 'review',
    reviewInstructions:
      'Comment on bass clarity, transparency mode during calls, and pocketability of the case.',
    createdAt: '2026-12-04T09:00:00.000Z',
    updatedAt: '2026-12-04T18:00:00.000Z',
  },
  {
    id: 'prod-ugreen-hub',
    name: 'UGREEN Revodok 6-in-1 USB-C 4K60Hz Hub',
    imageUrl: 'https://images.unsplash.com/photo-1625842268584-8f3296236761?w=800&q=80',
    sourcePlatform: 'amazon',
    sourceUrl: 'https://www.amazon.in/dp/B0BR3M8XHK',
    available: 7,
    actualPrice: 2499,
    offerPrice: 1499,
    status: 'paused',
    brandId: 'brand-ugreen',
    dealType: 'rating',
    reviewInstructions:
      'Submit a verified Amazon star rating mentioning HDMI 4K60Hz output and thermal stability.',
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T17:00:00.000Z',
  },
];

// TODO: wire to API
export function createSeedOrders(): OrderSubmission[] {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const formatDate = (ts: number) => new Date(ts).toISOString().slice(0, 10);
  return [
    {
      id: 'ord-101',
      productId: 'prod-sony-wh1000',
      userId: DEMO_USER_ID,
      submittedAt: new Date(now - 2 * hour).toISOString(),
      deadline: new Date(now + 18 * hour).toISOString(),
      orderId: '402-9184752-3310482',
      userEmail: 'shivansh@shapvault.in',
      reviewerProfileName: 'Shivansh K.',
      whatsappNumber: '9876543210',
      orderDate: formatDate(now - 2 * hour),
      orderAmount: 24990,
      dealType: 'review',
      mediatorName: 'Elena Vance',
      screenshotUrl: '/samples/order-sample.jpg',
      status: 'pending',
      mediatorVerification: { status: 'pending' },
      userReviewText:
        'Exceptional noise cancellation during commutes and lightweight clamping force.',
    },
    {
      id: 'ord-102',
      productId: 'prod-anker-gan',
      userId: DEMO_USER_ID,
      submittedAt: new Date(now - 26 * hour).toISOString(),
      deadline: new Date(now - 6 * hour).toISOString(),
      orderId: 'OD43299817462019',
      userEmail: 'shivansh@shapvault.in',
      reviewerProfileName: 'Shivansh K.',
      whatsappNumber: '9876543210',
      orderDate: formatDate(now - 26 * hour),
      orderAmount: 1849,
      dealType: 'rating',
      mediatorName: 'Elena Vance',
      screenshotUrl: '/samples/order-sample.jpg',
      status: 'pending',
      mediatorVerification: { status: 'pending' },
      userReviewText: '5/5 compact dual-port GaN brick charges laptop rapidly.',
    },
    {
      id: 'ord-103',
      productId: 'prod-apple-pencil',
      userId: DEMO_USER_ID,
      submittedAt: new Date(now - 36 * hour).toISOString(),
      deadline: new Date(now - 16 * hour).toISOString(),
      orderId: 'OD43288123990144',
      userEmail: 'shivansh@shapvault.in',
      reviewerProfileName: 'Shivansh K.',
      whatsappNumber: '9876543210',
      orderDate: formatDate(now - 36 * hour),
      orderAmount: 4899,
      dealType: 'review',
      mediatorName: 'Sana Qureshi',
      screenshotUrl: '/samples/order-sample.jpg',
      status: 'approved',
      mediatorVerification: {
        status: 'verified',
        verifiedAt: new Date(now - 24 * hour).toISOString(),
        note: 'Order ID and Flipkart delivery confirmation verified.',
      },
      userReviewText:
        'Zero lag in Apple Notes and sturdy magnetic attachment on iPad Air.',
    },
  ];
}

export function withQuotedOrderPricing(
  order: Pick<
    OrderSubmission,
    | 'quotedOfferPrice'
    | 'quotedMrp'
    | 'quotedSellerCommission'
    | 'dealFee'
    | 'orderAmount'
    | 'offerPrice'
  >,
  product?: Partial<Product> | null,
): Partial<Product> | undefined {
  if (typeof order.quotedOfferPrice === 'number') {
    return {
      ...(product ?? {}),
      offerPrice: order.quotedOfferPrice,
      actualPrice: order.quotedMrp ?? product?.actualPrice ?? order.orderAmount,
      dealFee: order.dealFee ?? product?.dealFee ?? 0,
      sellerCommission:
        typeof order.quotedSellerCommission === 'number'
          ? order.quotedSellerCommission
          : product?.sellerCommission,
    };
  }
  if (product) return product;
  if (order.offerPrice !== undefined) return { offerPrice: order.offerPrice };
  return undefined;
}
