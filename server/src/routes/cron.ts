import { Router, type Request, type Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, requireRole } from '../middleware/auth';
import {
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

router.post(
  '/test-abandoned-call',
  authenticate,
  requireRole('admin'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      const requestedCartId = String(
        (req.body as { cartId?: string })?.cartId ?? '',
      ).trim();

      const cart = requestedCartId
        ? await prisma.abandonedCart.findUnique({
            where: { id: requestedCartId },
            include: {
              user: { select: { id: true, name: true, phone: true } },
              product: { select: { id: true, name: true } },
            },
          })
        : await prisma.abandonedCart.findFirst({
            orderBy: { createdAt: 'desc' },
            include: {
              user: { select: { id: true, name: true, phone: true } },
              product: { select: { id: true, name: true } },
            },
          });

      if (!cart) {
        res.status(404).json({
          error: 'No abandoned cart record found to trigger a call.',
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
      );
      const called = await triggerAbandonedCartCall(
        targetPhone,
        shortProductName,
        {
          abandonedCartId: cart.id,
          productId: cart.productId,
          userId: cart.userId,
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
    } catch (err) {
      console.error('Test abandoned AI call error:', err);
      res.status(500).json({ error: 'Failed to trigger abandoned cart AI call.' });
    }
  },
);

export default router;
