import 'dotenv/config';
import crypto from 'crypto';
import { prisma } from '../prisma';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCandidateCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `SV-${suffix}`;
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');

  const existingCodes = new Set<string>();
  const allProducts = await prisma.product.findMany({
    select: { id: true, name: true, catalogType: true, productCode: true },
    orderBy: { createdAt: 'asc' },
  });

  for (const p of allProducts) {
    if (p.productCode) existingCodes.add(p.productCode.toUpperCase());
  }

  const missing = allProducts.filter((p) => !p.productCode);
  const normalMissing = missing.filter((p) => (p.catalogType ?? 'NORMAL').toUpperCase() !== 'FIXED').length;
  const fixedMissing = missing.length - normalMissing;

  console.log(
    JSON.stringify({
      mode: apply ? 'APPLY' : 'DRY_RUN',
      totalProducts: allProducts.length,
      alreadyCoded: allProducts.length - missing.length,
      missingTotal: missing.length,
      missingNormal: normalMissing,
      missingFixed: fixedMissing,
    }),
  );

  if (!apply || missing.length === 0) {
    return;
  }

  let updated = 0;
  for (const p of missing) {
    let code = makeCandidateCode();
    let attempts = 0;
    while (existingCodes.has(code) && attempts < 20) {
      code = makeCandidateCode();
      attempts += 1;
    }
    existingCodes.add(code);
    await prisma.product.update({
      where: { id: p.id },
      data: { productCode: code },
    });
    updated += 1;
  }

  console.log(JSON.stringify({ mode: 'APPLY_DONE', updated }));
}

main()
  .catch((err) => {
    console.error('Backfill productCode failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
