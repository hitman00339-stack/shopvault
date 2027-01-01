import { Router, type Response } from 'express';
import multer from 'multer';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { parsePaginationParams } from '../utils/pagination';
import {
  MAX_STORAGE_UPLOAD_BYTES,
  uploadImageToSupabase,
} from '../utils/supabaseStorage';
import {
  PERSONALIZED_BATCH_SIZE,
  createPersonalizedCampaign,
  listEligibleRecipients,
  maskPhoneNumber,
  normalizeAudience,
  previewPersonalizedCampaign,
  sendPersonalizedCampaign,
} from '../services/whatsappPersonalizedCampaign';

const router = Router();
router.use(authenticate, requireRole('admin'));

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_STORAGE_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype ?? '').toLowerCase();
    if (ALLOWED_IMAGE_MIMES.has(mime)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (JPEG, PNG, WebP, GIF) are allowed.'));
    }
  },
});

router.post(
  '/upload-image',
  (req: AuthenticatedRequest, res: Response): void => {
    uploadMiddleware.single('image')(req, res, async (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'Image upload failed.';
        const isTooLarge =
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: string }).code === 'LIMIT_FILE_SIZE';
        res.status(isTooLarge ? 413 : 400).json({
          error: isTooLarge
            ? 'Image must be 2MB or smaller. Please compress and retry.'
            : msg,
        });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Please attach an image file.' });
        return;
      }

      try {
        const url = await uploadImageToSupabase(req.file, 'wa-campaigns');
        res.status(200).json({ ok: true, url });
      } catch (uploadErr) {
        const status =
          typeof uploadErr === 'object' &&
          uploadErr !== null &&
          'status' in uploadErr &&
          typeof (uploadErr as { status?: number }).status === 'number'
            ? (uploadErr as { status: number }).status
            : 500;
        const message =
          uploadErr instanceof Error ? uploadErr.message : 'Image upload failed.';
        const isMissingConfig = /SUPABASE_URL|SERVICE_ROLE_KEY/i.test(message);
        res.status(isMissingConfig ? 503 : status).json({
          error: isMissingConfig
            ? 'Image storage is not configured on the server.'
            : message,
        });
      }
    });
  },
);

router.get('/recipients', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    const recipients = await listEligibleRecipients({ q, role, take: 150 });
    res.json({ ok: true, recipients });
  } catch (err) {
    console.error('[wa-personalized] list recipients error:', err);
    res.status(500).json({ error: 'Failed to load recipients.' });
  }
});

router.post('/preview', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = req.body as {
      audience?: string;
      templateText?: string;
      imageUrl?: string | null;
      selectedUserIds?: string[];
    };
    const audience = normalizeAudience(body.audience ?? 'USERS');
    const preview = await previewPersonalizedCampaign({
      audience,
      templateText: String(body.templateText ?? ''),
      imageUrl: body.imageUrl ?? null,
      selectedUserIds: Array.isArray(body.selectedUserIds)
        ? body.selectedUserIds
        : undefined,
    });
    res.json({ ok: true, ...preview });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to build preview.';
    res.status(400).json({ error: msg });
  }
});

router.post('/create', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = req.body as {
      title?: string;
      audience?: string;
      templateText?: string;
      imageUrl?: string | null;
      selectedUserIds?: string[];
    };
    const audience = normalizeAudience(body.audience ?? 'USERS');
    const created = await createPersonalizedCampaign({
      title: String(body.title ?? ''),
      audience,
      templateText: String(body.templateText ?? ''),
      imageUrl: body.imageUrl ?? null,
      selectedUserIds: Array.isArray(body.selectedUserIds)
        ? body.selectedUserIds
        : undefined,
      createdBy: req.user?.userId ?? null,
    });
    res.status(201).json({
      ok: true,
      id: created.campaign.id,
      campaign: created.campaign,
      audienceCounts: created.audienceCounts,
      sendableCount: created.sendableCount,
      skippedNoPhoneCount: created.skippedNoPhoneCount,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create campaign.';
    res.status(400).json({ error: msg });
  }
});

router.post('/:id/send', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const campaignId = String(req.params.id ?? '').trim();
    const skipQuietHours = Boolean(
      (req.body as { skipQuietHours?: boolean } | undefined)?.skipQuietHours,
    );
    const campaign = await prisma.whatsappPersonalizedCampaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    const pendingCount = await prisma.whatsappPersonalizedCampaignItem.count({
      where: { campaignId, status: 'PENDING' },
    });

    if (pendingCount > PERSONALIZED_BATCH_SIZE) {
      await prisma.whatsappPersonalizedCampaign.update({
        where: { id: campaignId },
        data: { status: 'SENDING' },
      });
      void sendPersonalizedCampaign(campaignId, { skipQuietHours }).catch((err) => {
        console.error('[wa-personalized] async send error:', campaignId, err);
      });
      res.status(202).json({
        ok: true,
        async: true,
        campaignId,
        pendingCount,
        status: 'SENDING',
      });
      return;
    }

    const result = await sendPersonalizedCampaign(campaignId, { skipQuietHours });
    res.status(200).json({ ok: true, async: false, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to send campaign.';
    res.status(500).json({ error: msg });
  }
});

router.post(
  '/:id/resend-failed',
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const campaignId = String(req.params.id ?? '').trim();
      const skipQuietHours = Boolean(
        (req.body as { skipQuietHours?: boolean } | undefined)?.skipQuietHours,
      );
      const campaign = await prisma.whatsappPersonalizedCampaign.findUnique({
        where: { id: campaignId },
      });
      if (!campaign) {
        res.status(404).json({ error: 'Campaign not found.' });
        return;
      }

      const failedCount = await prisma.whatsappPersonalizedCampaignItem.count({
        where: { campaignId, status: 'FAILED' },
      });

      if (failedCount > PERSONALIZED_BATCH_SIZE) {
        await prisma.whatsappPersonalizedCampaign.update({
          where: { id: campaignId },
          data: { status: 'SENDING' },
        });
        void sendPersonalizedCampaign(campaignId, {
          onlyFailed: true,
          skipQuietHours,
        }).catch((err) => {
          console.error('[wa-personalized] async resend-failed error:', campaignId, err);
        });
        res.status(202).json({
          ok: true,
          async: true,
          campaignId,
          failedCount,
          status: 'SENDING',
        });
        return;
      }

      const result = await sendPersonalizedCampaign(campaignId, {
        onlyFailed: true,
        skipQuietHours,
      });
      res.status(200).json({ ok: true, async: false, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to resend failed items.';
      res.status(500).json({ error: msg });
    }
  },
);

router.get('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { take, skip } = parsePaginationParams(
      req.query as Record<string, unknown>,
      20,
      50,
    );
    const page = Math.floor(skip / take) + 1;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

    const where = {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' as const } },
              { templateText: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.whatsappPersonalizedCampaign.count({ where }),
      prisma.whatsappPersonalizedCampaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
    ]);

    res.json({
      ok: true,
      items,
      pagination: {
        page,
        limit: take,
        total,
        totalPages: Math.max(1, Math.ceil(total / take)),
      },
    });
  } catch (err) {
    console.error('[wa-personalized] list campaigns error:', err);
    res.status(500).json({ error: 'Failed to load campaigns.' });
  }
});

router.get('/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const campaignId = String(req.params.id ?? '').trim();
    const { take, skip } = parsePaginationParams(
      req.query as Record<string, unknown>,
      30,
      100,
    );
    const page = Math.floor(skip / take) + 1;
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

    const campaign = await prisma.whatsappPersonalizedCampaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    const itemWhere = {
      campaignId,
      ...(statusFilter === 'SKIPPED'
        ? { status: { startsWith: 'SKIPPED_' } }
        : statusFilter
          ? { status: statusFilter }
          : {}),
    };

    const [totalItems, rawItems] = await Promise.all([
      prisma.whatsappPersonalizedCampaignItem.count({ where: itemWhere }),
      prisma.whatsappPersonalizedCampaignItem.findMany({
        where: itemWhere,
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
        skip,
        take,
        select: {
          id: true,
          userId: true,
          name: true,
          role: true,
          phone: true,
          normalizedPhone: true,
          status: true,
          error: true,
          sentAt: true,
        },
      }),
    ]);

    res.json({
      ok: true,
      campaign,
      items: rawItems.map((item) => ({
        id: item.id,
        userId: item.userId,
        name: item.name,
        role: item.role,
        phoneMasked: maskPhoneNumber(item.normalizedPhone || item.phone),
        status: item.status,
        error: item.error,
        sentAt: item.sentAt,
      })),
      pagination: {
        page,
        limit: take,
        total: totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / take)),
      },
    });
  } catch (err) {
    console.error('[wa-personalized] get campaign error:', err);
    res.status(500).json({ error: 'Failed to load campaign details.' });
  }
});

export default router;
