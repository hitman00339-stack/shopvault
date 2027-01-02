import { normalizePhone } from '../../utils/referral/phone';

export type WhatsappProviderName = 'meta' | 'openwa';

export interface WhatsAppSendResult {
  ok: boolean;
  provider: WhatsappProviderName | null;
  status?: number;
  messageId?: string;
  ack?: number | null;
  pending?: boolean;
  responseSnippet?: string;
  error?: string;
  timelocked?: boolean;
}

export type TimelockAlertHandler = (info: {
  provider: WhatsappProviderName;
  cooldownHours: number;
  reason: string;
}) => Promise<unknown> | unknown;

export interface WhatsAppSenderStatus {
  provider: WhatsappProviderName | null;
  configured: boolean;
  graphVersion: string;
}

const DEFAULT_GRAPH_VERSION = 'v20.0';
const SEND_TIMEOUT_MS = 7000;
const IMAGE_CHECK_TIMEOUT_MS = 5000;
const CONTACT_LOOKUP_TIMEOUT_MS = 3000;
const MAX_TEXT_LEN = 4096;
const MAX_CAPTION_LEN = 1024;
const DEFAULT_TIMELOCK_COOLDOWN_HOURS = 6;
const MAX_TIMELOCK_ENTRIES = 500;
const ONE_HOUR_MS = 60 * 60 * 1000;
const TIMELOCK_REASON_REGEX =
  /new\s+chats?\s+blocked|reach[\s_-]*out[\s_-]*timelock|timelock|temporarily\s+restricted|account\s+restricted|chat\s+limit/i;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let warnedTruncatedSessionId = false;
const timelockCooldowns = new Map<string, number>();
let lastTimelockAdminAlertAt = 0;
let timelockAlertHandler: TimelockAlertHandler | null = null;

function getTimelockCooldownHours(): number {
  const raw = Number(
    process.env.WHATSAPP_TIMELOCK_COOLDOWN_HOURS ?? DEFAULT_TIMELOCK_COOLDOWN_HOURS,
  );
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMELOCK_COOLDOWN_HOURS;
}

export function isTimelockReason(text: string): boolean {
  return TIMELOCK_REASON_REGEX.test(String(text ?? ''));
}

/**
 * Normalizes generic Markdown into WhatsApp-compatible formatting:
 * - Converts # / ## / ### headings to *Heading*
 * - Converts **bold** / ***bold*** to *bold*
 * - Normalizes CRLF and collapses 3+ blank lines
 */
export function normalizeWhatsappMarkdown(raw: string): string {
  let text = String(raw ?? '').replace(/\r\n/g, '\n');
  text = text.replace(/^#{1,3}[ \t]+(.+)$/gm, (_m, heading: string) => {
    const clean = heading.replace(/^\*+|\*+$/g, '').trim();
    return clean ? `*${clean}*` : '';
  });
  text = text.replace(/\*{3,}([^*\n]+?)\*{3,}/g, '*$1*');
  text = text.replace(/\*\*([^*\n]+?)\*\*/g, '*$1*');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

export function setWhatsappTimelockAlertHandler(
  handler: TimelockAlertHandler | null,
): void {
  timelockAlertHandler = handler;
}

function getRecipientTimelockKey(rawRecipient: string): string | null {
  const trimmed = String(rawRecipient ?? '').trim();
  if (!trimmed) return null;
  const lidMatch = trimmed.match(/^([0-9]+)@lid$/i);
  if (lidMatch?.[1]) return `${lidMatch[1]}@lid`;
  const stripped = trimmed.replace(/@(c\.us|s\.whatsapp\.net)$/i, '');
  const normalized = normalizeOutboundPhone(stripped);
  const digits = (normalized ?? stripped).replace(/\D/g, '');
  return digits || null;
}

function pruneExpiredTimelocks(now: number): void {
  for (const [key, expiresAt] of timelockCooldowns.entries()) {
    if (expiresAt <= now) {
      timelockCooldowns.delete(key);
    }
  }
}

export function isRecipientTimelocked(rawRecipient: string, now = Date.now()): boolean {
  const key = getRecipientTimelockKey(rawRecipient);
  if (!key) return false;
  const expiresAt = timelockCooldowns.get(key);
  if (!expiresAt) return false;
  if (expiresAt <= now) {
    timelockCooldowns.delete(key);
    return false;
  }
  return true;
}

function recordRecipientTimelock(
  rawRecipient: string,
  provider: WhatsappProviderName,
  reason: string,
): void {
  const key = getRecipientTimelockKey(rawRecipient);
  if (!key) return;
  const now = Date.now();
  const cooldownHours = getTimelockCooldownHours();
  const cooldownMs = cooldownHours * ONE_HOUR_MS;
  pruneExpiredTimelocks(now);
  const alreadyCooling = (timelockCooldowns.get(key) ?? 0) > now;
  if (!timelockCooldowns.has(key) && timelockCooldowns.size >= MAX_TIMELOCK_ENTRIES) {
    const oldestKey = timelockCooldowns.keys().next().value;
    if (oldestKey) timelockCooldowns.delete(oldestKey);
  }
  timelockCooldowns.set(key, now + cooldownMs);

  if (!alreadyCooling) {
    // Log strictly redacted one-liner: never include phone, chatId, or secrets.
    console.warn('[whatsapp-timelock] skipped new-chat send (restricted)');
  }

  if (timelockAlertHandler && now - lastTimelockAdminAlertAt >= cooldownMs) {
    lastTimelockAdminAlertAt = now;
    void Promise.resolve(
      timelockAlertHandler({
        provider,
        cooldownHours,
        reason: reason.slice(0, 120),
      }),
    ).catch((err) => {
      console.warn('[whatsapp-timelock-alert-failed]', {
        reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown',
      });
    });
  }
}

export function __resetWhatsappTimelockForTests(): void {
  timelockCooldowns.clear();
  lastTimelockAdminAlertAt = 0;
}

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

function maskRecipientForLog(raw: string): string {
  const clean = String(raw ?? '').trim();
  const isLid = /@lid$/i.test(clean);
  const digits = clean.replace(/\D/g, '');
  const last4 = digits ? digits.slice(-4) : '????';
  return isLid ? `••••••${last4}@lid` : `••••••${last4}`;
}

export function formatOpenWaChatId(rawRecipient: string): string | null {
  const trimmed = String(rawRecipient ?? '').trim();
  if (!trimmed) return null;
  // Strip leading '+', spaces, dashes, and parentheses BEFORE matching JID or phone digits
  const compact = trimmed.replace(/[\s\-()]+/g, '').replace(/^\+/, '');
  const jidMatch = compact.match(/^([0-9]+)@(lid|c\.us|s\.whatsapp\.net)$/i);
  if (jidMatch?.[1] && jidMatch?.[2]) {
    const suffix = jidMatch[2].toLowerCase() === 'lid' ? 'lid' : 'c.us';
    return `${jidMatch[1]}@${suffix}`;
  }
  const normalized = normalizeOutboundPhone(trimmed);
  if (normalized) {
    return `${normalized.replace(/\D/g, '')}@c.us`;
  }
  const digits = compact.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}@c.us`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `91${digits.slice(1)}@c.us`;
  }
  if (digits.length >= 10 && digits.length <= 15) {
    return `${digits}@c.us`;
  }
  return null;
}

export async function validatePublicImageUrl(
  rawUrl: string,
  timeoutMs = IMAGE_CHECK_TIMEOUT_MS,
): Promise<{ ok: boolean; status?: number; contentType?: string; reason?: string }> {
  const clean = String(rawUrl ?? '').trim();
  if (!/^https:\/\//i.test(clean)) {
    return { ok: false, reason: 'not-https' };
  }
  const attempt = async (method: 'HEAD' | 'GET') => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(clean, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        ...(method === 'GET' ? { headers: { Range: 'bytes=0-0' } } : {}),
      });
      const ct = String(res.headers.get('content-type') ?? '').toLowerCase();
      if (method === 'GET' && res.body && typeof res.body.cancel === 'function') {
        void res.body.cancel().catch(() => {});
      }
      return { res, ct };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    let { res, ct } = await attempt('HEAD');
    if (res.status === 403 || res.status === 405 || res.status === 501) {
      ({ res, ct } = await attempt('GET'));
    }
    if (!res.ok) {
      return { ok: false, status: res.status, contentType: ct, reason: `http-${res.status}` };
    }
    if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
      return { ok: false, status: res.status, contentType: ct, reason: `bad-content-type:${ct}` };
    }
    return { ok: true, status: res.status, contentType: ct };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      reason: isTimeout ? 'image-check-timeout' : 'image-check-error',
    };
  }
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
  const direct = [payload.id, payload.messageId];
  const nestedData = payload.data && typeof payload.data === 'object'
    ? (payload.data as Record<string, unknown>)
    : null;
  const nestedResult = payload.result && typeof payload.result === 'object'
    ? (payload.result as Record<string, unknown>)
    : null;
  const nestedMsg = payload.message && typeof payload.message === 'object'
    ? (payload.message as Record<string, unknown>)
    : null;
  const nestedKey = payload.key && typeof payload.key === 'object'
    ? (payload.key as Record<string, unknown>)
    : null;
  const nestedDataKey = nestedData?.key && typeof nestedData.key === 'object'
    ? (nestedData.key as Record<string, unknown>)
    : null;
  const candidates = [
    ...direct,
    nestedData?.id,
    nestedData?.messageId,
    nestedDataKey?.id,
    nestedKey?.id,
    nestedMsg?.id,
    nestedResult?.id,
    nestedResult?.messageId,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return undefined;
}

function extractOpenWaAckInfo(payload: Record<string, unknown> | null): {
  ack: number | null;
  pending: boolean;
} {
  if (!payload) return { ack: null, pending: true };
  const nestedData = payload.data && typeof payload.data === 'object'
    ? (payload.data as Record<string, unknown>)
    : null;
  const nestedResult = payload.result && typeof payload.result === 'object'
    ? (payload.result as Record<string, unknown>)
    : null;
  const nestedMsg = payload.message && typeof payload.message === 'object'
    ? (payload.message as Record<string, unknown>)
    : null;
  const rawAckCandidates = [
    payload.ack,
    nestedData?.ack,
    nestedResult?.ack,
    nestedMsg?.ack,
  ];
  for (const raw of rawAckCandidates) {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return { ack: raw, pending: raw < 1 };
    }
    if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      return { ack: n, pending: n < 1 };
    }
  }
  const statusStr = String(
    payload.status ?? nestedData?.status ?? nestedResult?.status ?? '',
  )
    .trim()
    .toLowerCase();
  if (statusStr === 'delivered' || statusStr === 'read' || statusStr === 'played' || statusStr === 'sent') {
    return { ack: statusStr === 'sent' ? 1 : 2, pending: false };
  }
  if (statusStr === 'pending' || statusStr === 'queued' || statusStr === 'error' || statusStr === 'failed') {
    return { ack: statusStr === 'error' || statusStr === 'failed' ? -1 : 0, pending: true };
  }
  return { ack: null, pending: true };
}

async function postJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  provider: WhatsappProviderName,
  secretToRedact?: string,
  timelockRecipient?: string,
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
    const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 180);
    const safeSnippet = secretToRedact
      ? snippet.split(secretToRedact).join('[REDACTED]')
      : snippet;

    if (!res.ok) {
      const reason = sanitizeDiagnosticReason(
        payload,
        `HTTP ${res.status}`,
        secretToRedact,
      );
      const timelocked = isTimelockReason(reason) || isTimelockReason(text.slice(0, 2000));
      if (timelocked && timelockRecipient) {
        recordRecipientTimelock(
          timelockRecipient,
          provider,
          isTimelockReason(reason) ? reason : 'New chats blocked (reachout_timelock)',
        );
      } else {
        console.warn('[whatsapp-send-failed]', {
          provider,
          status: res.status,
          reason,
        });
      }
      return {
        ok: false,
        provider,
        status: res.status,
        responseSnippet: safeSnippet,
        error: `WhatsApp ${provider} send failed (${reason}).`,
        ...(timelocked ? { timelocked: true } : {}),
      };
    }

    if (provider === 'openwa' && payload && payload.success === false) {
      const reason = sanitizeDiagnosticReason(
        payload,
        'success=false',
        secretToRedact,
      );
      const timelocked = isTimelockReason(reason) || isTimelockReason(text.slice(0, 2000));
      if (timelocked && timelockRecipient) {
        recordRecipientTimelock(
          timelockRecipient,
          provider,
          isTimelockReason(reason) ? reason : 'New chats blocked (reachout_timelock)',
        );
      } else {
        console.warn('[whatsapp-send-failed]', {
          provider,
          status: res.status,
          reason,
        });
      }
      return {
        ok: false,
        provider,
        status: res.status,
        responseSnippet: safeSnippet,
        error: `WhatsApp openwa send failed (${reason}).`,
        ...(timelocked ? { timelocked: true } : {}),
      };
    }

    const ackInfo =
      provider === 'openwa' ? extractOpenWaAckInfo(payload) : { ack: null, pending: false };

    return {
      ok: true,
      provider,
      status: res.status,
      messageId: extractMessageId(payload),
      ack: ackInfo.ack,
      pending: ackInfo.pending,
      responseSnippet: safeSnippet,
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
  if (isRecipientTimelocked(toPhone)) {
    return {
      ok: false,
      provider: 'meta',
      timelocked: true,
      error: 'WhatsApp recipient is temporarily timelocked (cooldown active).',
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
    accessToken,
    toPhone,
  );
}

const BOT_ECHO_TTL_MS = 2 * 60 * 1000;
const BOT_ECHO_MAX_KEYS = 1000;
const recentBotMessageIds = new Map<string, number>();
const recentBotTextKeys = new Map<string, number>();

function normalizeEchoKey(phone: string, text: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const cleanText = String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${last10}:${cleanText}`;
}

function setEchoBounded(map: Map<string, number>, key: string, expiresAt: number): void {
  if (!key) return;
  if (map.has(key)) map.delete(key);
  while (map.size >= BOT_ECHO_MAX_KEYS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, expiresAt);
}

/**
 * Records an outbound message sent by the bot so subsequent `fromMe: true`
 * provider echoes are NOT misclassified as human takeover events.
 */
export function recordBotOutboundEcho(params: {
  messageId?: string | null;
  toPhone?: string | null;
  text?: string | null;
}): void {
  const expiresAt = Date.now() + BOT_ECHO_TTL_MS;
  const msgId = String(params.messageId ?? '').trim();
  if (msgId) {
    setEchoBounded(recentBotMessageIds, msgId, expiresAt);
  }
  if (params.toPhone && params.text !== undefined) {
    setEchoBounded(
      recentBotTextKeys,
      normalizeEchoKey(params.toPhone, params.text ?? ''),
      expiresAt,
    );
  }
}

export function isRecentBotOutboundEcho(params: {
  messageId?: string | null;
  toPhone?: string | null;
  text?: string | null;
}): boolean {
  const now = Date.now();
  const msgId = String(params.messageId ?? '').trim();
  if (msgId) {
    const exp = recentBotMessageIds.get(msgId);
    if (exp && exp > now) return true;
    if (exp) recentBotMessageIds.delete(msgId);
  }
  if (params.toPhone && params.text !== undefined) {
    const key = normalizeEchoKey(params.toPhone, params.text ?? '');
    const exp = recentBotTextKeys.get(key);
    if (exp && exp > now) return true;
    if (exp) recentBotTextKeys.delete(key);
  }
  return false;
}

export function __resetBotEchoStateForTests(): void {
  recentBotMessageIds.clear();
  recentBotTextKeys.clear();
}

async function sendOpenWaPayload(
  endpoint: 'send-text' | 'send-image' | 'send-document',
  body: Record<string, unknown>,
  timelockRecipient?: string,
  logType?: 'text' | 'image+caption' | 'document' | 'fallback',
): Promise<WhatsAppSendResult> {
  const baseUrl = process.env.OPENWA_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.OPENWA_API_KEY?.trim();
  const sessionId = process.env.OPENWA_SESSION_ID?.trim();
  const resolvedType =
    logType ||
    (endpoint === 'send-text'
      ? 'text'
      : endpoint === 'send-image'
        ? 'image+caption'
        : 'document');
  const jid = String(body.chatId ?? timelockRecipient ?? '').trim();
  const masked = maskRecipientForLog(jid);

  if (!baseUrl || !apiKey || !sessionId) {
    console.warn(
      `[wa-openwa-send] to=${masked} jid=${jid} type=${resolvedType} status=0 msgId=- ack=- error=unconfigured`,
    );
    return {
      ok: false,
      provider: 'openwa',
      error: 'OpenWA sender is not configured.',
    };
  }
  if (timelockRecipient && isRecipientTimelocked(timelockRecipient)) {
    console.warn(
      `[wa-openwa-send] to=${masked} jid=${jid} type=${resolvedType} status=0 msgId=- ack=- error=timelocked`,
    );
    return {
      ok: false,
      provider: 'openwa',
      timelocked: true,
      error: 'WhatsApp recipient is temporarily timelocked (cooldown active).',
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
  const echoText =
    typeof body.text === 'string'
      ? body.text
      : typeof body.caption === 'string'
        ? body.caption
        : '';
  // Pre-record before fetch so ultra-fast webhook echoes arriving mid-request still match
  if (timelockRecipient) {
    recordBotOutboundEcho({ toPhone: timelockRecipient, text: echoText });
  }
  // Never log apiKey or OTP/sensitive bodies
  const result = await postJsonWithTimeout(
    url,
    {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body,
    'openwa',
    apiKey,
    timelockRecipient,
  );
  console.info(
    `[wa-openwa-send] to=${masked} jid=${jid} type=${resolvedType} status=${result.status ?? 0} msgId=${result.messageId ?? '-'} ack=${result.ack ?? '-'} error=${result.error ? result.error.replace(/\s+/g, ' ').slice(0, 120) : 'none'} snippet=${result.responseSnippet ? result.responseSnippet.slice(0, 140) : '-'}`,
  );
  if (result.ok && result.messageId) {
    recordBotOutboundEcho({
      messageId: result.messageId,
      toPhone: timelockRecipient,
      text: echoText,
    });
  }
  return result;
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
  options?: { isFallback?: boolean },
): Promise<WhatsAppSendResult> {
  const provider = getSelectedProvider();
  if (!provider) {
    return {
      ok: false,
      provider: null,
      error: 'WHATSAPP_PROVIDER is not configured (expected "meta" or "openwa").',
    };
  }

  const bodyText = normalizeWhatsappMarkdown(text).slice(0, MAX_TEXT_LEN);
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

  const logType = options?.isFallback ? 'fallback' : 'text';
  const firstRes = await sendOpenWaPayload(
    'send-text',
    {
      chatId,
      text: bodyText,
    },
    chatId,
    logType,
  );
  if (firstRes.ok || firstRes.timelocked) {
    return firstRes;
  }
  // Retry once on transient failure / timeout
  console.warn(
    `[wa-openwa-send] to=${maskRecipientForLog(chatId)} jid=${chatId} type=${logType} retry=1/1 status=${firstRes.status ?? 0} error=${firstRes.error ?? 'failed'}`,
  );
  return sendOpenWaPayload(
    'send-text',
    {
      chatId,
      text: bodyText,
    },
    chatId,
    logType,
  );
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
  const cleanCaption = normalizeWhatsappMarkdown(caption).slice(0, MAX_CAPTION_LEN);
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

  const check = await validatePublicImageUrl(cleanLink, IMAGE_CHECK_TIMEOUT_MS);
  if (!check.ok) {
    console.warn(
      `[wa-openwa-send] to=${maskRecipientForLog(chatId)} jid=${chatId} type=image+caption status=${check.status ?? 0} msgId=- ack=- error=${check.reason || 'image-unreachable'}`,
    );
    return {
      ok: false,
      provider,
      status: check.status,
      error: `Image URL unreachable (${check.reason || 'failed'}).`,
    };
  }

  return sendOpenWaPayload(
    'send-image',
    {
      chatId,
      url: cleanLink,
      caption: cleanCaption,
    },
    chatId,
    'image+caption',
  );
}

export async function sendWhatsAppImageOrText(
  phone: string,
  imageUrl: string | null | undefined,
  caption: string,
): Promise<
  WhatsAppSendResult & {
    fallbackToText?: boolean;
    deliveryMode?: 'image' | 'text_fallback' | 'text';
  }
> {
  const cleanUrl = String(imageUrl ?? '').trim();
  const hasHttpsImage = /^https:\/\//i.test(cleanUrl);
  const provider = getSelectedProvider();
  let needsFallbackText = !hasHttpsImage;
  let imgRes: WhatsAppSendResult | null = null;

  if (hasHttpsImage) {
    imgRes = await sendWhatsAppImage(phone, cleanUrl, caption);
    if (imgRes.timelocked) {
      return { ...imgRes, deliveryMode: 'text_fallback', fallbackToText: true };
    }
    const openWaUnacked =
      provider === 'openwa' &&
      (!imgRes.messageId ||
        imgRes.pending === true ||
        imgRes.ack === undefined ||
        imgRes.ack === null ||
        imgRes.ack < 1);
    if (imgRes.ok && !openWaUnacked) {
      return { ...imgRes, deliveryMode: 'image', fallbackToText: false };
    }
    needsFallbackText = true;
    if (provider === 'openwa') {
      const chatId = formatOpenWaChatId(phone) || phone;
      const reason = !imgRes.ok
        ? imgRes.error || 'image-send-failed'
        : !imgRes.messageId
          ? 'missing-msgId'
          : `unacked(${imgRes.ack ?? 'null'})`;
      console.warn(
        `[wa-openwa-send] to=${maskRecipientForLog(chatId)} jid=${chatId} type=fallback status=${imgRes.status ?? 0} msgId=${imgRes.messageId ?? '-'} ack=${imgRes.ack ?? '-'} error=media-fallback:${reason}`,
      );
    }
  }

  const hasImageLink = Boolean(cleanUrl && /^https?:\/\//i.test(cleanUrl));
  const fallbackCaption =
    hasImageLink && !imgRes?.ok && !caption.includes(cleanUrl)
      ? `${caption}\n\n🖼️ Image: ${cleanUrl}`
      : caption;
  const textRes = await sendWhatsAppText(phone, fallbackCaption, {
    isFallback: needsFallbackText && hasImageLink,
  });
  return {
    ...textRes,
    fallbackToText: hasImageLink,
    deliveryMode: hasImageLink ? 'text_fallback' : 'text',
  };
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
  const caption = normalizeWhatsappMarkdown(options.caption ?? '').slice(0, MAX_CAPTION_LEN);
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

  return sendOpenWaPayload('send-document', body, chatId);
}
