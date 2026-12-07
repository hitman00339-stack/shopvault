import fs from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import multer from 'multer';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import {
  sendSupportTicketCreatedEmail,
  sendSupportTicketUpdatedEmail,
} from '../utils/mailer';

const router = Router();

const uploadsDir = path.resolve(__dirname, '..', '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `support-${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
});

function serializeTicket(t: {
  id: string;
  userId: string;
  subject: string;
  description: string;
  status: string;
  attachmentUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  user?: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
}) {
  return {
    id: t.id,
    userId: t.userId,
    subject: t.subject,
    description: t.description,
    status: t.status,
    attachmentUrl: t.attachmentUrl ?? undefined,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    user: t.user
      ? {
          id: t.user.id,
          name: t.user.name,
          email: t.user.email,
          role: t.user.role.toLowerCase(),
        }
      : undefined,
  };
}

router.post(
  '/',
  authenticate,
  upload.single('attachment'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const { subject, description } = req.body as {
        subject?: string;
        description?: string;
      };
      const cleanSubject = (subject ?? '').trim();
      const cleanDescription = (description ?? '').trim();

      if (cleanSubject.length < 3 || cleanDescription.length < 5) {
        res.status(400).json({
          error: 'Subject and description are required.',
        });
        return;
      }

      const attachmentUrl = req.file ? `/uploads/${req.file.filename}` : null;

      const created = await prisma.supportTicket.create({
        data: {
          userId: req.user.userId,
          subject: cleanSubject,
          description: cleanDescription,
          status: 'OPEN',
          attachmentUrl,
        },
        include: {
          user: {
            select: { id: true, name: true, email: true, role: true },
          },
        },
      });

      const recipientEmail = created.user?.email || req.user.email;
      if (recipientEmail) {
        sendSupportTicketCreatedEmail(recipientEmail, {
          ticketId: created.id,
          subject: created.subject,
        }).catch((err) => {
          console.warn('Support ticket email notification warning:', err);
        });
      }

      res.status(201).json(serializeTicket(created));
    } catch (err) {
      console.error('Create support ticket error:', err);
      res.status(500).json({ error: 'Failed to create support ticket.' });
    }
  },
);

router.get(
  '/my-tickets',
  authenticate,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const tickets = await prisma.supportTicket.findMany({
        where: { userId: req.user.userId },
        orderBy: { createdAt: 'desc' },
      });
      res.json(tickets.map(serializeTicket));
    } catch (err) {
      console.error('Fetch my tickets error:', err);
      res.status(500).json({ error: 'Failed to load support tickets.' });
    }
  },
);

router.get(
  '/all',
  authenticate,
  requireRole('admin'),
  async (_req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const tickets = await prisma.supportTicket.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: { id: true, name: true, email: true, role: true },
          },
        },
      });
      res.json(tickets.map(serializeTicket));
    } catch (err) {
      console.error('Fetch all tickets error:', err);
      res.status(500).json({ error: 'Failed to load support tickets.' });
    }
  },
);

router.patch(
  '/:id',
  authenticate,
  requireRole('admin'),
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const id = String(req.params.id);
      const { status } = req.body as { status?: string };
      const normalized = (status ?? '').trim().toUpperCase();
      if (!['OPEN', 'RESOLVED', 'CLOSED'].includes(normalized)) {
        res.status(400).json({ error: 'Status must be OPEN, RESOLVED, or CLOSED.' });
        return;
      }

      const updated = await prisma.supportTicket.update({
        where: { id },
        data: { status: normalized },
        include: {
          user: {
            select: { id: true, name: true, email: true, role: true },
          },
        },
      });

      if (updated.user?.email) {
        sendSupportTicketUpdatedEmail(updated.user.email, {
          ticketId: updated.id,
          subject: updated.subject,
          status: updated.status,
        }).catch((err) => {
          console.warn('Support ticket status email warning:', err);
        });
      }

      res.json(serializeTicket(updated));
    } catch (err) {
      console.error('Update support ticket error:', err);
      res.status(500).json({ error: 'Failed to update support ticket.' });
    }
  },
);

export default router;
