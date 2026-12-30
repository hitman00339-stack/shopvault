import { Router, type Response } from 'express';
import {
  authenticate,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/auth';
import { getRequestBaseUrl } from '../utils/productImage';
import {
  createProductBroadcast,
  deactivateBroadcastSubscriber,
  getProductBroadcastDetails,
  listBroadcastSubscribers,
  listProductBroadcasts,
  previewBroadcastProducts,
  sendProductBroadcast,
  upsertBroadcastSubscriber,
  type BroadcastMode,
  type BroadcastProductFilter,
} from '../services/whatsappBroadcast';
import { getWhatsappSenderStatus } from '../services/referral/whatsappSender';

const router = Router();

// All WhatsApp broadcast admin endpoints require JWT + admin role (no PIN gate)
router.use(authenticate, requireRole('admin'));

function getErrStatus(err: unknown, fallback = 500): number {
  if (err && typeof err === 'object' && 'status' in err) {
    const s = (err as { status?: unknown }).status;
    if (typeof s === 'number' && s >= 400 && s < 600) return s;
  }
  return fallback;
}

// POST /api/admin/whatsapp-broadcast/preview
router.post('/preview', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as {
      productIds?: string[];
      filter?: BroadcastProductFilter;
      messageTemplate?: string;
    };
    const result = await previewBroadcastProducts({
      productIds: body.productIds,
      filter: body.filter,
      messageTemplate: body.messageTemplate,
      reqBaseUrl: getRequestBaseUrl(req),
    });
    res.status(200).json({
      ok: true,
      ...result,
      senderStatus: getWhatsappSenderStatus(),
    });
  } catch (err) {
    const status = getErrStatus(err);
    res.status(status).json({
      error: status < 500 && err instanceof Error ? err.message : 'Failed to preview broadcast.',
    });
  }
});

// POST /api/admin/whatsapp-broadcast/create
router.post('/create', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as {
      productIds?: string[];
      filter?: BroadcastProductFilter;
      mode?: string;
      title?: string;
      messageTemplate?: string;
    };
    const mode: BroadcastMode =
      body.mode === 'PROVIDER_BROADCAST' ? 'PROVIDER_BROADCAST' : 'COPY_READY';
    const result = await createProductBroadcast({
      productIds: body.productIds,
      filter: body.filter,
      mode,
      title: body.title,
      messageTemplate: body.messageTemplate,
      createdBy: req.user?.email || req.user?.userId || null,
      reqBaseUrl: getRequestBaseUrl(req),
    });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    const status = getErrStatus(err);
    res.status(status).json({
      error: status < 500 && err instanceof Error ? err.message : 'Failed to create broadcast.',
    });
  }
});

// GET /api/admin/whatsapp-broadcast
router.get('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const take = Number(req.query.take ?? 20);
    const skip = Number(req.query.skip ?? 0);
    const data = await listProductBroadcasts({ take, skip });
    res.status(200).json({
      ok: true,
      ...data,
      senderStatus: getWhatsappSenderStatus(),
    });
  } catch {
    res.status(500).json({ error: 'Failed to load broadcasts.' });
  }
});

// GET /api/admin/whatsapp-broadcast/subscribers
router.get('/subscribers', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const includeInactive =
      String(req.query.includeInactive ?? '').toLowerCase() === 'true';
    const data = await listBroadcastSubscribers({ includeInactive });
    res.status(200).json({ ok: true, ...data });
  } catch {
    res.status(500).json({ error: 'Failed to load subscribers.' });
  }
});

// POST /api/admin/whatsapp-broadcast/subscribers
router.post('/subscribers', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as { phone?: string; name?: string };
    const subscriber = await upsertBroadcastSubscriber({
      phone: String(body.phone ?? ''),
      name: body.name,
    });
    res.status(201).json({ ok: true, subscriber });
  } catch (err) {
    const status = getErrStatus(err);
    res.status(status).json({
      error: status < 500 && err instanceof Error ? err.message : 'Failed to save subscriber.',
    });
  }
});

// DELETE /api/admin/whatsapp-broadcast/subscribers/:id (soft-deactivate)
router.delete('/subscribers/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const subscriber = await deactivateBroadcastSubscriber(String(req.params.id ?? '').trim());
    res.status(200).json({ ok: true, subscriber });
  } catch (err) {
    const status = getErrStatus(err);
    res.status(status).json({
      error: status < 500 && err instanceof Error ? err.message : 'Failed to deactivate subscriber.',
    });
  }
});

// GET /api/admin/whatsapp-broadcast/:id
router.get('/:id', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const details = await getProductBroadcastDetails(
      String(req.params.id ?? '').trim(),
      getRequestBaseUrl(req),
    );
    if (!details) {
      res.status(404).json({ error: 'Broadcast not found.' });
      return;
    }
    res.status(200).json({ ok: true, ...details });
  } catch {
    res.status(500).json({ error: 'Failed to load broadcast details.' });
  }
});

// POST /api/admin/whatsapp-broadcast/:id/send
router.post('/:id/send', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = (req.body ?? {}) as { target?: 'channel' | 'subscribers' };
    const result = await sendProductBroadcast({
      broadcastId: String(req.params.id ?? '').trim(),
      target: body.target,
      reqBaseUrl: getRequestBaseUrl(req),
    });
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch (err) {
    const status = getErrStatus(err);
    res.status(status).json({
      error: status < 500 && err instanceof Error ? err.message : 'Failed to send broadcast.',
    });
  }
});

export default router;
