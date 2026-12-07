import { Router, type Request, type Response } from 'express';
import {
  processAbandonedCarts,
  processMediatorTenDayReminders,
  processPendingAdminExchangeFollowups,
} from '../jobs/reminders';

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

export default router;
