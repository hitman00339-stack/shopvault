import { prisma } from '../prisma';
import {
  sendAdminExchangeOrderEmail,
  sendMediatorReviewReminderEmail,
} from '../utils/mailer';
import {
  buildMediatorReminderHindiMessage,
  getShortProductName,
  triggerAbandonedCartCall,
  triggerAdminExchangeAlertCall,
  triggerHindiVoiceCall,
} from '../utils/voiceCall';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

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
  const candidates = await prisma.order.findMany({
    where: {
      OR: [
        { finalReviewScreenshotUrl: null },
        { finalReviewScreenshotUrl: '' },
      ],
      mediatorReminderSentAt: null,
      reviewApprovalStatus: { not: 'APPROVED' },
      mediatorName: { not: '' },
    },
    include: {
      product: { select: { name: true } },
    },
    take: 50,
  });

  const now = Date.now();
  const remindedIds: string[] = [];

  for (const order of candidates) {
    const orderTimestamp = Date.parse(order.orderDate);
    const baseline = Number.isFinite(orderTimestamp)
      ? orderTimestamp
      : order.submittedAt.getTime();
    if (baseline + TEN_DAYS_MS >= now) continue;

    const cleanMedName = order.mediatorName.trim();
    if (!cleanMedName) continue;

    const mediatorUser = await prisma.user.findFirst({
      where: {
        name: { equals: cleanMedName, mode: 'insensitive' },
        role: { in: ['mediator', 'MEDIATOR'] },
      },
      select: { id: true, name: true, phone: true, email: true },
    });

    await prisma.order.update({
      where: { id: order.id },
      data: { mediatorReminderSentAt: new Date() },
    });

    const orderRef = order.orderId || order.id.slice(-6);
    const productName = order.product?.name || 'ShopVault Deal';
    const shortProductName = getShortProductName(productName);
    const mediatorDisplayName = mediatorUser?.name || cleanMedName;
    const targetPhone = mediatorUser?.phone || order.whatsappNumber || '';

    const tasks: Array<Promise<unknown>> = [];
    if (targetPhone) {
      tasks.push(
        triggerHindiVoiceCall(
          targetPhone,
          buildMediatorReminderHindiMessage(shortProductName),
          {
            type: 'MEDIATOR_REMINDER',
            orderId: order.id,
            orderRef,
            mediatorId: mediatorUser?.id,
            mediatorName: mediatorDisplayName,
            productName: shortProductName,
          },
        ),
      );
    }

    if (mediatorUser?.email) {
      tasks.push(
        sendMediatorReviewReminderEmail(mediatorUser.email, {
          orderRef,
          productName,
          orderDate: order.orderDate,
          reviewerProfileName: order.reviewerProfileName,
        }).catch((err) => {
          console.warn('Mediator review email reminder warning:', err);
        }),
      );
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

export async function runScheduledReminders(): Promise<void> {
  await Promise.allSettled([
    processPendingAdminExchangeFollowups(),
    processMediatorTenDayReminders(),
    processAbandonedCarts(),
  ]);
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
