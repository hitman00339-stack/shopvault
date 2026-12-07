import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import { authenticate, type AuthenticatedRequest } from '../middleware/auth';

const router = Router();

router.get(
  '/',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const items = await prisma.notification.findMany({
        where: { userId: req.user.userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      });

      res.json(
        items.map((n) => ({
          id: n.id,
          userId: n.userId,
          title: n.title,
          message: n.message,
          type: n.type,
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString(),
        })),
      );
    } catch (err) {
      console.error('Fetch notifications error:', err);
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  },
);

router.patch(
  '/read-all',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      await prisma.notification.updateMany({
        where: { userId: req.user.userId, isRead: false },
        data: { isRead: true },
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Mark all notifications read error:', err);
      res.status(500).json({ error: 'Failed to mark notifications read.' });
    }
  },
);

router.patch(
  '/:id/read',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const id = String(req.params.id);
      const existing = await prisma.notification.findUnique({ where: { id } });
      if (!existing || existing.userId !== req.user.userId) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }

      const updated = await prisma.notification.update({
        where: { id },
        data: { isRead: true },
      });

      res.json({
        id: updated.id,
        userId: updated.userId,
        title: updated.title,
        message: updated.message,
        type: updated.type,
        isRead: updated.isRead,
        createdAt: updated.createdAt.toISOString(),
      });
    } catch (err) {
      console.error('Mark notification read error:', err);
      res.status(500).json({ error: 'Failed to mark notification read.' });
    }
  },
);

export default router;
