import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { prisma } from '../prisma';
import { isNirmalRecipient } from '../services/vineNirmal';

dotenv.config();

const ASIN_RE = /\b(B0[A-Z0-9]{8})\b/gi;
const PROTECTED_STATUSES = new Set(['RECEIVED', 'SENT', 'COMPLETED', 'HANDED_OVER']);
const NIRMAL_NAME_RE = /\b(?:nirmal|ritik\s+nirmal)\b/i;

function isValidTrackingFormat(raw: string | null | undefined, orderNumber?: string | null): boolean {
  const trimmed = String(raw ?? '').trim().toUpperCase();
  if (!trimmed) return false;
  if (/^\d{3}-\d{7}-\d{7}$/.test(trimmed)) return false;
  if (/^20\d{2}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const compact = trimmed.replace(/[\s-]+/g, '');
  if (!compact) return false;
  if (orderNumber) {
    const ordDigits = String(orderNumber).replace(/\D/g, '');
    if (ordDigits.length >= 10 && compact.replace(/\D/g, '') === ordDigits) return false;
  }
  if (/^B0[A-Z0-9]{8}$/.test(compact)) return false;
  if (/^(?:RS|INR|MRP)\d+(?:\.\d+)?$/.test(compact)) return false;
  if (/^20\d{6}$/.test(compact)) return false;
  if (/^\d{10,18}$/.test(compact)) return true;
  if (/^TBA\d{8,17}$/.test(compact)) return true;
  if (/^AMZ(?=[A-Z0-9]*\d)[A-Z0-9]{7,17}$/.test(compact)) return true;
  if (/^1Z[A-Z0-9]{16}$/.test(compact)) return true;
  if (/^(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10,20}$/.test(compact)) return true;
  return false;
}

function extractAsins(row: {
  productTitle: string;
  description: string | null;
  rawEmailSnippet: string | null;
  bundledItemsJson: string | null;
}): string[] {
  const blob = [row.productTitle, row.description, row.rawEmailSnippet, row.bundledItemsJson]
    .filter(Boolean)
    .join(' ');
  const set = new Set<string>();
  for (const m of blob.matchAll(ASIN_RE)) {
    set.add(m[1].toUpperCase());
  }
  return Array.from(set);
}

function getBaselineArg(): string | null {
  const idx = process.argv.indexOf('--baseline');
  if (idx >= 0 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  return null;
}

async function run() {
  const baselinePath = getBaselineArg();
  const rows = await prisma.vineExpected.findMany({
    select: {
      id: true,
      orderNumber: true,
      trackingId: true,
      status: true,
      productTitle: true,
      description: true,
      rawEmailSnippet: true,
      bundledItemsJson: true,
      recipient: true,
      shipToName: true,
      shipToAddress: true,
      isNirmalAddress: true,
      expectedDate: true,
      expectedDelivery: true,
      receivedAt: true,
      receivedByReceiverName: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const byStatus: Record<string, number> = {};
  const byOrderCi = new Map<string, string[]>();
  const byOrderAsin = new Map<string, string[]>();
  const trackingMap = new Map<string, Array<{ id: string; orderNumber: string | null; status: string }>>();
  const invalidTracking: Array<{ id: string; orderNumber: string | null; status: string; trackingId: string }> = [];
  const legacyMissingReceiveMeta: Array<{ id: string; orderNumber: string | null; status: string; missing: string[] }> = [];
  let nirmalFlaggedCount = 0;
  let nirmalUnflaggedCount = 0;
  let nirmalMissingExpectedDeliveryCount = 0;

  for (const r of rows) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;

    const ord = (r.orderNumber || '').trim().toLowerCase();
    if (ord) {
      if (!byOrderCi.has(ord)) byOrderCi.set(ord, []);
      byOrderCi.get(ord)!.push(r.id);
      for (const asin of extractAsins(r)) {
        const key = `${ord}::${asin}`;
        if (!byOrderAsin.has(key)) byOrderAsin.set(key, []);
        byOrderAsin.get(key)!.push(r.id);
      }
    }

    if (r.trackingId && r.trackingId.trim()) {
      const cleanTrack = r.trackingId.trim().toUpperCase();
      if (!isValidTrackingFormat(cleanTrack, r.orderNumber)) {
        invalidTracking.push({
          id: r.id,
          orderNumber: r.orderNumber,
          status: r.status,
          trackingId: cleanTrack,
        });
      }
      if (!trackingMap.has(cleanTrack)) trackingMap.set(cleanTrack, []);
      trackingMap.get(cleanTrack)!.push({
        id: r.id,
        orderNumber: r.orderNumber,
        status: r.status,
      });
    }

    if (PROTECTED_STATUSES.has(r.status)) {
      const missing: string[] = [];
      if (!r.receivedAt) missing.push('receivedAt');
      if (!r.receivedByReceiverName || !r.receivedByReceiverName.trim()) {
        missing.push('receivedByReceiverName');
      }
      if (missing.length > 0) {
        legacyMissingReceiveMeta.push({
          id: r.id,
          orderNumber: r.orderNumber,
          status: r.status,
          missing,
        });
      }
    }

    if (r.status !== 'MERGED_DUPLICATE') {
      const matchedNirmal =
        r.isNirmalAddress ||
        isNirmalRecipient(r.shipToName, r.shipToAddress, r.recipient) ||
        Boolean(r.rawEmailSnippet && NIRMAL_NAME_RE.test(r.rawEmailSnippet));
      if (matchedNirmal) {
        if (r.isNirmalAddress) nirmalFlaggedCount += 1;
        else nirmalUnflaggedCount += 1;
        if (!r.expectedDelivery || !r.expectedDelivery.trim()) {
          nirmalMissingExpectedDeliveryCount += 1;
        }
      }
    }
  }

  const duplicateOrderGroups = Array.from(byOrderCi.entries())
    .filter(([, ids]) => ids.length > 1)
    .map(([orderNumber, ids]) => ({ orderNumber, ids }));
  const duplicateOrderAsinGroups = Array.from(byOrderAsin.entries())
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => ({ key, ids }));
  const sharedTrackingGroups = Array.from(trackingMap.entries())
    .filter(([, list]) => {
      const orders = new Set(list.map((x) => (x.orderNumber || '').toLowerCase()).filter(Boolean));
      return orders.size > 1;
    })
    .map(([trackingId, list]) => ({
      trackingId,
      count: list.length,
      orderNumbers: list.map((x) => x.orderNumber),
    }));

  let resetFromBaseline: Array<{ id: string; orderNumber: string | null; prevStatus: string; currStatus: string }> = [];
  if (baselinePath && fs.existsSync(baselinePath)) {
    const prev = JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as {
      statusSnapshot?: Record<string, string>;
    };
    const prevSnap = prev.statusSnapshot || {};
    const currMap = new Map(rows.map((r) => [r.id, r]));
    for (const [id, prevStatus] of Object.entries(prevSnap)) {
      if (!PROTECTED_STATUSES.has(prevStatus)) continue;
      const curr = currMap.get(id);
      if (!curr || !PROTECTED_STATUSES.has(curr.status)) {
        resetFromBaseline.push({
          id,
          orderNumber: curr?.orderNumber ?? null,
          prevStatus,
          currStatus: curr?.status ?? 'MISSING_DELETED',
        });
      }
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    mode: 'READ_ONLY',
    totalRows: rows.length,
    byStatus,
    duplicateOrderGroupsCount: duplicateOrderGroups.length,
    duplicateOrderGroups,
    duplicateOrderAsinGroupsCount: duplicateOrderAsinGroups.length,
    duplicateOrderAsinGroups,
    legacyMissingReceiveMetaCount: legacyMissingReceiveMeta.length,
    legacyMissingReceiveMeta: legacyMissingReceiveMeta.slice(0, 30),
    invalidTrackingCount: invalidTracking.length,
    invalidTracking: invalidTracking.slice(0, 50),
    sharedTrackingGroupsCount: sharedTrackingGroups.length,
    sharedTrackingGroups: sharedTrackingGroups.slice(0, 30),
    nirmalFlaggedCount,
    nirmalUnflaggedCount,
    nirmalMissingExpectedDeliveryCount,
    baselineCompared: Boolean(baselinePath && fs.existsSync(baselinePath)),
    resetOrMissingProtectedRowsCount: resetFromBaseline.length,
    resetOrMissingProtectedRows: resetFromBaseline,
    statusSnapshot: Object.fromEntries(rows.map((r) => [r.id, r.status])),
  };

  const outDir = path.resolve(process.cwd(), '..', 'artifacts');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'vine_integrity_report.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

  const consoleSummary = {
    ...report,
    statusSnapshot: `<${Object.keys(report.statusSnapshot).length} entries saved to report>`,
  };
  console.log(JSON.stringify(consoleSummary, null, 2));
  console.log(`[vine-integrity] report written to ${outPath}`);
}

run()
  .catch((err) => {
    console.error('[vine-integrity] error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
