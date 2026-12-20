import { Router, type Request, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import {
  cleanupBloatedRecords,
  processAbandonedCarts,
  processMediatorTenDayReminders,
  processPendingAdminExchangeFollowups,
} from '../jobs/reminders';
import {
  getShortProductName,
  triggerAbandonedCartCall,
} from '../utils/voiceCall';

const router = Router();

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return true;
  const authHeader = req.headers.authorization ?? '';
  return authHeader === `Bearer ${secret}`;
}

router.get('/mediator-reminders', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isAuthorizedCron(req)) {
      res.status(401).json({ error: 'Unauthorized cron trigger.' });
      return;
    }

    const [mediatorResult, adminFollowups, abandonedResult] = await Promise.all([
      processMediatorTenDayReminders(),
      processPendingAdminExchangeFollowups(),
      processAbandonedCarts(),
    ]);

    res.json({
      ok: true,
      remindedCount: mediatorResult.remindedCount,
      orderIds: mediatorResult.orderIds,
      adminCallsTriggered: adminFollowups,
      abandonedCallsTriggered: abandonedResult.calledCount,
    });
  } catch (err) {
    console.error('Cron mediator-reminders error:', err);
    res.status(500).json({ error: 'Failed to process mediator reminders.' });
  }
});

router.get('/abandoned-carts', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isAuthorizedCron(req)) {
      res.status(401).json({ error: 'Unauthorized cron trigger.' });
      return;
    }
    const result = await processAbandonedCarts();
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Cron abandoned-carts error:', err);
    res.status(500).json({ error: 'Failed to process abandoned carts.' });
  }
});

router.get('/cleanup', async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isAuthorizedCron(req)) {
      res.status(401).json({ error: 'Unauthorized cron trigger.' });
      return;
    }
    const summary = await cleanupBloatedRecords();
    res.json({ ok: true, ...summary });
  } catch (err) {
    console.error('Cron cleanup error:', err);
    res.status(500).json({ error: 'Failed to run storage/DB cleanup.' });
  }
});

router.post(
  '/test-abandoned-call',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const requestedCartId = String(
        (req.body as { cartId?: string })?.cartId ?? '',
      ).trim();

      if (requestedCartId) {
        const cart = await prisma.abandonedCart.findUnique({
          where: { id: requestedCartId },
          include: {
            user: { select: { id: true, name: true, phone: true, role: true } },
            product: { select: { id: true, name: true } },
          },
        });

        if (!cart) {
          res.status(404).json({
            error: 'Abandoned cart record not found.',
          });
          return;
        }

        if ((cart.user?.role ?? '').trim().toLowerCase() !== 'user') {
          res.status(400).json({
            error: 'Abandoned cart AI calls are restricted to regular users.',
          });
          return;
        }

        const targetPhone = cart.user?.phone?.trim() || '';
        if (!targetPhone) {
          res.status(400).json({
            error: `User "${cart.user?.name ?? 'User'}" has no saved phone number.`,
          });
          return;
        }

        const shortProductName = getShortProductName(
          cart.product?.name || 'ShopVault Deal',
          4,
        );
        const called = await triggerAbandonedCartCall(
          targetPhone,
          shortProductName,
          {
            abandonedCartId: cart.id,
            productId: cart.productId,
            userId: cart.userId,
            productName: shortProductName,
            isTestCall: false,
          },
        );

        if (!called) {
          res.status(502).json({
            error: 'Failed to dispatch OmniDimension Hindi voice call.',
          });
          return;
        }

        await prisma.abandonedCart.update({
          where: { id: cart.id },
          data: { isCalled: true },
        });

        res.json({
          ok: true,
          id: cart.id,
          userName: cart.user?.name ?? 'User',
          phone: targetPhone,
          productName: shortProductName,
        });
        return;
      }

      // Test AI Call: ring the Admin's own phone number immediately
      const currentAdmin = req.user?.userId
        ? await prisma.user.findUnique({
            where: { id: req.user.userId },
            select: { id: true, name: true, phone: true },
          })
        : null;

      const fallbackAdmin =
        !currentAdmin?.phone?.trim()
          ? await prisma.user.findFirst({
              where: {
                role: { in: ['admin', 'ADMIN'] },
                phone: { not: null },
              },
              select: { id: true, name: true, phone: true },
            })
          : null;

      const adminUser = currentAdmin?.phone?.trim()
        ? currentAdmin
        : fallbackAdmin;
      const adminPhone =
        adminUser?.phone?.trim() || process.env.ADMIN_PHONE?.trim() || '';

      if (!adminPhone) {
        res.status(400).json({
          error:
            'Admin phone number not found. Save a phone number in your Admin profile first.',
        });
        return;
      }

      const latestCart = await prisma.abandonedCart.findFirst({
        orderBy: { createdAt: 'desc' },
        include: { product: { select: { id: true, name: true } } },
      });

      const shortProductName = getShortProductName(
        latestCart?.product?.name || 'ShopVault Featured Deal',
        4,
      );

      const called = await triggerAbandonedCartCall(
        adminPhone,
        shortProductName,
        {
          adminUserId: adminUser?.id ?? req.user?.userId,
          productId: latestCart?.productId,
          productName: shortProductName,
          isTestCall: true,
        },
      );

      if (!called) {
        res.status(502).json({
          error: 'Failed to dispatch OmniDimension Hindi voice call.',
        });
        return;
      }

      res.json({
        ok: true,
        userName: adminUser?.name ?? 'Admin',
        phone: adminPhone,
        productName: shortProductName,
      });
    } catch (err) {
      console.error('Test abandoned AI call error:', err);
      res.status(500).json({ error: 'Failed to trigger abandoned cart AI call.' });
    }
  },
);

export default router;
