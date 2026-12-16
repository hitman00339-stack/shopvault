import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { prisma } from '../prisma';
import { SUPABASE_BUCKET, uploadImageToSupabase } from '../utils/supabaseStorage';

interface BasketProductSeed {
  deterministicId: string;
  index: number;
  name: string;
  sourceUrl: string;
}

const ROYAL_TREND_BASKETS: BasketProductSeed[] = [
  {
    deterministicId: 'royal-trend-basket-01',
    index: 1,
    name: 'Yellow Bunny Rope Tote Basket Handbag',
    sourceUrl: 'https://www.amazon.in/dp/B0H9DGTYX4?th=1',
  },
  {
    deterministicId: 'royal-trend-basket-02',
    index: 2,
    name: 'Green & White Woven Rope Storage Basket with Handles',
    sourceUrl: 'https://www.amazon.in/dp/B0GX5WPC82',
  },
  {
    deterministicId: 'royal-trend-basket-03',
    index: 3,
    name: 'Beige & White Woven Rope Tote Basket',
    sourceUrl: 'https://www.amazon.in/dp/B0HVCYLHVG',
  },
  {
    deterministicId: 'royal-trend-basket-04',
    index: 4,
    name: 'Grey Round Rope Organizer Baskets (Set of 2)',
    sourceUrl: 'https://www.amazon.in/dp/B0HV8D613N',
  },
  {
    deterministicId: 'royal-trend-basket-05',
    index: 5,
    name: 'Beige Oval Woven Rope Tissue Box Holder',
    sourceUrl: 'https://www.amazon.in/dp/B0H9DGTYX4?th=1',
  },
  {
    deterministicId: 'royal-trend-basket-06',
    index: 6,
    name: 'Red Reindeer Rope Storage Basket with Lid',
    sourceUrl: 'https://www.amazon.in/dp/B0GX5WPC82',
  },
  {
    deterministicId: 'royal-trend-basket-07',
    index: 7,
    name: 'Beige Reindeer Rope Storage Basket with Lid',
    sourceUrl: 'https://www.amazon.in/dp/B0HVCYLHVG',
  },
  {
    deterministicId: 'royal-trend-basket-08',
    index: 8,
    name: 'Grey Reindeer Rope Storage Basket with Lid',
    sourceUrl: 'https://www.amazon.in/dp/B0HV8D613N',
  },
  {
    deterministicId: 'royal-trend-basket-09',
    index: 9,
    name: 'White Cat Face Woven Rope Organizer Basket',
    sourceUrl: 'https://www.amazon.in/dp/B0H9DGTYX4?th=1',
  },
  {
    deterministicId: 'royal-trend-basket-10',
    index: 10,
    name: 'Pink & White Rope Tote Basket',
    sourceUrl: 'https://www.amazon.in/dp/B0GX5WPC82',
  },
];

const SEED_IMAGES_DIR = path.resolve(
  __dirname,
  '../../../public/seed-images/royal-trend',
);

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Resolves the product image URL by uploading to Supabase Storage when configured,
 * falling back cleanly to the static repo path when storage keys are absent.
 */
async function resolveProductImageUrl(index: number): Promise<{
  imageUrl: string;
  source: 'supabase' | 'local-fallback';
}> {
  const filename = `${index}.jpg`;
  const localPath = path.join(SEED_IMAGES_DIR, filename);

  if (!fs.existsSync(localPath)) {
    throw new Error(`Missing seed image file: ${localPath}`);
  }

  const fallbackUrl = `/seed-images/royal-trend/${filename}`;
  const buffer = fs.readFileSync(localPath);

  const multerFile: Express.Multer.File = {
    fieldname: 'image',
    originalname: filename,
    encoding: '7bit',
    mimetype: 'image/jpeg',
    size: buffer.length,
    buffer,
    destination: '',
    filename,
    path: localPath,
    stream: Readable.from(buffer),
  };

  try {
    const publicUrl = await uploadImageToSupabase(multerFile, 'products');
    return { imageUrl: publicUrl, source: 'supabase' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(
      `[seedRoyalTrendBaskets] Image ${filename}: Supabase upload to bucket "${SUPABASE_BUCKET}" skipped/failed (${message}). Using fallback "${fallbackUrl}".`,
    );
    return { imageUrl: fallbackUrl, source: 'local-fallback' };
  }
}

async function seedRoyalTrendBaskets(): Promise<void> {
  let brand = await prisma.brand.findFirst({
    where: {
      name: {
        equals: 'Royal Trend',
        mode: 'insensitive',
      },
    },
  });

  if (!brand) {
    brand = await prisma.brand.create({
      data: { name: 'Royal Trend' },
    });
    console.log(
      `[seedRoyalTrendBaskets] Created brand "${brand.name}" (${brand.id})`,
    );
  } else {
    console.log(
      `[seedRoyalTrendBaskets] Using existing brand "${brand.name}" (${brand.id})`,
    );
  }

  const dealEndsAt = new Date(Date.now() + SEVEN_DAYS_MS);
  const results: Array<{
    index: number;
    action: 'created' | 'updated';
    id: string;
    name: string;
    imageSource: string;
    imageUrl: string;
  }> = [];

  for (const item of ROYAL_TREND_BASKETS) {
    const { imageUrl, source } = await resolveProductImageUrl(item.index);

    const payload = {
      name: item.name,
      imageUrl,
      sourcePlatform: 'amazon',
      sourceUrl: item.sourceUrl,
      brandId: brand.id,
      category: 'Storage & Organizers',
      dealCategory: 'EXCHANGE',
      dealType: 'rating',
      dealModel: 'COMMISSION',
      adminEarningType: 'COMMISSION',
      actualPrice: 299,
      offerPrice: 299,
      sellerCommission: 0,
      sellerDealAmount: 0,
      dealFee: 49,
      adminProfit: 49,
      available: 10,
      status: 'active',
      isVisible: true,
      reviewInstructions:
        'Submit a 5-star rating on Amazon and upload the screenshot after 10 days.',
      dealEndsAt,
    };

    // Safely upsert ONLY these 10 Royal Trend basket products by deterministic ID or (brandId + exact name).
    // Never modifies or deletes other brands or products (even if ASIN URLs overlap).
    const existing = await prisma.product.findFirst({
      where: {
        OR: [
          { id: item.deterministicId },
          {
            AND: [
              { brandId: brand.id },
              {
                name: {
                  equals: item.name,
                  mode: 'insensitive',
                },
              },
            ],
          },
        ],
      },
      select: { id: true },
    });

    if (existing) {
      const updated = await prisma.product.update({
        where: { id: existing.id },
        data: payload,
        select: { id: true, name: true, imageUrl: true },
      });
      results.push({
        index: item.index,
        action: 'updated',
        id: updated.id,
        name: updated.name,
        imageSource: source,
        imageUrl: updated.imageUrl,
      });
    } else {
      const created = await prisma.product.create({
        data: {
          id: item.deterministicId,
          ...payload,
        },
        select: { id: true, name: true, imageUrl: true },
      });
      results.push({
        index: item.index,
        action: 'created',
        id: created.id,
        name: created.name,
        imageSource: source,
        imageUrl: created.imageUrl,
      });
    }
  }

  console.log('\n[seedRoyalTrendBaskets] Seed summary:');
  console.table(results);
}

seedRoyalTrendBaskets()
  .catch((err) => {
    console.error('[seedRoyalTrendBaskets] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
