import { prisma } from '../prisma';
import { getPublicAppUrl } from '../utils/appUrl';
import { sendWhatsAppText } from '../services/referral/whatsappSender';
import { processPendingOrderConfirmationReminders } from '../services/referral/whatsappOrders';
import {
  isNirmalWeeklyWindowIST,
  processNirmalUnreceivedReminders,
  sendNirmalWeeklyReport,
} from '../services/vineNirmal';
import {
  sendAdminExchangeOrderEmail,
  sendMediatorDailyDigestEmail,
  sendOverdueReviewReminderEmail,
} from '../utils/mailer';
import { cleanupOldSupabaseUploads } from '../utils/supabaseStorage';
import {
  buildMediatorReminderHindiMessage,
  getShortProductName,
  isOmniDimVoiceDisabled,
  triggerAbandonedCartCall,
  triggerAdminExchangeAlertCall,
  triggerHindiVoiceCall,
} from '../utils/voiceCall';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const REMINDER_BATCH_CAP = 25;

function getOverdueThresholdHours(): number {
  const raw = Number(process.env.OVERDUE_REVIEW_THRESHOLD_HOURS ?? 240);
  return Number.isFinite(raw) && raw > 0 ? raw : 240;
}

function getReminderCooldownHours(): number {
  const raw = Number(process.env.MEDIATOR_REMINDER_COOLDOWN_HOURS ?? 24);
  return Number.isFinite(raw) && raw > 0 ? raw : 24;
}

function isMediatorDailyDigestEnabled(): boolean {
  const raw = String(process.env.MEDIATOR_DAILY_DIGEST_ENABLED ?? 'true')
    .trim()
    .toLowerCase();
  return raw !== 'false' && raw !== '0';
}

function getMediatorDailyDigestCooldownHours(): number {
  const raw = Number(process.env.MEDIATOR_DAILY_DIGEST_COOLDOWN_HOURS ?? 24);
  return Number.isFinite(raw) && raw > 0 ? raw : 24;
}

function sanitizeWaBoldText(raw: string | null | undefined, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[*_~`\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function isWithinEveningCallWindowIST(date = new Date()): boolean {
  const istHourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).format(date);
  const istHour = Number(istHourStr) % 24;
  return istHour >= 18 && istHour <= 23;
}

export async function notifyAdminForExchangeOrder(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      product: {
        select: { name: true, dealCategory: true },
      },
    },
  });

  if (!order || order.sentToSeller) return;

  const adminUser =
    (await prisma.user.findFirst({
      where: { role: 'ADMIN' },
      select: { email: true, phone: true },
    })) ??
    (await prisma.user.findFirst({
      where: { role: { equals: 'ADMIN', mode: 'insensitive' } },
      select: { email: true, phone: true },
    }));

  const adminPhone = adminUser?.phone?.trim() || '';
  const adminEmail =
    adminUser?.email || process.env.ADMIN_EMAIL || 'shivanshky@gmail.com';
  const orderRef = order.orderId || order.id.slice(-6);
  const category = order.product?.dealCategory || 'EXCHANGE';
  const productName = order.product?.name || 'ShopVault Deal';

  await prisma.order.update({
    where: { id: order.id },
    data: {
      adminNotifiedAt: new Date(),
      pendingAdminCall: !isWithinEveningCallWindowIST(),
    },
  });

  const tasks: Array<Promise<unknown>> = [];
  if (!isWithinEveningCallWindowIST()) {
    console.log('Outside 6 PM - 12 AM IST window, skipping call.');
  } else if (adminPhone) {
    tasks.push(
      triggerAdminExchangeAlertCall(adminPhone, {
        type: 'ADMIN_EXCHANGE_ALERT',
        orderId: order.id,
        orderRef,
        dealCategory: category,
      }),
    );
  } else {
    console.error(
      `Admin AI voice call skipped for order ${order.id}: ADMIN user has no phone number saved.`,
    );
  }

  if (adminEmail) {
    tasks.push(
      sendAdminExchangeOrderEmail(adminEmail, {
        orderRef,
        productName,
        dealCategory: category,
        orderAmount: order.orderAmount,
        reviewerProfileName: order.reviewerProfileName,
        screenshotUrl: order.screenshotUrl,
      }).catch((err) => {
        console.warn('Admin exchange email warning:', err);
      }),
    );
  }

  await Promise.allSettled(tasks);
}

export async function processPendingAdminExchangeFollowups(): Promise<number> {
  if (!isWithinEveningCallWindowIST()) return 0;

  const oneHourAgo = new Date(Date.now() - ONE_HOUR_MS);
  const dueOrders = await prisma.order.findMany({
    where: {
      sentToSeller: false,
      product: {
        dealCategory: { in: ['EXCHANGE', 'EMPTY_BOX'] },
      },
      OR: [
        { pendingAdminCall: true },
        { adminNotifiedAt: { lte: oneHourAgo } },
      ],
    },
    select: { id: true },
    take: 20,
  });

  let processed = 0;
  for (const item of dueOrders) {
    await notifyAdminForExchangeOrder(item.id).catch((err) => {
      console.warn(`Admin follow-up call failed for order ${item.id}:`, err);
    });
    processed += 1;
  }
  return processed;
}

export async function processMediatorTenDayReminders(): Promise<{
  remindedCount: number;
  orderIds: string[];
}> {
  const thresholdMs = getOverdueThresholdHours() * ONE_HOUR_MS;
  const cooldownMs = getReminderCooldownHours() * ONE_HOUR_MS;
  const now = Date.now();
  const cooldownCutoff = new Date(now - cooldownMs);

  const candidates = await prisma.order.findMany({
    where: {
      adminVerificationStatus: 'VERIFIED',
      reviewSubmittedAt: null,
      OR: [
        { finalReviewScreenshotUrl: null },
        { finalReviewScreenshotUrl: '' },
      ],
      reviewApprovalStatus: { in: ['NONE', ''] },
      AND: [
        {
          OR: [
            { mediatorReminderSentAt: null },
            { mediatorReminderSentAt: { lte: cooldownCutoff } },
          ],
        },
      ],
    },
    include: {
      product: { select: { name: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: REMINDER_BATCH_CAP,
  });

  const adminUsers = await prisma.user.findMany({
    where: { role: { in: ['admin', 'ADMIN'] } },
    select: { id: true },
  });

  const remindedIds: string[] = [];

  for (const order of candidates) {
    const baseline = (order.createdAt ?? order.submittedAt).getTime();
    if (!Number.isFinite(baseline) || baseline + thresholdMs > now) continue;

    // Extra defensive cooldown guard in case caller tests with mocked records
    if (
      order.mediatorReminderSentAt &&
      now - order.mediatorReminderSentAt.getTime() < cooldownMs
    ) {
      continue;
    }

    const daysOverdue = Math.max(
      1,
      Math.floor((now - (baseline + thresholdMs)) / (24 * ONE_HOUR_MS)),
    );
    const nextReminderCount = (order.mediatorReminderCount ?? 0) + 1;
    const cleanMedName = order.mediatorName.trim();

    const mediatorUser = cleanMedName
      ? await prisma.user.findFirst({
          where: {
            name: { equals: cleanMedName, mode: 'insensitive' },
            role: { in: ['mediator', 'MEDIATOR'] },
          },
          select: { id: true, name: true, phone: true, email: true },
        })
      : null;

    const orderRef = order.orderId || order.id.slice(-6);
    const productName = order.product?.name || 'ShopVault Deal';
    const shortProductName = getShortProductName(productName);
    const mediatorDisplayName = mediatorUser?.name || cleanMedName;
    const mediatorPhone = mediatorUser?.phone?.trim() || '';
    const targetVoicePhone = mediatorPhone || order.whatsappNumber || '';

    // 1. Send reminder to responsible mediator: WhatsApp first -> Email fallback
    let reminderChannel: 'WHATSAPP' | 'EMAIL' | 'NONE' = 'NONE';
    let reminderStatus: 'SENT' | 'FAILED' = 'FAILED';
    let waTimelocked = false;

    if (mediatorPhone) {
      const overdueUrl = `${getPublicAppUrl()}/mediator/overdue-reviews`;
      const waMsg = [
        '⏰ *Overdue Review Reminder*',
        '',
        `Hi *${sanitizeWaBoldText(mediatorDisplayName, 60) || 'Mediator'}*,`,
        'A review proof is still pending past the deadline:',
        '',
        `• *Order No:* ${orderRef}`,
        `• *Product:* ${sanitizeWaBoldText(productName, 60)}`,
        `• *Reviewer:* ${sanitizeWaBoldText(order.reviewerProfileName, 40) || 'N/A'}`,
        `• *Overdue By:* ${daysOverdue} day(s)`,
        '',
        '👉 *Open Pending Reviews:*',
        overdueUrl,
      ].join('\n');
      const waRes = await sendWhatsAppText(mediatorPhone, waMsg);
      if (waRes.ok) {
        reminderChannel = 'WHATSAPP';
        reminderStatus = 'SENT';
      } else if (waRes.timelocked) {
        waTimelocked = true;
      }
    }

    if (reminderStatus !== 'SENT' && mediatorUser?.email) {
      try {
        await sendOverdueReviewReminderEmail(mediatorUser.email, {
          orderRef,
          productName,
          orderDate: order.orderDate,
          reviewerProfileName: order.reviewerProfileName,
          daysOverdue,
          recipientRole: 'MEDIATOR',
        });
        reminderChannel = 'EMAIL';
        reminderStatus = 'SENT';
      } catch (err) {
        console.warn('Mediator overdue email fallback warning:', err);
        reminderChannel = 'EMAIL';
        reminderStatus = 'FAILED';
      }
    }

    if (waTimelocked && reminderStatus !== 'SENT') {
      // Keep mediatorReminderSentAt/count intact for retry after cooldown
      // and avoid duplicate in-app notifications during cooldown ticks.
      console.info('[mediator-reminder]', {
        orderId: order.id,
        daysOverdue,
        channel: reminderChannel,
        status: 'DEFERRED_TIMELOCK',
      });
      continue;
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        mediatorReminderSentAt: new Date(now),
        mediatorReminderChannel: reminderChannel,
        mediatorReminderStatus: reminderStatus,
        mediatorReminderCount: nextReminderCount,
      },
    });

    console.info('[mediator-reminder]', {
      orderId: order.id,
      daysOverdue,
      channel: reminderChannel,
      status: reminderStatus,
      count: nextReminderCount,
    });

    const notificationRows: Array<{
      userId: string;
      title: string;
      message: string;
      type: string;
    }> = [];

    // Notify Admins on first overdue and escalate clearly on repeat overdue (count >= 2)
    for (const admin of adminUsers) {
      notificationRows.push({
        userId: admin.id,
        title:
          nextReminderCount >= 2
            ? `Repeat Overdue Escalation (#${nextReminderCount} · ${daysOverdue}d)`
            : `Overdue Review (${daysOverdue}d)`,
        message: `Order #${orderRef} (${productName}${mediatorDisplayName ? ` · Mediator: ${mediatorDisplayName}` : ''}) passed deadline without review/rating upload. Reminder: ${reminderChannel}/${reminderStatus}.`,
        type: 'WARNING',
      });
    }

    if (mediatorUser?.id) {
      notificationRows.push({
        userId: mediatorUser.id,
        title: `Pending Review Overdue (${daysOverdue}d)`,
        message: `Order #${orderRef} (${productName}) is ${daysOverdue} day(s) overdue. Please submit or request the review/rating proof.`,
        type: 'WARNING',
      });
    }

    if (
      nextReminderCount === 1 &&
      order.userId &&
      order.userId !== mediatorUser?.id &&
      !adminUsers.some((a) => a.id === order.userId)
    ) {
      notificationRows.push({
        userId: order.userId,
        title: '10-Day Review Window Open',
        message: `Order #${orderRef} (${productName}) is ready for review/rating proof upload in My Orders.`,
        type: 'WARNING',
      });
    }

    const tasks: Array<Promise<unknown>> = [];
    if (notificationRows.length > 0) {
      tasks.push(
        prisma.notification
          .createMany({ data: notificationRows })
          .catch((err) => {
            console.warn('Overdue review in-app notification warning:', err);
          }),
      );
    }

    // Keep existing voice call only on the first reminder to avoid daily call spam
    if (nextReminderCount === 1 && targetVoicePhone && cleanMedName) {
      if (isOmniDimVoiceDisabled()) {
        console.info('OmniDimension voice call skipped (disabled/no balance)');
      } else {
        tasks.push(
          triggerHindiVoiceCall(
            targetVoicePhone,
            buildMediatorReminderHindiMessage(shortProductName),
            {
              type: 'MEDIATOR_REMINDER',
              orderId: order.id,
              orderRef,
              mediatorId: mediatorUser?.id,
              mediatorName: mediatorDisplayName,
              productName: shortProductName,
            },
          ).catch(() => false),
        );
      }
    }

    await Promise.allSettled(tasks);
    remindedIds.push(order.id);
  }

  return {
    remindedCount: remindedIds.length,
    orderIds: remindedIds,
  };
}

export async function processAbandonedCarts(): Promise<{
  calledCount: number;
  cartIds: string[];
}> {
  const cutoff = new Date(Date.now() - TEN_MINUTES_MS);
  const dueCarts = await prisma.abandonedCart.findMany({
    where: {
      isCalled: false,
      isConverted: false,
      createdAt: { lte: cutoff },
      user: {
        role: { equals: 'user', mode: 'insensitive' },
      },
    },
    include: {
      user: { select: { id: true, name: true, phone: true, role: true } },
      product: { select: { id: true, name: true } },
    },
    take: 50,
  });

  const calledIds: string[] = [];
  for (const cart of dueCarts) {
    if ((cart.user?.role ?? '').trim().toLowerCase() !== 'user') {
      continue;
    }
    const targetPhone = cart.user?.phone?.trim() || '';
    const shortProductName = getShortProductName(
      cart.product?.name || 'ShopVault Deal',
      4,
    );

    if (!targetPhone) {
      console.warn(
        `Abandoned cart AI call skipped for ${cart.id}: user ${cart.userId} has no phone number.`,
      );
      continue;
    }

    const called = await triggerAbandonedCartCall(
      targetPhone,
      shortProductName,
      {
        type: 'ABANDONED_CART',
        abandonedCartId: cart.id,
        productId: cart.productId,
        userId: cart.userId,
        productName: shortProductName,
      },
    ).catch((err) => {
      console.warn(`Abandoned cart AI call failed for ${cart.id}:`, err);
      return false;
    });

    if (called) {
      await prisma.abandonedCart.update({
        where: { id: cart.id },
        data: { isCalled: true },
      });
      calledIds.push(cart.id);
    }
  }

  return {
    calledCount: calledIds.length,
    cartIds: calledIds,
  };
}

export interface CleanupResult {
  abandonedCartsDeleted: number;
  notificationsDeleted: number;
  sharedLedgersDeleted: number;
  sharedMediatorViewsDeleted: number;
  sharedSpecialCatalogsDeleted: number;
  orphanStorageFilesRemoved: number;
}

export async function cleanupBloatedRecords(): Promise<CleanupResult> {
  const now = Date.now();
  const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(now - 60 * 24 * 60 * 60 * 1000);

  const [
    abandonedRes,
    notifRes,
    sharedLedgerRes,
    sharedMediatorRes,
    sharedSpecialRes,
  ] = await Promise.all([
    prisma.abandonedCart.deleteMany({
      where: {
        OR: [
          { createdAt: { lt: thirtyDaysAgo } },
          {
            createdAt: { lt: sevenDaysAgo },
            OR: [{ isCalled: true }, { isConverted: true }],
          },
        ],
      },
    }),
    prisma.notification.deleteMany({
      where: {
        isRead: true,
        createdAt: { lt: thirtyDaysAgo },
      },
    }),
    prisma.sharedLedger.deleteMany({
      where: { createdAt: { lt: sixtyDaysAgo } },
    }),
    prisma.sharedMediatorView.deleteMany({
      where: { createdAt: { lt: sixtyDaysAgo } },
    }),
    prisma.sharedSpecialCatalog.deleteMany({
      where: { createdAt: { lt: sixtyDaysAgo } },
    }),
  ]);

  let orphanStorageFilesRemoved = 0;
  try {
    const [prodImgs, orderImgs, supportImgs] = await Promise.all([
      prisma.product.findMany({ select: { imageUrl: true }, take: 2000 }),
      prisma.order.findMany({
        select: { screenshotUrl: true, finalReviewScreenshotUrl: true },
        take: 5000,
      }),
      prisma.supportTicket.findMany({
        where: { attachmentUrl: { not: null } },
        select: { attachmentUrl: true },
        take: 2000,
      }),
    ]);

    const referencedUrls = new Set<string>();
    for (const p of prodImgs) {
      if (p.imageUrl && !p.imageUrl.startsWith('data:')) {
        referencedUrls.add(p.imageUrl);
      }
    }
    for (const o of orderImgs) {
      if (o.screenshotUrl) referencedUrls.add(o.screenshotUrl);
      if (o.finalReviewScreenshotUrl) {
        referencedUrls.add(o.finalReviewScreenshotUrl);
      }
    }
    for (const t of supportImgs) {
      if (t.attachmentUrl) referencedUrls.add(t.attachmentUrl);
    }

    orphanStorageFilesRemoved = await cleanupOldSupabaseUploads(
      60,
      referencedUrls,
    );
  } catch (err) {
    console.warn('Orphan storage cleanup warning:', err);
  }

  return {
    abandonedCartsDeleted: abandonedRes.count,
    notificationsDeleted: notifRes.count,
    sharedLedgersDeleted: sharedLedgerRes.count,
    sharedMediatorViewsDeleted: sharedMediatorRes.count,
    sharedSpecialCatalogsDeleted: sharedSpecialRes.count,
    orphanStorageFilesRemoved,
  };
}

export async function processMediatorDailyDigests(): Promise<{
  sentCount: number;
  mediatorIds: string[];
}> {
  if (!isMediatorDailyDigestEnabled()) {
    return { sentCount: 0, mediatorIds: [] };
  }

  const now = Date.now();
  const thresholdMs = getOverdueThresholdHours() * ONE_HOUR_MS;
  const tenDaysAgo = new Date(now - thresholdMs);
  const cooldownMs = getMediatorDailyDigestCooldownHours() * ONE_HOUR_MS;
  const cooldownCutoff = new Date(now - cooldownMs);
  const dashboardUrl = `${getPublicAppUrl()}/mediator/overdue-reviews`;

  const mediators = await prisma.user.findMany({
    where: { role: { in: ['mediator', 'MEDIATOR'] } },
    select: { id: true, name: true, email: true, phone: true },
  });

  const sentMediatorIds: string[] = [];

  for (const mediator of mediators) {
    try {
      const recentDigest = await prisma.notification.findFirst({
        where: {
          userId: mediator.id,
          type: 'DAILY_REVIEW_DIGEST',
          createdAt: { gte: cooldownCutoff },
        },
        select: { id: true },
      });
      if (recentDigest) continue;

      const cleanMedName = mediator.name.trim();
      const pendingOrders = await prisma.order.findMany({
        where: {
          AND: [
            { adminVerificationStatus: 'VERIFIED' },
            { reviewSubmittedAt: null },
            { createdAt: { lte: tenDaysAgo } },
            {
              OR: [
                { finalReviewScreenshotUrl: null },
                { finalReviewScreenshotUrl: '' },
              ],
            },
            { reviewApprovalStatus: { in: ['NONE', ''] } },
            {
              OR: [
                { userId: mediator.id },
                ...(cleanMedName
                  ? [
                      {
                        mediatorName: {
                          equals: cleanMedName,
                          mode: 'insensitive' as const,
                        },
                      },
                    ]
                  : []),
              ],
            },
          ],
        },
        include: {
          product: { select: { name: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });

      if (pendingOrders.length === 0) continue;

      const pendingCount = pendingOrders.length;
      const mediatorDisplayName = sanitizeWaBoldText(cleanMedName, 60) || 'Mediator';
      const digestItems = pendingOrders.slice(0, 5).map((order) => {
        const baseline = (order.createdAt ?? order.submittedAt).getTime();
        const daysOverdue = Number.isFinite(baseline)
          ? Math.max(1, Math.floor((now - (baseline + thresholdMs)) / (24 * ONE_HOUR_MS)))
          : 1;
        const orderRef = order.orderId || order.id.slice(-6);
        const productName = sanitizeWaBoldText(
          order.product?.name || 'ShopVault Deal',
          48,
        );
        const reviewerName = sanitizeWaBoldText(order.reviewerProfileName, 32);
        return { orderRef, productName, reviewerName, daysOverdue };
      });
      const extraCount = Math.max(0, pendingCount - digestItems.length);

      const itemLines = digestItems.map((item) => {
        const meta = item.reviewerName
          ? `${item.productName} (${item.reviewerName})`
          : item.productName;
        return `• Order #${item.orderRef} — ${meta} — ${item.daysOverdue}d overdue`;
      });
      if (extraCount > 0) {
        itemLines.push(`• ...and ${extraCount} more pending deal(s)`);
      }

      const waMsg = [
        '📋 *Daily Pending Reviews Summary*',
        '',
        `Hi *${mediatorDisplayName}*,`,
        `You have *${pendingCount}* pending review(s)/deal(s) awaiting action.`,
        '',
        ...itemLines,
        '',
        '👉 *Open your pending reviews:*',
        dashboardUrl,
      ].join('\n');

      // Use User.phone only (never buyer Order.whatsappNumber); fallback to Email
      const mediatorPhone = mediator.phone?.trim() || '';
      let channel: 'WHATSAPP' | 'EMAIL' | 'NONE' = 'NONE';
      let status: 'SENT' | 'FAILED' = 'FAILED';
      let waTimelocked = false;

      if (mediatorPhone) {
        const waRes = await sendWhatsAppText(mediatorPhone, waMsg);
        if (waRes.ok) {
          channel = 'WHATSAPP';
          status = 'SENT';
        } else if (waRes.timelocked) {
          waTimelocked = true;
        }
      }

      if (status !== 'SENT' && mediator.email) {
        try {
          await sendMediatorDailyDigestEmail(mediator.email, {
            mediatorName: mediatorDisplayName,
            pendingCount,
            items: digestItems,
            dashboardUrl,
          });
          channel = 'EMAIL';
          status = 'SENT';
        } catch (err) {
          console.warn('Mediator daily digest email fallback warning:', err);
          channel = 'EMAIL';
          status = 'FAILED';
        }
      }

      if (status !== 'SENT' && waTimelocked) {
        // Leave DAILY_REVIEW_DIGEST suppression row unwritten so the digest retries after cooldown.
        console.info('[mediator-daily-digest]', {
          mediatorId: mediator.id,
          pendingCount,
          channel,
          status: 'DEFERRED_TIMELOCK',
        });
        continue;
      }

      await prisma.notification
        .create({
          data: {
            userId: mediator.id,
            title: `Daily Pending Reviews (${pendingCount})`,
            message: `You have ${pendingCount} pending review(s) awaiting action. Open ${dashboardUrl} (${channel}/${status}).`,
            type: 'DAILY_REVIEW_DIGEST',
          },
        })
        .catch((err) => {
          console.warn('Mediator daily digest notification warning:', err);
        });

      console.info('[mediator-daily-digest]', {
        mediatorId: mediator.id,
        pendingCount,
        channel,
        status,
      });

      if (status === 'SENT') {
        sentMediatorIds.push(mediator.id);
      }
    } catch (err) {
      console.warn(`Mediator daily digest warning for ${mediator.id}:`, err);
    }
  }

  return {
    sentCount: sentMediatorIds.length,
    mediatorIds: sentMediatorIds,
  };
}

let lastCleanupRunAt = 0;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export async function runScheduledReminders(): Promise<void> {
  await Promise.allSettled([
    processPendingAdminExchangeFollowups(),
    processMediatorTenDayReminders(),
    processMediatorDailyDigests(),
    processPendingOrderConfirmationReminders(),
    processAbandonedCarts(),
    processNirmalUnreceivedReminders(),
    ...(isNirmalWeeklyWindowIST() ? [sendNirmalWeeklyReport()] : []),
  ]);
  if (Date.now() - lastCleanupRunAt >= CLEANUP_INTERVAL_MS) {
    lastCleanupRunAt = Date.now();
    await cleanupBloatedRecords().catch((err) => {
      console.warn('Scheduled DB/storage cleanup warning:', err);
    });
  }
}

let schedulerHandle: NodeJS.Timeout | null = null;

export function startReminderScheduler(): void {
  if (schedulerHandle) return;
  schedulerHandle = setInterval(() => {
    void runScheduledReminders();
  }, CHECK_INTERVAL_MS);
  setTimeout(() => {
    void runScheduledReminders();
  }, 15_000);
}
