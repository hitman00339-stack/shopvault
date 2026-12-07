import bcrypt from 'bcryptjs';
import { prisma } from './prisma';

const INITIAL_BRANDS = [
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

const INITIAL_PRODUCTS = [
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
  },
];

export async function ensureAdminExists(): Promise<void> {
  const adminEmail = 'shivanshky@gmail.com';
  const existing = await prisma.user.findUnique({
    where: { email: adminEmail },
  });
  if (existing) {
    const needsDefaultPassword =
      !existing.password || (await bcrypt.compare('shapvault123', existing.password));
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        role: 'ADMIN',
        isVerified: true,
        ...(needsDefaultPassword
          ? { password: await bcrypt.hash('Admin@123', 10) }
          : {}),
      },
    });
    console.log(`Admin account updated: ${adminEmail}`);
  } else {
    const adminPassword = await bcrypt.hash('Admin@123', 10);
    await prisma.user.create({
      data: {
        name: 'Shivansh Admin',
        email: adminEmail,
        password: adminPassword,
        role: 'ADMIN',
        mediatorStatus: 'NONE',
        isVerified: true,
        phone: '9999999999',
        trustScore: 100,
      },
    });
    console.log(`Admin account created: ${adminEmail}`);
  }
}

export async function seedIfEmpty(): Promise<void> {
  const userCount = await prisma.user.count();
  if (userCount === 0) {
    const demoPassword = await bcrypt.hash('shapvault123', 10);
    await prisma.user.createMany({
      data: [
        {
          id: 'demo-user',
          name: 'SHIVANSH',
          email: 'shivansh@shapvault.in',
          password: demoPassword,
          role: 'user',
          mediatorStatus: null,
          trustScore: 95,
        },
        {
          id: 'admin-1',
          name: 'Admin Desk',
          email: 'admin@shapvault.in',
          password: demoPassword,
          role: 'admin',
          mediatorStatus: null,
          trustScore: 100,
        },
        {
          id: 'med-elena',
          name: 'Elena Vance',
          email: 'elena.vance@shapvault.local',
          password: demoPassword,
          role: 'mediator',
          mediatorStatus: 'approved',
          trustScore: 98,
        },
        {
          id: 'med-rohan',
          name: 'Rohan Iyer',
          email: 'rohan.iyer@shapvault.local',
          password: demoPassword,
          role: 'mediator',
          mediatorStatus: 'approved',
          trustScore: 96,
        },
        {
          id: 'med-sana',
          name: 'Sana Qureshi',
          email: 'sana.qureshi@shapvault.local',
          password: demoPassword,
          role: 'mediator',
          mediatorStatus: 'approved',
          trustScore: 93,
        },
        {
          id: 'med-kabir',
          name: 'Kabir Sethi',
          email: 'kabir.sethi@shapvault.local',
          password: demoPassword,
          role: 'mediator',
          mediatorStatus: 'pending',
          trustScore: 86,
        },
        {
          id: 'med-ananya',
          name: 'Ananya Roy',
          email: 'ananya.roy@shapvault.local',
          password: demoPassword,
          role: 'mediator',
          mediatorStatus: 'pending',
          trustScore: 84,
        },
      ],
      skipDuplicates: true,
    });
  }

  const brandCount = await prisma.brand.count();
  if (brandCount === 0) {
    await prisma.brand.createMany({
      data: INITIAL_BRANDS,
      skipDuplicates: true,
    });
  }

  const productCount = await prisma.product.count();
  if (productCount === 0) {
    await prisma.product.createMany({
      data: INITIAL_PRODUCTS,
      skipDuplicates: true,
    });
  }

  const orderCount = await prisma.order.count();
  if (orderCount === 0) {
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const formatDate = (ts: number) => new Date(ts).toISOString().slice(0, 10);
    await prisma.order.createMany({
      data: [
        {
          id: 'ord-101',
          productId: 'prod-sony-wh1000',
          userId: 'demo-user',
          submittedAt: new Date(now - 2 * hour),
          deadline: new Date(now + 18 * hour),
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
          verificationStatus: 'pending',
          userReviewText:
            'Exceptional noise cancellation during commutes and lightweight clamping force.',
        },
        {
          id: 'ord-102',
          productId: 'prod-anker-gan',
          userId: 'demo-user',
          submittedAt: new Date(now - 26 * hour),
          deadline: new Date(now - 6 * hour),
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
          verificationStatus: 'pending',
          userReviewText: '5/5 compact dual-port GaN brick charges laptop rapidly.',
        },
        {
          id: 'ord-103',
          productId: 'prod-apple-pencil',
          userId: 'demo-user',
          submittedAt: new Date(now - 36 * hour),
          deadline: new Date(now - 16 * hour),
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
          verificationStatus: 'verified',
          verifiedAt: new Date(now - 24 * hour),
          verificationNote: 'Order ID and Flipkart delivery confirmation verified.',
          userReviewText:
            'Zero lag in Apple Notes and sturdy magnetic attachment on iPad Air.',
        },
      ],
      skipDuplicates: true,
    });
  }
}
