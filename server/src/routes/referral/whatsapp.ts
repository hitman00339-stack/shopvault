import { Router, type Request, type Response } from 'express';
import { getRequestBaseUrl } from '../../utils/productImage';
import {
  sha256Hex,
  timingSafeEqualHex,
  verifyMetaWebhookSignature,
} from '../../utils/referral/crypto';
import {
  getWhatsappWebhookStatus,
  normalizeIncomingWebhookPayload,
  processIncomingWhatsappMessage,
} from '../../services/referral/whatsappService';

const router = Router();

function extractOpenWaAuthToken(req: Request): string {
  const apiKeyHeader =
    typeof req.headers['x-api-key'] === 'string'
      ? req.headers['x-api-key'].trim()
      : '';
  if (apiKeyHeader) return apiKeyHeader;
  const auth =
    typeof req.headers.authorization === 'string'
      ? req.headers.authorization.trim()
      : '';
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

function extractOpenWaSignatureHeader(req: Request): string | undefined {
  if (typeof req.headers['x-openwa-signature'] === 'string') {
    return req.headers['x-openwa-signature'].trim();
  }
  if (typeof req.headers['x-webhook-signature'] === 'string') {
    return req.headers['x-webhook-signature'].trim();
  }
  if (typeof req.headers['x-hub-signature-256'] === 'string') {
    return req.headers['x-hub-signature-256'].trim();
  }
  return undefined;
}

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

// POST /api/referral/v1/whatsapp/webhook (Meta Cloud API & OpenWA incoming messages)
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

    const provider = String(process.env.WHATSAPP_PROVIDER ?? 'meta')
      .trim()
      .toLowerCase();

    if (provider === 'openwa') {
      const openwaWebhookSecret = process.env.OPENWA_WEBHOOK_SECRET?.trim();
      const expectedToken =
        process.env.OPENWA_API_KEY?.trim() ||
        process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();

      if (!openwaWebhookSecret && !expectedToken) {
        res.status(503).json({
          error: 'OpenWA webhook auth is not configured on this server.',
        });
        return;
      }

      const providedToken = extractOpenWaAuthToken(req);
      const signature = extractOpenWaSignatureHeader(req);

      let tokenValid = false;
      let signatureValid = false;

      if (openwaWebhookSecret && signature) {
        signatureValid = verifyMetaWebhookSignature(
          rawBuffer,
          signature,
          openwaWebhookSecret,
        );
        if (!signatureValid) {
          console.warn('[openwa-webhook] 401', { reason: 'invalid-signature' });
          res.status(401).json({ error: 'Invalid OpenWA webhook signature.' });
          return;
        }
      }

      if (providedToken) {
        tokenValid = expectedToken
          ? timingSafeEqualHex(sha256Hex(providedToken), sha256Hex(expectedToken))
          : false;
        if (!tokenValid && !signatureValid) {
          console.warn('[openwa-webhook] 401', {
            reason: expectedToken ? 'token-mismatch' : 'missing-expected-key',
          });
          res.status(401).json({ error: 'Invalid OpenWA webhook authorization.' });
          return;
        }
      }

      // Accept either valid x-api-key (sufficient alone) OR valid HMAC signature
      if (!tokenValid && !signatureValid) {
        console.warn('[openwa-webhook] 401', {
          reason: signature && !openwaWebhookSecret ? 'signature-secret-unset' : 'missing-auth',
        });
        res.status(401).json({ error: 'Missing OpenWA webhook authorization.' });
        return;
      }
    } else {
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

    const messages = normalizeIncomingWebhookPayload(parsedBody);
    const reqBaseUrl = getRequestBaseUrl(req);
    const results: Array<{
      messageId: string;
      kind: string;
      matched: boolean;
      repliesSent: number;
      reason?: string;
      rateLimited?: boolean;
    }> = [];

    for (const msg of messages) {
      const outcome = await processIncomingWhatsappMessage({
        fromPhone: msg.fromPhone,
        textBody: msg.textBody,
        messageId: msg.messageId,
        reqBaseUrl,
      });
      results.push({
        messageId: msg.messageId,
        kind: outcome.kind,
        matched: outcome.matched,
        repliesSent: outcome.repliesSent,
        ...(outcome.reason ? { reason: outcome.reason } : {}),
        ...(outcome.rateLimited ? { rateLimited: true } : {}),
      });
    }

    if (!res.headersSent) {
      res.status(200).json({ ok: true, processed: results.length, results });
    }
  } catch (err) {
    console.error('Referral WhatsApp webhook error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to process WhatsApp webhook.' });
    }
  }
});

export default router;
