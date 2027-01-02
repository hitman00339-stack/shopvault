import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { prisma } from '../prisma';
import {
  isNirmalRecipient,
  normalizeNirmalWhatsappPhone,
} from '../services/vineNirmal';

dotenv.config();

const APPLY_MODE = process.argv.includes('--apply');
const TARGET_NIRMAL_PHONE = '918175044956';

function extractSnippetShipTo(snippet: string | null): string | null {
  if (!snippet) return null;
  const hit = snippet.match(
    /\b(?:ship\s+to|deliver\s+to|shipping\s+address|recipient)\s*[:\-]?\s*([A-Za-z][A-Za-z.\s]{1,50}?)(?=\s+(?:order|track|arriving|total|india|₹|\d{3}-)|[,|\n]|$)/i,
  );
  if (!hit) return null;
  const val = hit[1].replace(/\s+/g, ' ').trim();
  return val.length >= 2 ? val.slice(0, 120) : null;
}

function extractSnippetExpectedDelivery(snippet: string | null): string | null {
  if (!snippet) return null;
  const hit = snippet.match(
    /\b((?:Arriving|Delivered|Expected)\s+[A-Za-z0-9,\s]{2,32}?)(?=\s+(?:order|track|ship|total|\||$)|\.|,|$)/i,
  );
  return hit ? hit[1].replace(/\s+/g, ' ').trim().slice(0, 48) : null;
}

async function countSummary() {
  const rows = await prisma.vineExpected.findMany({
    select: {
      id: true,
      orderNumber: true,
      trackingId: true,
      status: true,
      recipient: true,
      shipToName: true,
      shipToAddress: true,
      rawEmailSnippet: true,
      isNirmalAddress: true,
      expectedDate: true,
      expectedDelivery: true,
      productTitle: true,
      receivedAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const byStatus: Record<string, number> = {};
  const falsePositives: typeof rows = [];
  const nirmalUnflagged: typeof rows = [];
  const orderMap = new Map<string, typeof rows>();
  const trackingMap = new Map<string, typeof rows>();

  for (const r of rows) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;

    // Field-scoped recipient rule: ONLY check shipToName, shipToAddress (place-scrubbed), and explicit recipient.
    // Never check productTitle, description, notes, trackingId, or rawEmailSnippet body.
    const matchesFieldNirmal = isNirmalRecipient(
      r.shipToName,
      r.shipToAddress,
      r.recipient,
    );
    if (r.isNirmalAddress && !matchesFieldNirmal) {
      falsePositives.push(r);
    }
    if (matchesFieldNirmal && !r.isNirmalAddress && r.status !== 'MERGED_DUPLICATE') {
      nirmalUnflagged.push(r);
    }

    const ordKey = (r.orderNumber || '').trim().toLowerCase();
    if (ordKey) {
      if (!orderMap.has(ordKey)) orderMap.set(ordKey, []);
      orderMap.get(ordKey)!.push(r);
    }

    const trkKey = (r.trackingId || '').trim().toUpperCase();
    if (trkKey) {
      if (!trackingMap.has(trkKey)) trackingMap.set(trkKey, []);
      trackingMap.get(trkKey)!.push(r);
    }
  }

  const duplicateOrderGroups = Array.from(orderMap.entries())
    .filter(([, group]) => group.length > 1)
    .map(([orderNumber, group]) => ({
      orderNumber,
      ids: group.map((g) => g.id),
      statuses: group.map((g) => g.status),
    }));

  const sharedTrackingBoxes = Array.from(trackingMap.entries())
    .filter(([, group]) => {
      const distinctOrders = new Set(group.map((g) => (g.orderNumber || '').toLowerCase()));
      return distinctOrders.size > 1;
    })
    .map(([trackingId, group]) => ({
      trackingId,
      orderNumbers: group.map((g) => g.orderNumber),
      count: group.length,
    }));

  const missingExpectedDelivery = rows.filter(
    (r) => !r.expectedDelivery && (r.expectedDate || extractSnippetExpectedDelivery(r.rawEmailSnippet)),
  );

  return {
    totalRows: rows.length,
    byStatus,
    nirmalFlaggedCount: rows.filter((r) => r.isNirmalAddress && r.status !== 'MERGED_DUPLICATE').length,
    falsePositivesCount: falsePositives.length,
    falsePositives: falsePositives.map((r) => ({
      id: r.id,
      orderNumber: r.orderNumber,
      status: r.status,
      shipToName: r.shipToName,
    })),
    nirmalUnflaggedCount: nirmalUnflagged.length,
    nirmalUnflagged,
    duplicateOrderGroups,
    sharedTrackingBoxes,
    missingExpectedDeliveryCount: missingExpectedDelivery.length,
    missingExpectedDelivery,
    rows,
  };
}

async function run() {
  console.log(`[vine-nirmal-audit] mode=${APPLY_MODE ? 'APPLY' : 'DRY_RUN'}`);

  const before = await countSummary();
  const receiversBefore = await prisma.vineReceiver.findMany({
    select: { id: true, name: true, whatsappPhone: true, linkedMediatorId: true, isActive: true },
    orderBy: { name: 'asc' },
  });
  const nirmalReceivers = receiversBefore.filter((r) => /nirmal/i.test(r.name));

  const actions: Array<Record<string, unknown>> = [];

  if (APPLY_MODE) {
    // 1a. Unflag FALSE-POSITIVE rows where isNirmalAddress=true but strict shipToName does NOT match.
    //     Never delete rows; never touch status / receivedAt / receivedByReceiverName.
    for (const fp of before.falsePositives) {
      await prisma.vineExpected.update({
        where: { id: fp.id },
        data: {
          isNirmalAddress: false,
          nirmalNotifiedAt: null,
          nirmalReminderSentAt: null,
        },
      });
      actions.push({
        type: 'UNFLAG_FALSE_POSITIVE',
        id: fp.id,
        orderNumber: fp.orderNumber,
        status: fp.status,
        shipToName: fp.shipToName,
      });
    }

    // 1b. Safe backfill: expectedDelivery (+ strict shipToName match only; never auto-flag from address/snippet/title)
    for (const r of before.rows) {
      if (r.status === 'MERGED_DUPLICATE') continue;
      const snippetShipTo = !r.shipToName ? extractSnippetShipTo(r.rawEmailSnippet) : null;
      const snippetEta =
        !r.expectedDelivery
          ? r.expectedDate || extractSnippetExpectedDelivery(r.rawEmailSnippet)
          : null;
      const effectiveShipToName = r.shipToName || snippetShipTo;
      const shouldFlagNirmal =
        !r.isNirmalAddress &&
        isNirmalRecipient(effectiveShipToName, r.shipToAddress, r.recipient);

      const data: Record<string, unknown> = {};
      if (shouldFlagNirmal) data.isNirmalAddress = true;
      if (snippetShipTo && !r.shipToName) data.shipToName = snippetShipTo;
      if (snippetEta && !r.expectedDelivery) data.expectedDelivery = snippetEta;

      if (Object.keys(data).length > 0) {
        await prisma.vineExpected.update({ where: { id: r.id }, data });
        actions.push({ type: 'BACKFILL', id: r.id, orderNumber: r.orderNumber, fields: Object.keys(data) });
      }
    }

    // 2. Exact duplicate orderNumber safe handling (keep earliest; never touch legitimate shared-tracking boxes!)
    for (const grp of before.duplicateOrderGroups) {
      const groupRows = before.rows.filter((r) => grp.ids.includes(r.id));
      const keeper = groupRows[0];
      for (let i = 1; i < groupRows.length; i += 1) {
        const dup = groupRows[i];
        const sameStatus = dup.status === keeper.status;
        const sameRecv = (dup.receivedAt?.toISOString() ?? null) === (keeper.receivedAt?.toISOString() ?? null);
        if (!sameStatus || !sameRecv) {
          actions.push({
            type: 'DUPLICATE_SKIPPED_DIFF_STATE',
            orderNumber: grp.orderNumber,
            keeperId: keeper.id,
            dupId: dup.id,
          });
          continue;
        }
        const logCount = await prisma.vineReceivedLog.count({ where: { expectedId: dup.id } });
        if (logCount > 0) {
          await prisma.vineReceivedLog.updateMany({
            where: { expectedId: dup.id },
            data: { expectedId: keeper.id },
          });
          await prisma.vineExpected.update({
            where: { id: dup.id },
            data: { status: 'MERGED_DUPLICATE' },
          });
          actions.push({
            type: 'DUPLICATE_ARCHIVED_MERGED_LOGS',
            orderNumber: grp.orderNumber,
            keeperId: keeper.id,
            dupId: dup.id,
            movedLogs: logCount,
          });
        } else {
          await prisma.vineExpected.delete({ where: { id: dup.id } });
          actions.push({
            type: 'DUPLICATE_DELETED_SAFE',
            orderNumber: grp.orderNumber,
            keeperId: keeper.id,
            dupId: dup.id,
          });
        }
      }
    }

    // 3. Ensure Nirmal VineReceiver record has 918175044956
    const normalizedTarget = normalizeNirmalWhatsappPhone(TARGET_NIRMAL_PHONE)!;
    for (const rcv of nirmalReceivers) {
      if (normalizeNirmalWhatsappPhone(rcv.whatsappPhone) !== normalizedTarget) {
        await prisma.vineReceiver.update({
          where: { id: rcv.id },
          data: { whatsappPhone: normalizedTarget },
        });
        actions.push({
          type: 'SET_NIRMAL_RECEIVER_PHONE',
          receiverId: rcv.id,
          receiverName: rcv.name,
          phoneMasked: `••••••${normalizedTarget.slice(-4)}`,
        });
      }
    }
  }

  const after = APPLY_MODE ? await countSummary() : before;
  const receiversAfter = await prisma.vineReceiver.findMany({
    select: { id: true, name: true, whatsappPhone: true, isActive: true },
    orderBy: { name: 'asc' },
  });

  const report = {
    generatedAt: new Date().toISOString(),
    mode: APPLY_MODE ? 'APPLY' : 'DRY_RUN',
    before: {
      totalRows: before.totalRows,
      byStatus: before.byStatus,
      nirmalFlaggedCount: before.nirmalFlaggedCount,
      falsePositivesCount: before.falsePositivesCount,
      falsePositives: before.falsePositives,
      nirmalUnflaggedCount: before.nirmalUnflaggedCount,
      duplicateOrderGroups: before.duplicateOrderGroups,
      sharedTrackingBoxesCount: before.sharedTrackingBoxes.length,
      sharedTrackingBoxes: before.sharedTrackingBoxes.slice(0, 30),
      missingExpectedDeliveryCount: before.missingExpectedDeliveryCount,
    },
    after: {
      totalRows: after.totalRows,
      byStatus: after.byStatus,
      nirmalFlaggedCount: after.nirmalFlaggedCount,
      falsePositivesCount: after.falsePositivesCount,
      nirmalUnflaggedCount: after.nirmalUnflaggedCount,
      duplicateOrderGroups: after.duplicateOrderGroups,
      sharedTrackingBoxesCount: after.sharedTrackingBoxes.length,
      missingExpectedDeliveryCount: after.missingExpectedDeliveryCount,
    },
    nirmalReceivers: receiversAfter
      .filter((r) => /nirmal/i.test(r.name))
      .map((r) => ({
        id: r.id,
        name: r.name,
        isActive: r.isActive,
        phoneConfigured: Boolean(r.whatsappPhone),
        phoneMasked: r.whatsappPhone ? `••••••${r.whatsappPhone.slice(-4)}` : null,
      })),
    actionsCount: actions.length,
    actions: actions.slice(0, 100),
  };

  const outDir = path.resolve(process.cwd(), '..', 'artifacts');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'vine_nirmal_false_positive_report.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

  console.log(JSON.stringify(report, null, 2));
  console.log(`[vine-nirmal-audit] report written to ${outPath}`);
}

run()
  .catch((err) => {
    console.error('[vine-nirmal-audit] error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
