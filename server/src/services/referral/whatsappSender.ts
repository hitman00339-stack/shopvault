import { normalizePhone } from '../../utils/referral/phone';

export type WhatsappProviderName = 'meta' | 'openwa';

export interface WhatsAppSendResult {
  ok: boolean;
  provider: WhatsappProviderName | null;
  status?: number;
  messageId?: string;
  error?: string;
}

export interface WhatsAppSenderStatus {
  provider: WhatsappProviderName | null;
  configured: boolean;
  graphVersion: string;
}

const DEFAULT_GRAPH_VERSION = 'v20.0';
const SEND_TIMEOUT_MS = 7000;
const CONTACT_LOOKUP_TIMEOUT_MS = 3000;
const MAX_TEXT_LEN = 4096;
const MAX_CAPTION_LEN = 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let warnedTruncatedSessionId = false;

function getSelectedProvider(): WhatsappProviderName | null {
  const raw = String(process.env.WHATSAPP_PROVIDER ?? '')
    .trim()
    .toLowerCase();
  if (raw === 'meta' || raw === 'openwa') return raw;
  return null;
}

function getGraphVersion(): string {
  const raw = String(process.env.WHATSAPP_GRAPH_VERSION ?? '').trim();
  return /^v\d+\.\d+$/.test(raw) ? raw : DEFAULT_GRAPH_VERSION;
}

function isMetaConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() &&
      process.env.WHATSAPP_ACCESS_TOKEN?.trim(),
  );
}

function isOpenWaConfigured(): boolean {
  return Boolean(
    process.env.OPENWA_BASE_URL?.trim() &&
      process.env.OPENWA_API_KEY?.trim() &&
      process.env.OPENWA_SESSION_ID?.trim(),
  );
}

export function getWhatsappSenderStatus(): WhatsAppSenderStatus {
  const provider = getSelectedProvider();
  const configured =
    provider === 'meta'
      ? isMetaConfigured()
      : provider === 'openwa'
        ? isOpenWaConfigured()
        : false;
  return {
    provider,
    configured,
    graphVersion: getGraphVersion(),
  };
}

function normalizeOutboundPhone(rawPhone: string): string | null {
  return normalizePhone(rawPhone);
}

function formatOpenWaChatId(rawRecipient: string): string | null {
  const trimmed = String(rawRecipient ?? '').trim();
  if (!trimmed) return null;
  const jidMatch = trimmed.match(/^([0-9]+)@(lid|c\.us|s\.whatsapp\.net)$/i);
  if (jidMatch?.[1] && jidMatch?.[2]) {
    return `${jidMatch[1]}@${jidMatch[2].toLowerCase()}`;
  }
  const normalized = normalizeOutboundPhone(trimmed);
  if (!normalized) return null;
  return `${normalized.replace(/\D/g, '')}@c.us`;
}

function sanitizeDiagnosticReason(
  payload: Record<string, unknown> | null,
  fallback: string,
  secretToRedact?: string,
): string {
  const raw =
    typeof payload?.error === 'string' && payload.error.trim()
      ? payload.error.trim()
      : typeof payload?.message === 'string' && payload.message.trim()
        ? payload.message.trim()
        : fallback;
  let clean = raw;
  if (secretToRedact) clean = clean.split(secretToRedact).join('[REDACTED]');
  return clean.replace(/\s+/g, ' ').trim().slice(0, 140) || fallback;
}

function safeJsonParse(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractMessageId(payload: Record<string, unknown> | null): string | undefined {
  if (!payload) return undefined;
  const messages = payload.messages;
  if (Array.isArray(messages) && messages[0] && typeof messages[0] === 'object') {
    const id = (messages[0] as { id?: unknown }).id;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  if (typeof payload.id === 'string' && payload.id.trim()) return payload.id.trim();
  if (typeof payload.messageId === 'string' && payload.messageId.trim()) {
    return payload.messageId.trim();
  }
  return undefined;
}

async function postJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  provider: WhatsappProviderName,
  secretToRedact?: string,
): Promise<WhatsAppSendResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify(body),
    });
    const text = await res.text();
    const payload = safeJsonParse(text);

    if (!res.ok) {
      const reason = sanitizeDiagnosticReason(
        payload,
        `HTTP ${res.status}`,
        secretToRedact,
      );
      console.warn('[whatsapp-send-failed]', {
        provider,
        status: res.status,
        reason,
      });
      return {
        ok: false,
        provider,
        status: res.status,
        error: `WhatsApp ${provider} send failed (${reason}).`,
      };
    }

    if (provider === 'openwa' && payload && payload.success === false) {
      const reason = sanitizeDiagnosticReason(
        payload,
        'success=false',
        secretToRedact,
      );
      console.warn('[whatsapp-send-failed]', {
        provider,
        status: res.status,
        reason,
      });
      return {
        ok: false,
        provider,
        status: res.status,
        error: `WhatsApp openwa send failed (${reason}).`,
      };
    }

    return {
      ok: true,
      provider,
      status: res.status,
      messageId: extractMessageId(payload),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      console.warn('[whatsapp-send-failed]', {
        provider,
        status: 504,
        reason: 'timeout',
      });
      return {
        ok: false,
        provider,
        status: 504,
        error: `WhatsApp ${provider} request timed out.`,
      };
    }
    console.warn('[whatsapp-send-failed]', {
      provider,
      reason: 'transport-error',
    });
    return {
      ok: false,
      provider,
      error: `WhatsApp ${provider} transport error.`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function sendMetaPayload(
  toPhone: string,
  messagePayload: Record<string, unknown>,
): Promise<WhatsAppSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!phoneNumberId || !accessToken) {
    return {
      ok: false,
      provider: 'meta',
      error: 'Meta WhatsApp sender is not configured.',
    };
  }
  const url = `https://graph.facebook.com/${getGraphVersion()}/${encodeURIComponent(phoneNumberId)}/messages`;
  // Never log accessToken or OTP/sensitive bodies
  return postJsonWithTimeout(
    url,
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    {
      messaging_product: 'whatsapp',
      to: toPhone,
      ...messagePayload,
    },
    'meta',
  );
}

async function sendOpenWaPayload(
  endpoint: 'send-text' | 'send-image' | 'send-document',
  body: Record<string, unknown>,
): Promise<WhatsAppSendResult> {
  const baseUrl = process.env.OPENWA_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.OPENWA_API_KEY?.trim();
  const sessionId = process.env.OPENWA_SESSION_ID?.trim();
  if (!baseUrl || !apiKey || !sessionId) {
    console.warn('[whatsapp-send-failed]', {
      provider: 'openwa',
      reason: 'unconfigured',
    });
    return {
      ok: false,
      provider: 'openwa',
      error: 'OpenWA sender is not configured.',
    };
  }
  if (!warnedTruncatedSessionId && !UUID_REGEX.test(sessionId)) {
    warnedTruncatedSessionId = true;
    console.warn('[whatsapp-openwa-config]', {
      reason: 'session-id-not-full-uuid',
      length: sessionId.length,
    });
  }
  const url = `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages/${endpoint}`;
  // Never log apiKey or OTP/sensitive bodies
  return postJsonWithTimeout(
    url,
    {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body,
    'openwa',
    apiKey,
  );
}

/**
 * Best-effort OpenWA v0.37.0 contact lookup to resolve a privacy @lid identifier
 * to a real phone number for JOIN mobile-match verification.
 */
export async function resolveOpenWaContactPhone(
  rawChatId: string,
): Promise<string | null> {
  if (getSelectedProvider() !== 'openwa') return null;
  if (!/@lid$/i.test(String(rawChatId ?? '').trim())) return null;
  const baseUrl = process.env.OPENWA_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.OPENWA_API_KEY?.trim();
  const sessionId = process.env.OPENWA_SESSION_ID?.trim();
  if (!baseUrl || !apiKey || !sessionId) return null;

  const url = `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/contacts/${encodeURIComponent(rawChatId.trim())}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONTACT_LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'X-API-Key': apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
    });
    if (!res.ok) return null;
    const payload = safeJsonParse(await res.text());
    if (!payload) return null;
    const nested =
      payload.contact && typeof payload.contact === 'object'
        ? (payload.contact as Record<string, unknown>)
        : payload.data && typeof payload.data === 'object'
          ? (payload.data as Record<string, unknown>)
          : payload;
    const candidates = [
      nested.phone,
      nested.phoneNumber,
      nested.number,
      nested.pn,
      nested.wid,
      nested.jid,
    ];
    for (const c of candidates) {
      if (typeof c !== 'string') continue;
      const trimmed = c.trim();
      if (!trimmed || /@lid$/i.test(trimmed)) continue;
      const stripped = trimmed.replace(/@(c\.us|s\.whatsapp\.net)$/i, '');
      const normalized = normalizePhone(stripped);
      if (normalized) return normalized;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendWhatsAppText(
  phone: string,
  text: string,
): Promise<WhatsAppSendResult> {
  const provider = getSelectedProvider();
  if (!provider) {
    return {
      ok: false,
      provider: null,
      error: 'WHATSAPP_PROVIDER is not configured (expected "meta" or "openwa").',
    };
  }

  const bodyText = String(text ?? '').trim().slice(0, MAX_TEXT_LEN);
  if (!bodyText) {
    return {
      ok: false,
      provider,
      error: 'Non-empty message text is required.',
    };
  }

  if (provider === 'meta') {
    const normalizedTo = normalizeOutboundPhone(phone);
    if (!normalizedTo) {
      return {
        ok: false,
        provider,
        error: 'Valid recipient phone is required.',
      };
    }
    return sendMetaPayload(normalizedTo, {
      type: 'text',
      text: { body: bodyText },
    });
  }

  const chatId = formatOpenWaChatId(phone);
  if (!chatId) {
    console.warn('[whatsapp-send-failed]', {
      provider: 'openwa',
      reason: 'invalid-chat-id',
    });
    return {
      ok: false,
      provider,
      error: 'Valid recipient chatId or phone is required.',
    };
  }

  return sendOpenWaPayload('send-text', {
    chatId,
    text: bodyText,
  });
}

export async function sendWhatsAppImage(
  phone: string,
  imageUrl: string,
  caption = '',
): Promise<WhatsAppSendResult> {
  const provider = getSelectedProvider();
  if (!provider) {
    return {
      ok: false,
      provider: null,
      error: 'WHATSAPP_PROVIDER is not configured (expected "meta" or "openwa").',
    };
  }

  const cleanLink = String(imageUrl ?? '').trim();
  const cleanCaption = String(caption ?? '').trim().slice(0, MAX_CAPTION_LEN);
  if (!/^https?:\/\//i.test(cleanLink)) {
    return {
      ok: false,
      provider,
      error: 'Absolute http(s) imageUrl is required.',
    };
  }

  if (provider === 'meta') {
    const normalizedTo = normalizeOutboundPhone(phone);
    if (!normalizedTo) {
      return {
        ok: false,
        provider,
        error: 'Valid recipient phone is required.',
      };
    }
    return sendMetaPayload(normalizedTo, {
      type: 'image',
      image: {
        link: cleanLink,
        ...(cleanCaption ? { caption: cleanCaption } : {}),
      },
    });
  }

  const chatId = formatOpenWaChatId(phone);
  if (!chatId) {
    console.warn('[whatsapp-send-failed]', {
      provider: 'openwa',
      reason: 'invalid-chat-id',
    });
    return {
      ok: false,
      provider,
      error: 'Valid recipient chatId or phone is required.',
    };
  }

  return sendOpenWaPayload('send-image', {
    chatId,
    url: cleanLink,
    caption: cleanCaption,
  });
}

/**
 * Sends a document (e.g., PDF invoice) over WhatsApp.
 * - OpenWA v0.37.0: POST /api/sessions/{sessionId}/messages/send-document using inline base64 or public URL.
 * - Meta Cloud API: requires a public HTTPS url (returns safe failure if only base64 is provided so caller falls back to text).
 */
export async function sendWhatsAppDocument(
  phone: string,
  options: {
    base64?: string;
    url?: string;
    mimetype: string;
    filename: string;
    caption?: string;
  },
): Promise<WhatsAppSendResult> {
  const provider = getSelectedProvider();
  if (!provider) {
    return {
      ok: false,
      provider: null,
      error: 'WHATSAPP_PROVIDER is not configured (expected "meta" or "openwa").',
    };
  }

  const filename = String(options.filename ?? 'document.pdf').trim().slice(0, 120) || 'document.pdf';
  const mimetype = String(options.mimetype ?? 'application/pdf').trim() || 'application/pdf';
  const caption = String(options.caption ?? '').trim().slice(0, MAX_CAPTION_LEN);
  const cleanUrl = String(options.url ?? '').trim();
  const cleanBase64 = String(options.base64 ?? '').trim();

  if (!cleanBase64 && !/^https?:\/\//i.test(cleanUrl)) {
    return {
      ok: false,
      provider,
      error: 'Either base64 content or an absolute http(s) document URL is required.',
    };
  }

  if (provider === 'meta') {
    if (!/^https?:\/\//i.test(cleanUrl)) {
      console.warn('[whatsapp-send-failed]', {
        provider: 'meta',
        reason: 'meta-document-requires-url',
      });
      return {
        ok: false,
        provider,
        error: 'Meta Cloud API document send requires a public HTTPS URL.',
      };
    }
    const normalizedTo = normalizeOutboundPhone(phone);
    if (!normalizedTo) {
      return {
        ok: false,
        provider,
        error: 'Valid recipient phone is required.',
      };
    }
    return sendMetaPayload(normalizedTo, {
      type: 'document',
      document: {
        link: cleanUrl,
        filename,
        ...(caption ? { caption } : {}),
      },
    });
  }

  const chatId = formatOpenWaChatId(phone);
  if (!chatId) {
    console.warn('[whatsapp-send-failed]', {
      provider: 'openwa',
      reason: 'invalid-chat-id',
    });
    return {
      ok: false,
      provider,
      error: 'Valid recipient chatId or phone is required.',
    };
  }

  const body: Record<string, unknown> = {
    chatId,
    filename,
    mimetype,
    ...(caption ? { caption } : {}),
  };
  if (cleanBase64) {
    body.base64 = cleanBase64;
  } else {
    body.url = cleanUrl;
  }

  return sendOpenWaPayload('send-document', body);
}
