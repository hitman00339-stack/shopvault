import { Router, type Request, type Response } from 'express';
import { verifyMetaWebhookSignature } from '../../utils/referral/crypto';
import {
  getWhatsappWebhookStatus,
  processIncomingWhatsappMessage,
} from '../../services/referral/whatsappService';

const router = Router();

// GET /api/referral/v1/whatsapp/webhook (Meta Cloud API verification handshake)
router.get('/whatsapp/webhook', (req: Request, res: Response): void => {
  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token =
    typeof req.query['hub.verify_token'] === 'string'
      ? req.query['hub.verify_token']
      : '';
  const challenge =
    typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  if (!expected) {
    res.status(503).json(getWhatsappWebhookStatus());
    return;
  }

  if (mode === 'subscribe' && token === expected && challenge) {
    res.status(200).send(challenge);
    return;
  }

  res.status(403).json({ error: 'Webhook verification failed.' });
});

// POST /api/referral/v1/whatsapp/webhook (Meta Cloud API incoming message events)
router.post('/whatsapp/webhook', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawBuffer = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(
          typeof req.body === 'string'
            ? req.body
            : JSON.stringify(req.body ?? {}),
          'utf8',
        );

    const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
    if (appSecret) {
      const signature =
        typeof req.headers['x-hub-signature-256'] === 'string'
          ? req.headers['x-hub-signature-256']
          : undefined;
      if (!verifyMetaWebhookSignature(rawBuffer, signature, appSecret)) {
        res.status(401).json({ error: 'Invalid WhatsApp webhook signature.' });
        return;
      }
    } else if (!process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim()) {
      res.status(503).json({
        error: 'WhatsApp webhook not configured on this server.',
      });
      return;
    }

    let parsedBody: unknown = req.body;
    if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
      try {
        parsedBody = JSON.parse(rawBuffer.toString('utf8'));
      } catch {
        res.status(400).json({ error: 'Invalid JSON webhook payload.' });
        return;
      }
    }

    const payload = (parsedBody ?? {}) as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            messages?: Array<{
              id?: string;
              from?: string;
              type?: string;
              text?: { body?: string };
            }>;
          };
        }>;
      }>;
    };

    const results: Array<{ messageId: string; matched: boolean; reason?: string }> = [];
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const msg of change.value?.messages ?? []) {
          if (!msg?.id || !msg?.from) continue;
          const bodyText = msg.type === 'text' ? msg.text?.body ?? '' : '';
          if (!bodyText) continue;
          const outcome = await processIncomingWhatsappMessage({
            fromPhone: msg.from,
            textBody: bodyText,
            messageId: msg.id,
          });
          results.push({
            messageId: msg.id,
            matched: outcome.matched,
            reason: outcome.matched ? undefined : outcome.reason,
          });
        }
      }
    }

    res.status(200).json({ ok: true, processed: results.length, results });
  } catch (err) {
    console.error('Referral WhatsApp webhook error:', err);
    res.status(500).json({ error: 'Failed to process WhatsApp webhook.' });
  }
});

export default router;
