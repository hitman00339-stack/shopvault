import { prisma } from '../prisma';
import {
  sendAdminExchangeOrderEmail,
  sendMediatorReviewReminderEmail,
} from '../utils/mailer';
import { sendVoiceAlert } from '../utils/voiceOtp';

const ONE_HOUR_MS = 60 * 60 * 1000;
const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function isWithinEveningCallWindowIST(date = new Date()): boolean {
  const istMillis = date.getTime() + 5.5 * 60 * 60 * 1000;
  const istHour = new Date(istMillis).getUTCHours();
  return istHour >= 18 && istHour < 22;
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

  const adminUser = await prisma.user.findFirst({
    where: {
      OR: [
        { email: 'shivanshky@gmail.com' },
        { role: { in: ['admin', 'ADMIN'] } },
      ],
    },
    select: { email: true, phone: true },
  });

  const adminPhone =
    adminUser?.phone || process.env.ADMIN_PHONE || '';
  const adminEmail =
    adminUser?.email || process.env.ADMIN_EMAIL || 'shivanshky@gmail.com';
  const orderRef = order.orderId || order.id.slice(-6);
  const category = order.product?.dealCategory || 'EXCHANGE';
  const productName = order.product?.name || 'ShopVault Deal';

  await prisma.order.update({
    where: { id: order.id },
    data: { adminNotifiedAt: new Date() },
  });

  const tasks: Array<Promise<unknown>> = [];
  if (adminPhone) {
    tasks.push(
      sendVoiceAlert(
        adminPhone,
        'You have a new empty/exchange order. Please check the dashboard.',
        {
          orderId: order.id,
          orderRef,
          dealCategory: category,
        },
      ).catch((err) => {
        console.warn('Admin exchange voice call warning:', err);
      }),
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
      }).catch((err) => {
        console.warn('Admin exchange email warning:', err);
      }),
    );
  }

  await Promise.allSettled(tasks);
}

async function processPendingAdminExchangeFollowups(): Promise<void> {
  const oneHourAgo = new Date(Date.now() - ONE_HOUR_MS);
  const dueOrders = await prisma.order.findMany({
    where: {
      sentToSeller: false,
      adminNotifiedAt: { lte: oneHourAgo },
      product: {
        dealCategory: { in: ['EXCHANGE', 'EMPTY_BOX'] },
      },
    },
    select: { id: true },
    take: 20,
  });

  for (const item of dueOrders) {
    await notifyAdminForExchangeOrder(item.id).catch((err) => {
      console.warn(`Admin 1h retry failed for order ${item.id}:`, err);
    });
  }
}

async function processMediatorFifteenDayReminders(): Promise<void> {
  const candidates = await prisma.order.findMany({
    where: {
      finalReviewScreenshotUrl: null,
      mediatorReminderSentAt: null,
      reviewApprovalStatus: { not: 'APPROVED' },
    },
    include: {
      product: { select: { name: true } },
    },
    take: 50,
  });

  const now = Date.now();
  for (const order of candidates) {
    const orderTimestamp = Date.parse(order.orderDate);
    const baseline = Number.isFinite(orderTimestamp)
      ? orderTimestamp
      : order.submittedAt.getTime();
    if (baseline + FIFTEEN_DAYS_MS >= now) continue;

    const mediatorUser = order.mediatorName.trim()
      ? await prisma.user.findFirst({
          where: {
            name: { equals: order.mediatorName.trim(), mode: 'insensitive' },
            role: { in: ['mediator', 'MEDIATOR'] },
          },
          select: { phone: true, email: true },
        })
      : null;

    await prisma.order.update({
      where: { id: order.id },
      data: { mediatorReminderSentAt: new Date() },
    });

    const orderRef = order.orderId || order.id.slice(-6);
    const productName = order.product?.name || 'ShopVault Deal';

    const tasks: Array<Promise<unknown>> = [];
    if (mediatorUser?.phone) {
      tasks.push(
        sendVoiceAlert(
          mediatorUser.phone,
          'Your order from ShopVault needs a review/rating upload. Please submit it now.',
          { orderId: order.id, orderRef },
        ).catch((err) => {
          console.warn('Mediator review voice reminder warning:', err);
        }),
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
  }
}

export async function runScheduledReminders(): Promise<void> {
  await Promise.allSettled([
    processPendingAdminExchangeFollowups(),
    processMediatorFifteenDayReminders(),
  ]);
}

let schedulerHandle: NodeJS.Timeout | null = null;

export function startReminderScheduler(): void {
  if (schedulerHandle) return;
  schedulerHandle = setInterval(() => {
    void runScheduledReminders();
  }, CHECK_INTERVAL_MS);
  // Run an initial check shortly after startup without blocking boot.
  setTimeout(() => {
    void runScheduledReminders();
  }, 15_000);
}
