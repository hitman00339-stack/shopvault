import { prisma } from '../prisma';
import {
  sendAdminExchangeOrderEmail,
  sendMediatorReviewReminderEmail,
} from '../utils/mailer';
import { triggerHindiVoiceCall } from '../utils/voiceOtp';

const ONE_HOUR_MS = 60 * 60 * 1000;
const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

const ADMIN_EXCHANGE_HINDI_MESSAGE =
  'नमस्ते एडमिन। शॉपवॉल्ट में एक नया एक्सचेंज या एम्प्टी बॉक्स ऑर्डर आया है। कृपया अपना डैशबोर्ड चेक करें और सेलर को डिटेल्स भेजें।';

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
    data: {
      adminNotifiedAt: new Date(),
      pendingAdminCall: false,
    },
  });

  const tasks: Array<Promise<unknown>> = [];
  if (adminPhone) {
    tasks.push(
      triggerHindiVoiceCall(adminPhone, ADMIN_EXCHANGE_HINDI_MESSAGE, {
        orderId: order.id,
        orderRef,
        dealCategory: category,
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

export async function processMediatorFifteenDayReminders(): Promise<{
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
    if (baseline + FIFTEEN_DAYS_MS >= now) continue;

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
    const mediatorDisplayName = mediatorUser?.name || cleanMedName;
    const targetPhone = mediatorUser?.phone || order.whatsappNumber || '';
    const hindiMessage = `नमस्ते ${mediatorDisplayName}। शॉपवॉल्ट से आपके एक ऑर्डर का 15 दिन पूरा हो गया है। कृपया अपना रिव्यू और स्क्रीनशॉट अपलोड करें।`;

    const tasks: Array<Promise<unknown>> = [];
    if (targetPhone) {
      tasks.push(
        triggerHindiVoiceCall(targetPhone, hindiMessage, {
          orderId: order.id,
          orderRef,
          mediatorId: mediatorUser?.id,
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
    remindedIds.push(order.id);
  }

  return {
    remindedCount: remindedIds.length,
    orderIds: remindedIds,
  };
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
  setTimeout(() => {
    void runScheduledReminders();
  }, 15_000);
}
