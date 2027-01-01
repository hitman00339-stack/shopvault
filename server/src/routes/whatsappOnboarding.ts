import { Router, type Response } from 'express';
import { prisma } from '../prisma';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { parsePaginationParams } from '../utils/pagination';
import {
  maskOnboardingPhone,
  normalizeOnboardingPhone,
  sendOnboardingOnce,
  type OnboardingSource,
  type OnboardingStatus,
} from '../services/referral/whatsappOnboarding';

const router = Router();

const VALID_STATUSES: OnboardingStatus[] = [
  'PENDING',
  'SENT',
  'SKIPPED_EXISTING',
  'SKIPPED_QUIET_HOURS',
  'FAILED',
];

const VALID_SOURCES: OnboardingSource[] = [
  'WA_INBOUND',
  'REFERRAL_REGISTER',
  'USER_SIGNUP',
  'ORDER',
  'DIRECT_ORDER',
  'SUPPORT',
  'MANUAL',
];

function serializeRow(row: {
  id: string;
  phone: string;
  source: string;
  messageSent: boolean;
  sentAt: Date | null;
  status: string;
  error: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    phoneMasked: maskOnboardingPhone(row.phone),
    phoneLast4: row.phone.slice(-4),
    source: row.source,
    messageSent: row.messageSent,
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    status: row.status,
    error: row.error ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

// All WhatsApp onboarding admin routes require JWT + admin role
router.use(authenticate, requireRole('admin'));

// GET /api/admin/whatsapp-onboarding
router.get('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const query = req.query as Record<string, unknown>;
    const { take, skip } = parsePaginationParams(query, 25, 100);
    const page = Math.floor(skip / take) + 1;
    const statusRaw = String(query.status ?? '').trim().toUpperCase();
    const sourceRaw = String(query.source ?? '').trim().toUpperCase();
    const qRaw = String(query.q ?? '').trim();
    const qDigits = qRaw.replace(/\D/g, '');

    const where = {
      ...(VALID_STATUSES.includes(statusRaw as OnboardingStatus)
        ? { status: statusRaw }
        : {}),
      ...(VALID_SOURCES.includes(sourceRaw as OnboardingSource)
        ? { source: sourceRaw }
        : {}),
      ...(qRaw
        ? {
            OR: [
              ...(qDigits.length >= 2
                ? [
                    { phone: { contains: qDigits.slice(-10) } },
                    { rawPhone: { contains: qDigits.slice(-10) } },
                  ]
                : []),
              { source: { contains: qRaw, mode: 'insensitive' as const } },
              { error: { contains: qRaw, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [items, filteredTotal, groupedCounts] = await Promise.all([
      prisma.whatsappOnboardedContact.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      prisma.whatsappOnboardedContact.count({ where }),
      prisma.whatsappOnboardedContact.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    const counts = {
      total: 0,
      sent: 0,
      skippedExisting: 0,
      skippedQuietHours: 0,
      failed: 0,
      pending: 0,
    };
    for (const grp of groupedCounts) {
      const c = grp._count._all;
      counts.total += c;
      if (grp.status === 'SENT') counts.sent += c;
      else if (grp.status === 'SKIPPED_EXISTING') counts.skippedExisting += c;
      else if (grp.status === 'SKIPPED_QUIET_HOURS') counts.skippedQuietHours += c;
      else if (grp.status === 'FAILED') counts.failed += c;
      else if (grp.status === 'PENDING') counts.pending += c;
    }

    res.status(200).json({
      ok: true,
      items: items.map(serializeRow),
      pagination: {
        page,
        limit: take,
        total: filteredTotal,
        totalPages: Math.max(1, Math.ceil(filteredTotal / take)),
      },
      counts,
    });
  } catch (err) {
    console.error('List WA onboarding error:', err);
    res.status(500).json({ error: 'Failed to load WhatsApp onboarding records.' });
  }
});

// POST /api/admin/whatsapp-onboarding/:id/resend
router.post('/:id/resend', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id ?? '').trim();
    const body = (req.body ?? {}) as {
      force?: boolean;
      skipQuietHours?: boolean;
    };
    const existing = await prisma.whatsappOnboardedContact.findUnique({
      where: { id },
    });
    if (!existing) {
      res.status(404).json({ error: 'Onboarding contact not found.' });
      return;
    }

    const force = body.force === true;
    if ((existing.messageSent || existing.status === 'SENT') && !force) {
      res.status(409).json({
        error: 'Onboarding message was already sent to this number. Enable force resend to override.',
      });
      return;
    }

    const result = await sendOnboardingOnce(
      existing.rawPhone || existing.phone,
      (VALID_SOURCES.includes(existing.source as OnboardingSource)
        ? existing.source
        : 'MANUAL') as OnboardingSource,
      {
        force,
        ignoreExistingLists: force,
        skipQuietHours: body.skipQuietHours === true || force,
      },
    );

    const updated = await prisma.whatsappOnboardedContact.findUnique({
      where: { id: existing.id },
    });

    const httpStatus = result.status === 'FAILED' ? 502 : 200;
    res.status(httpStatus).json({
      ok: result.sent,
      result: {
        sent: result.sent,
        status: result.status,
        reason: result.reason,
        error: result.error,
      },
      item: updated ? serializeRow(updated) : serializeRow(existing),
    });
  } catch (err) {
    console.error('Resend WA onboarding error:', err);
    res.status(500).json({ error: 'Failed to resend onboarding message.' });
  }
});

// POST /api/admin/whatsapp-onboarding/manual
router.post('/manual', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as {
      phone?: string;
      skipQuietHours?: boolean;
      force?: boolean;
    };
    const rawPhone = String(body.phone ?? '').trim();
    const normalized = normalizeOnboardingPhone(rawPhone);
    if (!normalized) {
      res.status(400).json({ error: 'Enter a valid 10-digit Indian or E.164 WhatsApp number.' });
      return;
    }

    const force = body.force === true;
    const result = await sendOnboardingOnce(rawPhone, 'MANUAL', {
      force,
      ignoreExistingLists: force,
      skipQuietHours: body.skipQuietHours === true,
    });

    const record = await prisma.whatsappOnboardedContact.findUnique({
      where: { phone: normalized },
    });

    res.status(result.status === 'FAILED' ? 502 : 200).json({
      ok: result.sent,
      result: {
        sent: result.sent,
        status: result.status,
        reason: result.reason,
        error: result.error,
      },
      item: record ? serializeRow(record) : null,
    });
  } catch (err) {
    console.error('Manual WA onboarding error:', err);
    res.status(500).json({ error: 'Failed to trigger manual onboarding.' });
  }
});

export default router;
