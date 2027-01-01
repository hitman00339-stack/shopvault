import { Router, type Request, type Response } from 'express';
import { getRequestBaseUrl } from '../../utils/productImage';
import { getLast10Digits } from '../../utils/referral/phone';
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

function readHeader(req: Request, name: string): string {
  const raw = req.headers[name.toLowerCase()];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

function extractOpenWaAuthToken(req: Request): string {
  const apiKeyHeader = readHeader(req, 'x-api-key');
  if (apiKeyHeader) return apiKeyHeader;
  const auth = readHeader(req, 'authorization');
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

function extractOpenWaSignatureHeader(req: Request): string | undefined {
  const raw =
    readHeader(req, 'x-openwa-signature') ||
    readHeader(req, 'x-webhook-signature') ||
    readHeader(req, 'x-hub-signature-256');
  if (!raw) return undefined;
  const match = raw.match(/^sha256\s*=\s*([a-f0-9]+)$/i);
  if (match?.[1]) return `sha256=${match[1].toLowerCase()}`;
  if (/^[a-f0-9]{64}$/i.test(raw)) return `sha256=${raw.toLowerCase()}`;
  return raw;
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

      const tokenValid =
        Boolean(providedToken && expectedToken) &&
        expectedToken !== undefined &&
        timingSafeEqualHex(sha256Hex(providedToken), sha256Hex(expectedToken));

      const signatureValid =
        Boolean(openwaWebhookSecret && signature) &&
        openwaWebhookSecret !== undefined &&
        verifyMetaWebhookSignature(rawBuffer, signature, openwaWebhookSecret);

      // CRITICAL AUTH POLICY:
      // 1. Valid x-api-key / Bearer token is sufficient on its own — never reject solely because
      //    x-openwa-signature is missing or mismatched (emit safe warning only, never log secrets).
      if (tokenValid) {
        if (openwaWebhookSecret && signature && !signatureValid) {
          console.warn('[openwa-webhook] warning', {
            reason: 'signature-mismatch-ignored-because-valid-api-key',
          });
        }
      } else if (signatureValid) {
        // 2. Signature-only callers are accepted when HMAC over raw body matches OPENWA_WEBHOOK_SECRET.
      } else {
        // 3. Neither valid API key nor valid HMAC signature -> 401 with safe diagnostic reason.
        const reason =
          openwaWebhookSecret && signature
            ? 'invalid-signature'
            : providedToken
              ? expectedToken
                ? 'token-mismatch'
                : 'missing-expected-key'
              : signature && !openwaWebhookSecret
                ? 'signature-secret-unset'
                : 'missing-auth';
        console.warn('[openwa-webhook] 401', { reason });
        res.status(401).json({
          error:
            reason === 'invalid-signature'
              ? 'Invalid OpenWA webhook signature.'
              : reason === 'token-mismatch' || reason === 'missing-expected-key'
                ? 'Invalid OpenWA webhook authorization.'
                : 'Missing OpenWA webhook authorization.',
        });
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

    // Respond 200 immediately so OpenWA/Meta never time out or retry duplicate deliveries;
    // process messages asynchronously inside a guarded loop with structured timing logs.
    if (!res.headersSent) {
      res.status(200).json({
        ok: true,
        accepted: messages.length,
        async: true,
      });
    }

    if (messages.length > 0) {
      setImmediate(() => {
        void (async () => {
          for (const msg of messages) {
            const startedAt = Date.now();
            const phoneLast4 = getLast10Digits(msg.fromPhone).slice(-4) || '????';
            try {
              const outcome = await processIncomingWhatsappMessage({
                fromPhone: msg.fromPhone,
                replyTo: msg.replyTo,
                textBody: msg.textBody,
                messageId: msg.messageId,
                fromMe: msg.fromMe,
                toPhone: msg.toPhone,
                reqBaseUrl,
              });
              const outcomeLabel =
                outcome.reason ?? (outcome.matched ? 'matched' : 'unmatched');
              if (outcome.reason === 'duplicate-message') {
                console.info('[whatsapp-webhook] duplicate-skipped', {
                  phoneLast4,
                  durationMs: Date.now() - startedAt,
                });
                continue;
              }
              console.info('[whatsapp-webhook]', {
                kind: outcome.kind,
                outcome: outcomeLabel,
                phoneLast4,
                repliesSent: outcome.repliesSent,
                durationMs: Date.now() - startedAt,
                ...(outcome.rateLimited ? { rateLimited: true } : {}),
              });
            } catch (msgErr) {
              console.error('[whatsapp-webhook] async-error', {
                phoneLast4,
                durationMs: Date.now() - startedAt,
                reason:
                  msgErr instanceof Error
                    ? msgErr.message.slice(0, 100)
                    : 'unknown',
              });
            }
          }
        })();
      });
    }
  } catch (err) {
    console.error('Referral WhatsApp webhook error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to process WhatsApp webhook.' });
    }
  }
});

export default router;
