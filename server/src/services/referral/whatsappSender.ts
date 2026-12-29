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
const MAX_TEXT_LEN = 4096;
const MAX_CAPTION_LEN = 1024;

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
      return {
        ok: false,
        provider,
        status: res.status,
        error: `WhatsApp ${provider} send failed (HTTP ${res.status}).`,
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
      return {
        ok: false,
        provider,
        status: 504,
        error: `WhatsApp ${provider} request timed out.`,
      };
    }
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
  endpoint: 'sendText' | 'sendImage',
  body: Record<string, unknown>,
): Promise<WhatsAppSendResult> {
  const baseUrl = process.env.OPENWA_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.OPENWA_API_KEY?.trim();
  const sessionId = process.env.OPENWA_SESSION_ID?.trim();
  if (!baseUrl || !apiKey || !sessionId) {
    return {
      ok: false,
      provider: 'openwa',
      error: 'OpenWA sender is not configured.',
    };
  }
  const url = `${baseUrl}/api/${encodeURIComponent(sessionId)}/${endpoint}`;
  // Never log apiKey or OTP/sensitive bodies
  return postJsonWithTimeout(
    url,
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'x-api-key': apiKey,
    },
    body,
    'openwa',
  );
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

  const normalizedTo = normalizeOutboundPhone(phone);
  const bodyText = String(text ?? '').trim().slice(0, MAX_TEXT_LEN);
  if (!normalizedTo || !bodyText) {
    return {
      ok: false,
      provider,
      error: 'Valid recipient phone and non-empty message text are required.',
    };
  }

  if (provider === 'meta') {
    return sendMetaPayload(normalizedTo, {
      type: 'text',
      text: { body: bodyText },
    });
  }

  const digits = normalizedTo.replace(/\D/g, '');
  return sendOpenWaPayload('sendText', {
    chatId: `${digits}@c.us`,
    to: normalizedTo,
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

  const normalizedTo = normalizeOutboundPhone(phone);
  const cleanLink = String(imageUrl ?? '').trim();
  const cleanCaption = String(caption ?? '').trim().slice(0, MAX_CAPTION_LEN);
  if (!normalizedTo || !/^https?:\/\//i.test(cleanLink)) {
    return {
      ok: false,
      provider,
      error: 'Valid recipient phone and absolute http(s) imageUrl are required.',
    };
  }

  if (provider === 'meta') {
    return sendMetaPayload(normalizedTo, {
      type: 'image',
      image: {
        link: cleanLink,
        ...(cleanCaption ? { caption: cleanCaption } : {}),
      },
    });
  }

  const digits = normalizedTo.replace(/\D/g, '');
  return sendOpenWaPayload('sendImage', {
    chatId: `${digits}@c.us`,
    to: normalizedTo,
    url: cleanLink,
    caption: cleanCaption,
  });
}
