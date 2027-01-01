import { prisma } from '../../prisma';
import { getPublicAppUrl } from '../../utils/appUrl';
import {
  buildCanonicalAmazonProductUrl,
  extractAmazonAsinFromUrl,
  normalizeAmazonAsin,
  type AmazonMarketplace,
} from '../../utils/amazonLinkResolver';
import {
  resolveAbsoluteAssetUrl,
  resolveProductImageUrl,
} from '../../utils/productImage';
import {
  extractJoinCodeFromMessage,
  generateWhatsappVerifyCode,
} from '../../utils/referral/codes';
import { hmacSha256 } from '../../utils/referral/crypto';
import {
  getLast10Digits,
  maskParticipantName,
  normalizePhone,
  phonesMatchStrictOrIndianLast10,
} from '../../utils/referral/phone';
import { logReferralAdminAudit, logReferralStatusHistory } from './auditService';
import { transitionReferralRecord } from './stateMachine';
import {
  generateWhatsappAiReply,
  type WhatsappConversationTurn,
} from './whatsappAi';
import {
  buildWebsiteOrderOnlyReply,
  detectIssueOrSupportIntent,
  extractOrderNumberFromText,
  extractProductCodeFromText,
  handleCriticalSupportEscalation,
  handleIssueReportAndSellerAlert,
  handleOrderConfirmationReply,
  isNoIdOrderListQuery,
  isOrderPlacementIntent,
  lookupLatestOrdersByPhoneForWhatsapp,
  lookupOrderStatusForWhatsapp,
  parseInvoiceResendCommand,
  parseOrderConfirmationDecision,
  resendInvoiceByOrderNumberForWhatsapp,
} from './whatsappOrders';
import { sendOnboardingOnce } from './whatsappOnboarding';
import {
  getWhatsappSenderStatus,
  isRecentBotOutboundEcho,
  resolveOpenWaContactPhone,
  sendWhatsAppImage,
  sendWhatsAppText,
  type WhatsappProviderName,
} from './whatsappSender';

const VERIFY_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEDUPE_MESSAGE_TTL_MS = 10 * 60 * 1000;
const DEDUPE_LRU_MAX_SIZE = 1000;
const REFERRER_NOTIFY_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
const INVALID_JOIN_COOLDOWN_MS = 10 * 60 * 1000;
const REFERRER_ELIGIBLE_STATES = [
  'CONTACT_VERIFIED',
  'ELIGIBLE',
  'REWARD_APPROVED',
  'REWARD_DISPATCHED',
  'REWARD_DELIVERED',
];
const AI_REPLY_COOLDOWN_MS = 30 * 1000;
const HELP_MENU_COOLDOWN_MS = 30 * 60 * 1000;
const OUTBOUND_DEDUPE_WINDOW_MS = 15 * 1000;
const SEEN_SENDER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CONVERSATION_TTL_MS = 30 * 60 * 1000;
const CONVERSATION_MAX_TURNS = 6;
const PHONE_REPLY_WINDOW_MS = 60 * 1000;
const PHONE_REPLY_MAX_PER_WINDOW = 6;
const MAX_TRACKED_KEYS = 10_000;

function getHumanTakeoverCooldownMs(): number {
  const raw = Number(
    process.env.WHATSAPP_HUMAN_TAKEOVER_MINUTES ??
      process.env.WHATSAPP_HUMAN_COOLDOWN_MINUTES ??
      60,
  );
  const mins = Number.isFinite(raw) && raw > 0 ? raw : 60;
  return mins * 60 * 1000;
}

function formatParticipantDisplayName(rawName: string | null | undefined): string {
  const cleaned = String(rawName ?? '')
    .replace(/[*_~`\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return cleaned || 'there';
}

function extractProvidedJoinToken(rawText: string): string {
  const raw = String(rawText ?? '').trim();
  if (!raw) return 'N/A';
  const afterJoin = raw.replace(/^[^A-Z0-9]*JOIN\b[:\s-]*/i, '').trim();
  const firstToken = (afterJoin || raw).split(/\s+/)[0] ?? '';
  const cleaned = firstToken
    .replace(/[*_~`\r\n]+/g, '')
    .replace(/^[.,;:!?()[\]{}]+|[.,;:!?()[\]{}]+$/g, '')
    .trim()
    .slice(0, 32);
  return cleaned || 'N/A';
}

function buildIncompleteJoinReply(
  providedCode: string,
  dashboardUrl: string,
): string {
  const hasPartial = Boolean(providedCode && providedCode !== 'N/A');
  return [
    '⚠️ *Incomplete JOIN Code*',
    '',
    'Hi *there*,',
    hasPartial
      ? `It looks like *${providedCode}* is incomplete.`
      : 'It looks like your JOIN code is missing.',
    'Please send the full JOIN code from your dashboard (e.g., *JOIN CXX-86834*).',
    '',
    '📊 *Referral Dashboard:*',
    dashboardUrl,
  ].join('\n');
}

function buildInvalidJoinReply(
  providedCode: string,
  dashboardUrl: string,
  participantName?: string | null,
): string {
  const displayName = formatParticipantDisplayName(participantName);
  return [
    '❌ *Invalid JOIN Code*',
    '',
    `Hi *${displayName}*,`,
    `The JOIN code you sent (*${providedCode}*) is invalid or not found.`,
    '',
    'Please copy your exact JOIN code from your dashboard:',
    dashboardUrl,
    '',
    '*Format Example:*',
    '• *JOIN ABC-12345*',
  ].join('\n');
}

function buildExpiredJoinReply(
  dashboardUrl: string,
  participantName?: string | null,
): string {
  const displayName = formatParticipantDisplayName(participantName);
  return [
    '⏳ *JOIN Code Expired*',
    '',
    `Hi *${displayName}*,`,
    'This JOIN code has expired. Please open your referral dashboard to get a fresh code:',
    dashboardUrl,
    '',
    '*Format Example:*',
    '• *JOIN ABC-12345*',
  ].join('\n');
}

function buildUsedJoinReply(
  dashboardUrl: string,
  participantName?: string | null,
  options?: { verifiedCode?: string | null; referralLink?: string | null },
): string {
  const displayName = formatParticipantDisplayName(participantName);
  if (options?.verifiedCode && participantName) {
    return [
      'Already verified ✅',
      '',
      `Hi *${displayName}*,`,
      `Your WhatsApp number is already Contact Verified for *${options.verifiedCode}*. No duplicate count was added.`,
      ...(options.referralLink
        ? ['', 'Your link:', options.referralLink]
        : []),
      '',
      '📊 *Dashboard:*',
      dashboardUrl,
    ].join('\n');
  }
  return [
    'ℹ️ *JOIN Code Already Used*',
    '',
    `Hi *${displayName}*,`,
    'This JOIN code has already been used.',
    '',
    '📊 *Referral Dashboard:*',
    dashboardUrl,
  ].join('\n');
}

function buildHelpMenuReply(
  dashboardUrl: string,
  browseUrl: string,
): string {
  return [
    '👋 *Welcome to ShopVault!*',
    '',
    'Send *JOIN <code>* to verify your referral, *BUY <product>* to view products, or open your dashboard:',
    dashboardUrl,
    '',
    '*More commands:*',
    '• *ORDERS* — view your latest 5 orders',
    '• *ORDERDETAIL <order no>* — full order details',
    '• *INVOICE <order no>* — resend your PDF invoice',
    '',
    '🛍️ *Browse Live Deals:*',
    browseUrl,
  ].join('\n');
}

const GREETING_OR_HELP_REGEX =
  /^(?:hi+|hello+|hey+|helo+|hlo+|namaste|namaskar|salam|salaam|good\s+(?:morning|afternoon|evening)|start|help|menu|commands?|info|bot|\?+|0)[!.,?\s]*$/i;

function isGreetingOrHelpMessage(text: string): boolean {
  const cleaned = String(text ?? '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, '')
    .trim();
  if (!cleaned || cleaned.length > 32) return false;
  return GREETING_OR_HELP_REGEX.test(cleaned);
}

const CASUAL_ACK_REGEX =
  /^(?:h+m+|k|ok+|okay+|okie|ach+a|ac+ha|the+k(?:\s+hai)?|thi+k(?:\s+hai)?|ha+n?|ha+|ji|yes+|yep|yeah|yup|sahi(?:\s+hai)?|nice|cool|alright|got\s+it|samajh\s+gaya|samjha|done)[!.,\s]*$/i;

const CASUAL_DECLINE_REGEX =
  /^(?:nahi+n?|nai|na|no+|nope|not\s+now|nahi\s+chahiye|nai\s+chahiye|rehne\s+do|rehnedo|abhi\s+nahi|abhi\s+nai|chhod\s+do|chhodo|no\s+thanks?)[!.,\s]*$/i;

const CASUAL_LATER_REGEX =
  /^(?:lenge\s+phir|phir\s+lenge|baad\s+m(?:e|ein|e)?|later|kal|kal\s+dekhte\s+hain|dekhenge|dekhta\s+hu+n?|dekhti\s+hu+n?|soch\s*(?:kar|ke)?\s*bata(?:unga|ungi|enge)?|pata\s+nahi|pta\s+nahi|shayad|maybe|next\s+time|abhi\s+busy(?:\s+hu+n?)?)[!.,\s]*$/i;

const CASUAL_THANKS_REGEX =
  /^(?:thanks?(?:\s+(?:you|a\s+lot|so\s+much|bhai|bro|ji|sir|ma'?am))?|thx|tysm|ty|shukriya|dhanyava?a?d)[!.,\s]*$/i;

const CASUAL_BYE_REGEX =
  /^(?:bye+|good\s*bye|alvida|good\s*night|gn|tc|take\s+care)[!.,\s]*$/i;

function matchCasualConversationReply(
  text: string,
): { kind: string; reply: string } | null {
  const cleaned = String(text ?? '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 48) return null;

  if (CASUAL_DECLINE_REGEX.test(cleaned)) {
    return {
      kind: 'casual-decline',
      reply: '👍 Okay. Kabhi bhi *BUY <product>* bhejkar deals dekh sakte hain.',
    };
  }
  if (CASUAL_LATER_REGEX.test(cleaned)) {
    return {
      kind: 'casual-later',
      reply: '👍 Zaroor! Jab mann kare tab *BUY <product>* bhejein, hum yahin hain.',
    };
  }
  if (CASUAL_THANKS_REGEX.test(cleaned)) {
    return {
      kind: 'casual-thanks',
      reply: '😊 Welcome! Kuch aur chahiye toh kabhi bhi *BUY <product>* ya *ORDERS* bhejein.',
    };
  }
  if (CASUAL_BYE_REGEX.test(cleaned)) {
    return {
      kind: 'casual-bye',
      reply: '👋 Take care! Zaroorat ho toh kabhi bhi message karein.',
    };
  }
  if (CASUAL_ACK_REGEX.test(cleaned)) {
    return {
      kind: 'casual-ack',
      reply: '👍 Theek hai. Kuch aur chahiye toh *BUY <product>* ya *ORDER <no>* bhejein.',
    };
  }
  return null;
}

function buildAlreadyRegisteredWhatsappReply(dashboardUrl: string): string {
  return [
    '❌ *WhatsApp Number Already Verified*',
    '',
    'This WhatsApp number is already registered/verified for another referral account.',
    '',
    'Each WhatsApp number can be verified only once per campaign.',
    '',
    '📊 *Referral Dashboard:*',
    dashboardUrl,
  ].join('\n');
}

function buildSelfReferralReply(dashboardUrl: string): string {
  return [
    '❌ *Self-Referral Not Allowed*',
    '',
    'A participant cannot verify using the same WhatsApp number as the referrer.',
    '',
    '📊 *Referral Dashboard:*',
    dashboardUrl,
  ].join('\n');
}

function buildMismatchJoinReply(dashboardUrl: string): string {
  return [
    '❌ *WhatsApp Number Mismatch*',
    '',
    'Hi *there*,',
    'This WhatsApp number does not match the registered WhatsApp number for this JOIN code.',
    '',
    'Please send it from your registered WhatsApp number or check your dashboard:',
    dashboardUrl,
    '',
    'Format: *JOIN ABC-12345*',
  ].join('\n');
}

export interface NormalizedIncomingMessage {
  provider: WhatsappProviderName;
  messageId: string;
  fromPhone: string;
  replyTo: string;
  textBody: string;
  fromMe?: boolean;
  toPhone?: string;
}

export interface ProcessIncomingResult {
  matched: boolean;
  kind: 'join' | 'help' | 'product' | 'order' | 'confirmation' | 'support' | 'ai' | 'ignored';
  reason?: string;
  participantId?: string;
  repliesSent: number;
  rateLimited?: boolean;
}

interface ReplyBucket {
  count: number;
  resetAt: number;
}

const processedMessageIds = new Map<string, number>();
const invalidJoinCooldowns = new Map<string, number>();
const lastHelpMenuAtByPhone = new Map<string, number>();
const seenSendersByPhone = new Map<string, number>();
const recentOutboundReplies = new Map<string, number>();
const recentConversationByPhone = new Map<
  string,
  { expiresAt: number; turns: WhatsappConversationTurn[] }
>();

function normalizePhoneCacheKey(raw: string): string {
  const clean = String(raw ?? '').trim().toLowerCase();
  const last10 = getLast10Digits(clean);
  return last10.length === 10 ? last10 : clean;
}

function getRecentConversationTurns(phoneKey: string): WhatsappConversationTurn[] {
  const entry = recentConversationByPhone.get(phoneKey);
  if (!entry || entry.expiresAt <= Date.now()) {
    recentConversationByPhone.delete(phoneKey);
    return [];
  }
  return entry.turns;
}

function recordConversationTurn(
  phoneKey: string,
  role: 'user' | 'assistant',
  text: string,
): void {
  const cleanText = String(text ?? '').trim().slice(0, 240);
  if (!phoneKey || !cleanText) return;
  const existing = getRecentConversationTurns(phoneKey);
  const next = [...existing, { role, text: cleanText }].slice(-CONVERSATION_MAX_TURNS);
  if (recentConversationByPhone.size >= MAX_TRACKED_KEYS && !recentConversationByPhone.has(phoneKey)) {
    const oldestKey = recentConversationByPhone.keys().next().value;
    if (oldestKey !== undefined) recentConversationByPhone.delete(oldestKey);
  }
  recentConversationByPhone.set(phoneKey, {
    expiresAt: Date.now() + CONVERSATION_TTL_MS,
    turns: next,
  });
}

function canSendFullHelpMenuNow(phoneKey: string): boolean {
  const lastAt = lastHelpMenuAtByPhone.get(phoneKey);
  if (lastAt && Date.now() - lastAt < HELP_MENU_COOLDOWN_MS) {
    return false;
  }
  return true;
}

function markHelpMenuSent(phoneKey: string): void {
  recordBoundedMap(lastHelpMenuAtByPhone, phoneKey, Date.now());
}

function isFirstEverMessageFromSender(phoneKey: string): boolean {
  const expires = seenSendersByPhone.get(phoneKey);
  return !expires || expires <= Date.now();
}

function markSenderSeen(phoneKey: string): void {
  recordBoundedMap(seenSendersByPhone, phoneKey, Date.now() + SEEN_SENDER_TTL_MS);
}

async function sendDeduplicatedWhatsappText(
  replyTarget: string,
  text: string,
  phoneKey: string,
): Promise<{ ok: boolean; suppressed?: boolean }> {
  const normalized = String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  const dedupeHash = hmacSha256(`${phoneKey}:${normalized}`, 'wa-out-dedupe');
  const existingExpiry = recentOutboundReplies.get(dedupeHash);
  if (existingExpiry && existingExpiry > Date.now()) {
    console.info('[whatsapp-anti-spam]', {
      reason: 'duplicate-outbound-suppressed',
      phoneLast4: getLast10Digits(phoneKey).slice(-4) || '????',
    });
    return { ok: true, suppressed: true };
  }
  const sendRes = await sendWhatsAppText(replyTarget, text);
  if (sendRes.ok) {
    recordBoundedMap(
      recentOutboundReplies,
      dedupeHash,
      Date.now() + OUTBOUND_DEDUPE_WINDOW_MS,
    );
    recordConversationTurn(phoneKey, 'assistant', text);
  }
  return { ok: sendRes.ok };
}

const humanActiveCache = new Map<string, { humanActiveUntil: number; botPaused: boolean }>();

async function getPersistedChatState(phoneKey: string): Promise<{
  humanActiveUntil: number;
  lastHelpMenuAt: number;
  botPaused: boolean;
}> {
  const now = Date.now();
  try {
    const row = await prisma.whatsappChatState.findUnique({
      where: { phone: phoneKey },
      select: { humanActiveUntil: true, lastHelpMenuAt: true, botPaused: true },
    });
    if (row) {
      const humanMs = row.humanActiveUntil ? row.humanActiveUntil.getTime() : 0;
      const helpMs = row.lastHelpMenuAt ? row.lastHelpMenuAt.getTime() : 0;
      if (humanMs > now || row.botPaused) {
        humanActiveCache.set(phoneKey, { humanActiveUntil: humanMs, botPaused: row.botPaused });
      } else {
        humanActiveCache.delete(phoneKey);
      }
      if (helpMs > 0) {
        recordBoundedMap(lastHelpMenuAtByPhone, phoneKey, helpMs);
      }
      return { humanActiveUntil: humanMs, lastHelpMenuAt: helpMs, botPaused: row.botPaused };
    }
  } catch {
    // Fallback to in-memory cache if DB table is unavailable in mocked unit tests
  }
  const cached = humanActiveCache.get(phoneKey);
  return {
    humanActiveUntil: cached?.humanActiveUntil ?? 0,
    lastHelpMenuAt: lastHelpMenuAtByPhone.get(phoneKey) ?? 0,
    botPaused: cached?.botPaused ?? false,
  };
}

async function markHumanActive(phoneKey: string): Promise<Date> {
  const until = new Date(Date.now() + getHumanTakeoverCooldownMs());
  humanActiveCache.set(phoneKey, { humanActiveUntil: until.getTime(), botPaused: false });
  try {
    await prisma.whatsappChatState.upsert({
      where: { phone: phoneKey },
      create: { phone: phoneKey, humanActiveUntil: until },
      update: { humanActiveUntil: until },
    });
  } catch {
    // Keep memory cache active even if DB write fails transiently
  }
  return until;
}

async function persistHelpMenuSent(phoneKey: string): Promise<void> {
  const now = new Date();
  markHelpMenuSent(phoneKey);
  try {
    await prisma.whatsappChatState.upsert({
      where: { phone: phoneKey },
      create: { phone: phoneKey, lastHelpMenuAt: now, lastBotReplyAt: now },
      update: { lastHelpMenuAt: now, lastBotReplyAt: now },
    });
  } catch {
    // Non-fatal
  }
}

export function __resetWhatsappAntiSpamStateForTests(): void {
  processedMessageIds.clear();
  invalidJoinCooldowns.clear();
  lastHelpMenuAtByPhone.clear();
  seenSendersByPhone.clear();
  recentOutboundReplies.clear();
  recentConversationByPhone.clear();
  humanActiveCache.clear();
}
const notifiedReferrerPairs = new Map<string, number>();
const phoneReplyBuckets = new Map<string, ReplyBucket>();

const pruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, expiresAt] of processedMessageIds.entries()) {
    if (expiresAt <= now) processedMessageIds.delete(key);
  }
  for (const [key, expiresAt] of invalidJoinCooldowns.entries()) {
    if (expiresAt <= now) invalidJoinCooldowns.delete(key);
  }
  for (const [key, expiresAt] of notifiedReferrerPairs.entries()) {
    if (expiresAt <= now) notifiedReferrerPairs.delete(key);
  }
  for (const [key, bucket] of phoneReplyBuckets.entries()) {
    if (bucket.resetAt <= now) phoneReplyBuckets.delete(key);
  }
}, 5 * 60 * 1000);
pruneTimer.unref?.();

export function __resetWhatsappRuntimeStateForTests(): void {
  processedMessageIds.clear();
  invalidJoinCooldowns.clear();
  notifiedReferrerPairs.clear();
  phoneReplyBuckets.clear();
}

function recordBoundedMap(
  map: Map<string, number>,
  key: string,
  expiresAt: number,
): void {
  if (map.size >= MAX_TRACKED_KEYS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, expiresAt);
}

function isDuplicateMessageId(messageId: string): boolean {
  const cleanId = messageId.trim();
  if (!cleanId) return false;
  const existing = processedMessageIds.get(cleanId);
  if (existing && existing > Date.now()) {
    // Refresh LRU position on hit
    processedMessageIds.delete(cleanId);
    processedMessageIds.set(cleanId, existing);
    return true;
  }
  if (existing) processedMessageIds.delete(cleanId);
  return false;
}

function markMessageProcessed(messageId: string): void {
  const cleanId = messageId.trim();
  if (!cleanId) return;
  if (processedMessageIds.has(cleanId)) processedMessageIds.delete(cleanId);
  while (processedMessageIds.size >= DEDUPE_LRU_MAX_SIZE) {
    const oldest = processedMessageIds.keys().next().value;
    if (oldest === undefined) break;
    processedMessageIds.delete(oldest);
  }
  processedMessageIds.set(cleanId, Date.now() + DEDUPE_MESSAGE_TTL_MS);
}

function shouldSendCooldownReply(
  fromKey: string,
  reason: string,
  ttlMs = INVALID_JOIN_COOLDOWN_MS,
): boolean {
  const key = `${getLast10Digits(fromKey) || fromKey}:${reason}`;
  const expiresAt = invalidJoinCooldowns.get(key);
  if (expiresAt && expiresAt > Date.now()) {
    return false;
  }
  recordBoundedMap(invalidJoinCooldowns, key, Date.now() + ttlMs);
  return true;
}

function consumePhoneReplyQuota(fromPhone: string): boolean {
  const key = getLast10Digits(fromPhone) || fromPhone.trim();
  if (!key) return false;
  const now = Date.now();
  const existing = phoneReplyBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    if (phoneReplyBuckets.size >= MAX_TRACKED_KEYS) {
      const oldest = phoneReplyBuckets.keys().next().value;
      if (oldest !== undefined) phoneReplyBuckets.delete(oldest);
    }
    phoneReplyBuckets.set(key, { count: 1, resetAt: now + PHONE_REPLY_WINDOW_MS });
    return true;
  }
  if (existing.count >= PHONE_REPLY_MAX_PER_WINDOW) {
    return false;
  }
  existing.count += 1;
  return true;
}

function stripWaJidSuffix(raw: string): string {
  return raw.replace(/@(c\.us|s\.whatsapp\.net|lid)$/i, '').trim();
}

function extractOpenWaMessageId(rawId: unknown): string {
  if (typeof rawId === 'string') return rawId.trim();
  if (rawId && typeof rawId === 'object') {
    const obj = rawId as { _serialized?: unknown; id?: unknown };
    if (typeof obj._serialized === 'string' && obj._serialized.trim()) {
      return obj._serialized.trim();
    }
    if (typeof obj.id === 'string' && obj.id.trim()) {
      return obj.id.trim();
    }
  }
  return '';
}

/**
 * Normalizes inbound WhatsApp webhook payloads from both Meta Cloud API and OpenWA
 * into a uniform array of incoming text messages.
 */
export function normalizeIncomingWebhookPayload(
  rawPayload: unknown,
): NormalizedIncomingMessage[] {
  const results: NormalizedIncomingMessage[] = [];
  if (!rawPayload || typeof rawPayload !== 'object') return results;

  const payload = rawPayload as Record<string, unknown>;

  // Meta Cloud API shape
  if (Array.isArray(payload.entry)) {
    for (const entryItem of payload.entry) {
      if (!entryItem || typeof entryItem !== 'object') continue;
      const changes = (entryItem as { changes?: unknown }).changes;
      if (!Array.isArray(changes)) continue;
      for (const change of changes) {
        if (!change || typeof change !== 'object') continue;
        const value = (change as { value?: unknown }).value;
        if (!value || typeof value !== 'object') continue;
        const messages = (value as { messages?: unknown }).messages;
        if (!Array.isArray(messages)) continue;
        for (const msg of messages) {
          if (!msg || typeof msg !== 'object') continue;
          const m = msg as {
            id?: unknown;
            from?: unknown;
            type?: unknown;
            text?: { body?: unknown };
          };
          const messageId = typeof m.id === 'string' ? m.id.trim() : '';
          const fromPhone = typeof m.from === 'string' ? m.from.trim() : '';
          const textBody =
            m.type === 'text' && typeof m.text?.body === 'string'
              ? m.text.body.trim()
              : '';
          if (!messageId || !fromPhone || !textBody) continue;
          results.push({
            provider: 'meta',
            messageId,
            fromPhone,
            replyTo: fromPhone,
            textBody,
          });
        }
      }
    }
    return results;
  }

  // OpenWA common webhook shapes ({ data }, { data.message }, { payload }, or flat object)
  const rawData =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : payload.payload && typeof payload.payload === 'object'
        ? (payload.payload as Record<string, unknown>)
        : payload;
  const candidate =
    rawData.message && typeof rawData.message === 'object'
      ? (rawData.message as Record<string, unknown>)
      : rawData;

  if (candidate.isGroupMsg === true || rawData.isGroupMsg === true) {
    return results;
  }

  const keyObj =
    candidate.key && typeof candidate.key === 'object'
      ? (candidate.key as Record<string, unknown>)
      : rawData.key && typeof rawData.key === 'object'
        ? (rawData.key as Record<string, unknown>)
        : null;
  const isFromMe =
    candidate.fromMe === true || rawData.fromMe === true || keyObj?.fromMe === true;
  const messageId =
    extractOpenWaMessageId(keyObj?.id) ||
    extractOpenWaMessageId(candidate.id) ||
    extractOpenWaMessageId(candidate.messageId) ||
    extractOpenWaMessageId(rawData.id) ||
    extractOpenWaMessageId(rawData.messageId);
  const extTextObj =
    candidate.extendedTextMessage && typeof candidate.extendedTextMessage === 'object'
      ? (candidate.extendedTextMessage as { text?: unknown })
      : null;
  const textBody =
    typeof candidate.body === 'string'
      ? candidate.body.trim()
      : typeof candidate.conversation === 'string'
        ? candidate.conversation.trim()
        : typeof extTextObj?.text === 'string'
          ? extTextObj.text.trim()
          : typeof candidate.text === 'string'
            ? candidate.text.trim()
            : candidate.text &&
                typeof candidate.text === 'object' &&
                typeof (candidate.text as { body?: unknown }).body === 'string'
              ? (candidate.text as { body: string }).body.trim()
              : typeof rawData.body === 'string'
                ? rawData.body.trim()
                : '';

  // Outbound `fromMe: true` event: emit so human-takeover cooldown activates
  // (bot echoes are filtered in processIncomingWhatsappMessage via recordBotOutboundEcho).
  if (isFromMe) {
    const rawTo =
      typeof candidate.to === 'string'
        ? candidate.to.trim()
        : typeof rawData.to === 'string'
          ? rawData.to.trim()
          : typeof candidate.chatId === 'string'
            ? candidate.chatId.trim()
            : typeof rawData.chatId === 'string'
              ? rawData.chatId.trim()
              : typeof keyObj?.remoteJid === 'string'
                ? keyObj.remoteJid.trim()
                : typeof candidate.recipient === 'string'
                  ? candidate.recipient.trim()
                  : '';
    if (!rawTo || /@(g\.us|broadcast)$/i.test(rawTo)) {
      return results;
    }
    const toPhoneClean = stripWaJidSuffix(rawTo);
    if (!toPhoneClean) return results;
    results.push({
      provider: 'openwa',
      messageId: messageId || `fromme:${toPhoneClean}:${Date.now()}`,
      fromPhone: toPhoneClean,
      replyTo: rawTo,
      textBody,
      fromMe: true,
      toPhone: rawTo,
    });
    return results;
  }

  const rawFrom =
    typeof candidate.from === 'string'
      ? candidate.from.trim()
      : typeof candidate.sender === 'string'
        ? candidate.sender.trim()
        : typeof candidate.chatId === 'string'
          ? candidate.chatId.trim()
          : '';
  if (!rawFrom || /@(g\.us|broadcast)$/i.test(rawFrom)) {
    return results;
  }

  const msgType =
    typeof candidate.type === 'string' ? candidate.type.trim().toLowerCase() : 'chat';
  if (msgType && msgType !== 'chat' && msgType !== 'text') {
    return results;
  }

  let fromPhone = stripWaJidSuffix(rawFrom);

  // If OpenWA sent a privacy @lid JID, check common embedded alternate real-phone fields
  // while keeping replyTo as the original @lid chat ID for outbound replies.
  if (/@lid$/i.test(rawFrom)) {
    const senderObj =
      candidate.sender && typeof candidate.sender === 'object'
        ? (candidate.sender as Record<string, unknown>)
        : null;
    const contactObj =
      rawData.contact && typeof rawData.contact === 'object'
        ? (rawData.contact as Record<string, unknown>)
        : candidate.contact && typeof candidate.contact === 'object'
          ? (candidate.contact as Record<string, unknown>)
          : null;
    const altCandidates = [
      candidate.senderPn,
      candidate.remoteJidAlt,
      keyObj?.remoteJidAlt,
      senderObj?.pn,
      senderObj?.phone,
      senderObj?.phoneNumber,
      contactObj?.number,
      contactObj?.phone,
      contactObj?.phoneNumber,
    ];
    for (const alt of altCandidates) {
      if (typeof alt !== 'string') continue;
      const trimmed = alt.trim();
      if (!trimmed || /@(lid|g\.us)$/i.test(trimmed)) continue;
      const stripped = stripWaJidSuffix(trimmed);
      if (stripped.replace(/\D/g, '').length >= 10) {
        fromPhone = stripped;
        break;
      }
    }
  }

  if (messageId && fromPhone && textBody) {
    results.push({
      provider: 'openwa',
      messageId,
      fromPhone,
      replyTo: rawFrom,
      textBody,
    });
  }

  return results;
}

export function getWhatsappWebhookStatus() {
  const verifyTokenConfigured = Boolean(
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim(),
  );
  const appSecretConfigured = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());
  const openwaConfigured = Boolean(
    process.env.OPENWA_BASE_URL?.trim() &&
      process.env.OPENWA_API_KEY?.trim() &&
      process.env.OPENWA_SESSION_ID?.trim(),
  );
  const sender = getWhatsappSenderStatus();

  return {
    configured: verifyTokenConfigured || openwaConfigured,
    verifyTokenConfigured,
    appSecretConfigured,
    openwaConfigured,
    provider: sender.provider,
    senderConfigured: sender.configured,
    label:
      verifyTokenConfigured || openwaConfigured
        ? 'WhatsApp webhook configured (Contact Verified only — not channel membership verification)'
        : 'WhatsApp webhook not configured — manual admin contact verification available',
  };
}

/**
 * Generates or reuses a unique single-use WhatsApp verification code (e.g. QTR-82941).
 * NEVER describes this as "Channel Membership Verified" — it verifies sender contact only.
 */
export async function ensureParticipantWhatsappCode(participantId: string) {
  const participant = await prisma.referralParticipant.findUnique({
    where: { id: participantId },
    include: {
      campaign: {
        select: {
          whatsappChannelUrl: true,
        },
      },
    },
  });
  if (!participant) {
    const err = new Error('Participant not found.');
    (err as Error & { status?: number }).status = 404;
    throw err;
  }

  const now = Date.now();
  const hasValidExisting =
    participant.whatsappVerifyCode &&
    !participant.whatsappVerifyCodeUsedAt &&
    (!participant.whatsappVerifyCodeExpiresAt ||
      participant.whatsappVerifyCodeExpiresAt.getTime() > now);

  let code = participant.whatsappVerifyCode;
  let expiresAt = participant.whatsappVerifyCodeExpiresAt;

  if (!hasValidExisting && !participant.contactVerifiedAt) {
    expiresAt = new Date(now + VERIFY_CODE_TTL_MS);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = generateWhatsappVerifyCode();
      const collision = await prisma.referralParticipant.findUnique({
        where: { whatsappVerifyCode: candidate },
        select: { id: true },
      });
      if (!collision) {
        code = candidate;
        await prisma.referralParticipant.update({
          where: { id: participant.id },
          data: {
            whatsappVerifyCode: candidate,
            whatsappVerifyCodeExpiresAt: expiresAt,
            whatsappVerifyCodeUsedAt: null,
          },
        });
        break;
      }
    }
  }

  return {
    code,
    expiresAt: expiresAt?.toISOString() ?? null,
    contactVerifiedAt: participant.contactVerifiedAt?.toISOString() ?? null,
    contactVerifiedMethod: participant.contactVerifiedMethod ?? null,
    whatsappChannelUrl: participant.campaign.whatsappChannelUrl ?? null,
    clickToChatUrl: null,
    prefilledMessage: code ? `JOIN ${code}` : null,
  };
}

interface ParsedProductInquiry {
  kind: 'asin' | 'productCode' | 'query' | 'ask-name';
  value: string;
  marketplace: AmazonMarketplace;
}

const HINDI_PRODUCT_QUERY_REGEX =
  /\b(?:dikhao|dikha|kya|kitne|ka\s+hai|rate|batao|bata|sasta|chahiye|mera)\b/i;

const VAGUE_PRODUCT_QUERY_REGEX =
  /^(?:buy|product|products|deal|deals|price|prices|catalog|catalogue|shop|show\s+(?:me\s+)?(?:deals|products)|list\s+(?:deals|products)|any\s+(?:deals|products)|deals?\s+dikhao|products?\s+dikhao|kya\s+price\s+hai|price\s+kya\s+hai|kitne\s+ka\s+hai|kya\s+rate\s+hai|rate\s+kya\s+hai)[.!?]*$/i;

function isHindiOrHinglishQuery(text: string): boolean {
  return HINDI_PRODUCT_QUERY_REGEX.test(String(text ?? '').trim());
}

function parseProductInquiry(text: string): ParsedProductInquiry | null {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return null;

  if (VAGUE_PRODUCT_QUERY_REGEX.test(trimmed)) {
    return { kind: 'ask-name', value: '', marketplace: 'amazon.in' };
  }

  const cmdMatch =
    trimmed.match(/^(?:BUY|PRODUCT)[\s:,-]+(.*)$/i) ||
    trimmed.match(
      /^(?:BUY|PRODUCT)(SV-[A-HJ-NP-Z2-9]{6}|(?=[A-Z0-9]{10}$)(?=[A-Z0-9]*\d)[A-Z0-9]{10}|https?:\/\/\S+)$/i,
    );
  if (cmdMatch) {
    const query = (cmdMatch[1] ?? '').trim();
    if (!query || VAGUE_PRODUCT_QUERY_REGEX.test(query)) {
      return { kind: 'ask-name', value: '', marketplace: 'amazon.in' };
    }
    const urlHit = extractAmazonAsinFromUrl(query);
    if (urlHit) {
      return { kind: 'asin', value: urlHit.asin, marketplace: urlHit.marketplace };
    }
    const codeHit = extractProductCodeFromText(query);
    if (codeHit) {
      return { kind: 'productCode', value: codeHit, marketplace: 'amazon.in' };
    }
    const asinHit = normalizeAmazonAsin(query);
    if (asinHit) {
      return { kind: 'asin', value: asinHit, marketplace: 'amazon.in' };
    }
    return { kind: 'query', value: query, marketplace: 'amazon.in' };
  }

  // Standalone ShopVault public product code (SV-XXXXXX)
  const standaloneCode = extractProductCodeFromText(trimmed);
  if (standaloneCode) {
    return { kind: 'productCode', value: standaloneCode, marketplace: 'amazon.in' };
  }

  // Amazon URL embedded in text
  const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
  if (urlMatch?.[0]) {
    const urlHit = extractAmazonAsinFromUrl(urlMatch[0]);
    if (urlHit) {
      return { kind: 'asin', value: urlHit.asin, marketplace: urlHit.marketplace };
    }
  }

  // Raw standalone 10-char ASIN (requires at least one digit so normal 10-letter words stay silent)
  const asinOnly = normalizeAmazonAsin(trimmed);
  if (asinOnly && /\d/.test(asinOnly)) {
    return { kind: 'asin', value: asinOnly, marketplace: 'amazon.in' };
  }

  return null;
}

function getPublicProductUniqueRef(product: PublicProductCandidate): {
  label: string;
  value: string;
} {
  if (product.productCode && product.productCode.trim()) {
    return { label: 'Product Code', value: product.productCode.trim() };
  }
  const asin = normalizeAmazonAsin(product.amazonAsin);
  if (asin) return { label: 'ASIN', value: asin };
  return { label: 'Product ID', value: product.id };
}

function buildAskProductNameReply(browseUrl: string): string {
  return [
    '🛍️ *Find a ShopVault Product*',
    '',
    'Please send the product name or unique number (ASIN / Product ID) so I can fetch the exact ShopVault product details and image.',
    '',
    '*Examples:*',
    '• *BUY Wireless Earbuds*',
    '• *BUY B0ABC12345*',
    '',
    '🌐 *Browse Deals:*',
    browseUrl,
  ].join('\n');
}

function cleanShortDescription(raw: string | null | undefined, maxLen = 140): string {
  const clean = String(raw ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1).trim()}…` : clean;
}

interface PublicProductCandidate {
  id: string;
  name: string;
  imageUrl: string;
  description: string | null;
  sourceUrl: string;
  amazonAsin: string | null;
  productCode: string | null;
  actualPrice: number;
  offerPrice: number;
  dealFee: number | null;
  dealModel: string | null;
  pricingMode: string;
  catalogType: string;
  available: number;
  status: string;
  isVisible: boolean;
  updatedAt: Date;
}

function buildProductOrderLink(
  product: PublicProductCandidate,
  publicAppUrl: string,
): string {
  const isFixed = (product.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED';
  if (isFixed) {
    return `${publicAppUrl}/fixed-product/${encodeURIComponent(product.id)}`;
  }

  const storedAsin = normalizeAmazonAsin(product.amazonAsin);
  if (storedAsin) {
    const marketplace: AmazonMarketplace =
      typeof product.sourceUrl === 'string' && /amazon\.com/i.test(product.sourceUrl)
        ? 'amazon.com'
        : 'amazon.in';
    return buildCanonicalAmazonProductUrl(storedAsin, marketplace);
  }

  const extracted = extractAmazonAsinFromUrl(product.sourceUrl);
  if (extracted) {
    return buildCanonicalAmazonProductUrl(extracted.asin, extracted.marketplace);
  }

  return `${publicAppUrl}/product/${encodeURIComponent(product.id)}`;
}

function formatProductPriceLine(product: PublicProductCandidate): string {
  const isRequest = (product.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST';
  if (isRequest) return 'Price: Price on Request';
  const parts: string[] = [];
  const isCommission = (product.dealModel ?? '').toUpperCase() === 'COMMISSION';
  if (isCommission && Number.isFinite(product.dealFee) && Number(product.dealFee) > 0) {
    parts.push(`Deal Fee: ₹${Number(product.dealFee)}`);
  } else if (Number.isFinite(product.offerPrice) && product.offerPrice > 0) {
    parts.push(`Offer: ₹${product.offerPrice}`);
  }
  if (Number.isFinite(product.actualPrice) && product.actualPrice > 0) {
    parts.push(`MRP: ₹${product.actualPrice}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Price: Check link';
}

function resolveSendableProductImageUrl(
  product: PublicProductCandidate,
  reqBaseUrl?: string,
): string | null {
  const raw = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  if (!raw || raw.toLowerCase().startsWith('data:')) return null;
  const resolved = resolveProductImageUrl(product.id, raw, product.updatedAt);
  if (!resolved || resolved.toLowerCase().startsWith('data:')) return null;
  const cleanBase = reqBaseUrl ? reqBaseUrl.replace(/\/+$/, '') : '';
  const abs = resolved.startsWith('http')
    ? resolved
    : resolved.startsWith('/') && cleanBase
      ? `${cleanBase}${resolved}`
      : resolveAbsoluteAssetUrl(resolved);
  return /^https?:\/\//i.test(abs) ? abs : null;
}

/**
 * Looks up ONLY public, visible, active ShopVault products (never exposes hidden/draft
 * products, adminProfit, sellerCommission, brand, or mediator commissions).
 */
export async function handleProductInquiry(params: {
  fromPhone: string;
  textBody: string;
  reqBaseUrl?: string;
}): Promise<{ handled: boolean; matchCount: number; repliesSent: number }> {
  const parsed = parseProductInquiry(params.textBody);
  if (!parsed) {
    return { handled: false, matchCount: 0, repliesSent: 0 };
  }

  const publicAppUrl = getPublicAppUrl();
  const isHindi = isHindiOrHinglishQuery(params.textBody);
  if (parsed.kind === 'ask-name') {
    const promptBody = buildAskProductNameReply(publicAppUrl);
    const askRes = await sendWhatsAppText(
      params.fromPhone,
      isHindi ? `यहाँ से आप प्रोडक्ट खोज सकते हैं:\n\n${promptBody}` : promptBody,
    );
    return { handled: true, matchCount: 0, repliesSent: askRes.ok ? 1 : 0 };
  }

  const baseWhere = {
    isVisible: true,
    status: { in: ['active', 'ACTIVE'] },
  };

  const where =
    parsed.kind === 'productCode'
      ? {
          ...baseWhere,
          OR: [
            { productCode: { equals: parsed.value, mode: 'insensitive' as const } },
            { id: parsed.value },
          ],
        }
      : parsed.kind === 'asin'
        ? {
            ...baseWhere,
            OR: [
              { amazonAsin: { equals: parsed.value, mode: 'insensitive' as const } },
              { id: parsed.value },
            ],
          }
        : {
            ...baseWhere,
            OR: [
              { id: parsed.value },
              { productCode: { equals: parsed.value.toUpperCase(), mode: 'insensitive' as const } },
              { amazonAsin: { equals: parsed.value.toUpperCase(), mode: 'insensitive' as const } },
              { name: { contains: parsed.value, mode: 'insensitive' as const } },
            ],
          };

  const products = (await prisma.product.findMany({
    where,
    take: 3,
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      name: true,
      imageUrl: true,
      description: true,
      sourceUrl: true,
      amazonAsin: true,
      productCode: true,
      actualPrice: true,
      offerPrice: true,
      dealFee: true,
      dealModel: true,
      pricingMode: true,
      catalogType: true,
      available: true,
      status: true,
      isVisible: true,
      updatedAt: true,
    },
  })) as PublicProductCandidate[];

  if (products.length === 0) {
    const safeQuery = parsed.value
      .replace(/[*_~`\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const sendRes = await sendWhatsAppText(
      params.fromPhone,
      [
        '🔎 *No Matching Product Found*',
        '',
        `We could not find a public ShopVault product matching *${safeQuery}*.`,
        '',
        'Please send the exact product name or unique number (ASIN / Product ID) so I can fetch the exact details and image.',
        '',
        '*Try:*',
        '• *BUY <product name or ASIN>*',
        '',
        '🌐 *Browse Deals:*',
        publicAppUrl,
      ].join('\n'),
    );
    return { handled: true, matchCount: 0, repliesSent: sendRes.ok ? 1 : 0 };
  }

  if (products.length === 1) {
    const p = products[0];
    const orderLink = buildProductOrderLink(p, publicAppUrl);
    const productPageLink = `${publicAppUrl}/product/${encodeURIComponent(p.id)}`;
    const isFixed = (p.catalogType ?? 'NORMAL').toUpperCase() === 'FIXED';
    const isRequest = (p.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST';
    const hasDealFee = !isRequest && Number.isFinite(p.dealFee) && Number(p.dealFee) > 0;
    const secondaryDealLink =
      !isFixed && orderLink === productPageLink
        ? `${publicAppUrl}/user/deal/${encodeURIComponent(p.id)}`
        : null;
    const uniqueRef = getPublicProductUniqueRef(p);
    const shortDesc = cleanShortDescription(p.description, 140);
    const stockLine =
      Number.isFinite(p.available) && p.available > 0
        ? `• *Available:* ${p.available} unit(s)`
        : '• *Available:* Currently out of stock';
    const lines = [
      ...(isHindi ? ['यहाँ आपका चुना हुआ प्रोडक्ट है:', ''] : []),
      `🛍️ *${p.name}*`,
      '',
      `• *Unique No (${uniqueRef.label}):* ${uniqueRef.value}`,
      `• *${formatProductPriceLine(p)}*`,
      ...(hasDealFee ? [`• *Deal Fee:* ₹${Number(p.dealFee)}`] : []),
      stockLine,
      ...(shortDesc ? ['', shortDesc] : []),
      '',
      orderLink === productPageLink ? '🔗 *Product Page:*' : '🛒 *Order Link:*',
      orderLink,
      ...(orderLink !== productPageLink ? ['', '🔗 *Product Page:*', productPageLink] : []),
      ...(secondaryDealLink ? ['', '🛒 *Claim Deal (Login):*', secondaryDealLink] : []),
    ];
    const caption = lines.join('\n');
    const imageUrl = resolveSendableProductImageUrl(p, params.reqBaseUrl);

    if (imageUrl) {
      const imgRes = await sendWhatsAppImage(params.fromPhone, imageUrl, caption);
      if (imgRes.ok) {
        return { handled: true, matchCount: 1, repliesSent: 1 };
      }
    }
    const textRes = await sendWhatsAppText(params.fromPhone, caption);
    return { handled: true, matchCount: 1, repliesSent: textRes.ok ? 1 : 0 };
  }

  const firstRef = getPublicProductUniqueRef(products[0]);
  const listLines = products.map((p, idx) => {
    const ref = getPublicProductUniqueRef(p);
    const isRequest = (p.pricingMode ?? 'FIXED').toUpperCase() === 'REQUEST';
    const hasDealFee = !isRequest && Number.isFinite(p.dealFee) && Number(p.dealFee) > 0;
    const shortTitle =
      p.name.length > 70 ? `${p.name.slice(0, 69).trim()}…` : p.name;
    return [
      `${idx + 1}. *${shortTitle}*`,
      `• *${ref.label}:* ${ref.value}`,
      `• ${formatProductPriceLine(p)}`,
      ...(hasDealFee ? [`• *Deal Fee:* ₹${Number(p.dealFee)}`] : []),
      `• ${publicAppUrl}/product/${encodeURIComponent(p.id)}`,
    ].join('\n');
  });
  const listRes = await sendWhatsAppText(
    params.fromPhone,
    [
      ...(isHindi ? ['यहाँ मिलते-जुलते प्रोडक्ट्स हैं:', ''] : []),
      `🛍️ *Matching ShopVault Products (${products.length})*`,
      '',
      'Reply with the unique number or full product name for the image and full details:',
      '',
      listLines.join('\n\n'),
      '',
      '*Example:*',
      `• *BUY ${firstRef.value}*`,
      '',
      '🌐 *Browse Deals:*',
      publicAppUrl,
    ].join('\n'),
  );
  return { handled: true, matchCount: products.length, repliesSent: listRes.ok ? 1 : 0 };
}

function buildReferrerProgressMessage(params: {
  referrerName: string;
  referredMaskedName: string;
  eligibleCount: number;
  targetReferrals: number;
  contactVerifiedCount: number;
  dashboardUrl: string;
}): string {
  return [
    '🎉 *New Referral Verified!*',
    '',
    `Hi *${params.referrerName}*,`,
    `*${params.referredMaskedName}* has joined and completed Contact Verification.`,
    '',
    `📊 *Your Progress:* ${params.eligibleCount} / ${params.targetReferrals} Eligible Referrals`,
    `⏳ *Contact Verified so far:* ${params.contactVerifiedCount}`,
    '',
    'Check your dashboard:',
    params.dashboardUrl,
  ].join('\n');
}

/**
 * Sends a single rate-limited, deduped WhatsApp progress notification to the referrer
 * when their referred participant completes Contact Verification. Never exposes full phone numbers.
 */
async function notifyReferrerOnContactVerified(params: {
  campaignId: string;
  referredParticipantId: string;
  referredFullName: string;
  targetReferrals: number;
  dashboardUrl: string;
}): Promise<boolean> {
  try {
    const referral = await prisma.referralRecord.findUnique({
      where: {
        campaignId_referredParticipantId: {
          campaignId: params.campaignId,
          referredParticipantId: params.referredParticipantId,
        },
      },
      select: { referrerParticipantId: true },
    });
    if (!referral?.referrerParticipantId) return false;

    const dedupeKey = `${referral.referrerParticipantId}:${params.referredParticipantId}`;
    const existingExpiry = notifiedReferrerPairs.get(dedupeKey);
    if (existingExpiry && existingExpiry > Date.now()) {
      return false;
    }

    const referrer = await prisma.referralParticipant.findUnique({
      where: { id: referral.referrerParticipantId },
      select: { id: true, fullName: true, normalizedPhone: true },
    });
    if (!referrer?.normalizedPhone) return false;

    if (!consumePhoneReplyQuota(referrer.normalizedPhone)) {
      return false;
    }

    const [eligibleCount, contactVerifiedCount] = await Promise.all([
      prisma.referralRecord.count({
        where: {
          campaignId: params.campaignId,
          referrerParticipantId: referrer.id,
          state: { not: 'FRAUD_REJECTED' },
          OR: [
            { contactVerifiedAt: { not: null } },
            { state: { in: REFERRER_ELIGIBLE_STATES } },
          ],
        },
      }),
      prisma.referralRecord.count({
        where: {
          campaignId: params.campaignId,
          referrerParticipantId: referrer.id,
          contactVerifiedAt: { not: null },
        },
      }),
    ]);

    const message = buildReferrerProgressMessage({
      referrerName: formatParticipantDisplayName(referrer.fullName),
      referredMaskedName: formatParticipantDisplayName(
        maskParticipantName(params.referredFullName).replace(/\*/g, '•'),
      ),
      eligibleCount,
      targetReferrals: params.targetReferrals || 20,
      contactVerifiedCount,
      dashboardUrl: params.dashboardUrl,
    });

    const sendRes = await sendWhatsAppText(referrer.normalizedPhone, message);
    if (sendRes.ok) {
      recordBoundedMap(
        notifiedReferrerPairs,
        dedupeKey,
        Date.now() + REFERRER_NOTIFY_DEDUPE_TTL_MS,
      );
    }
    return sendRes.ok;
  } catch (err) {
    console.warn('[referral-referrer-notify-failed]', {
      reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown',
    });
    return false;
  }
}

function isExplicitJoinAttempt(text: string): boolean {
  const raw = String(text ?? '').trim();
  if (!raw) return false;
  return /^[^A-Z0-9]*JOIN\b/i.test(raw) || extractJoinCodeFromMessage(raw) !== null;
}

/**
 * Processes an incoming WhatsApp webhook message (Meta Cloud API or OpenWA).
 * - JOIN <CODE>: marks CONTACT_VERIFIED (NOT Channel Membership Verified) atomically,
 *   sends Approval + Welcome once (retry-safe), or sends a clear reply for invalid/expired/used/mismatch.
 * - BUY / PRODUCT / raw ASIN / Amazon link: replies with public visible product details only.
 * - Plain personal-chat text (e.g. "hi"): sends one helpful reply (cooldown-guarded).
 */
export async function processIncomingWhatsappMessage(params: {
  fromPhone: string;
  replyTo?: string;
  textBody: string;
  messageId: string;
  fromMe?: boolean;
  toPhone?: string;
  reqBaseUrl?: string;
}): Promise<ProcessIncomingResult> {
  const messageId = params.messageId.trim();
  const fromPhone = params.fromPhone.trim();
  const replyTarget = (params.replyTo?.trim() || params.toPhone?.trim() || fromPhone);
  const textBody = params.textBody.trim();

  // Outbound `fromMe: true` events detect real human takeover (while ignoring bot echoes).
  if (params.fromMe === true) {
    const recipientRaw = params.toPhone?.trim() || replyTarget || fromPhone;
    const recipientKey = normalizePhoneCacheKey(recipientRaw);
    if (!recipientKey) {
      return { matched: false, kind: 'ignored', reason: 'fromme-empty', repliesSent: 0 };
    }
    if (isRecentBotOutboundEcho({ messageId, toPhone: recipientRaw, text: textBody })) {
      return { matched: false, kind: 'ignored', reason: 'bot-outbound-echo', repliesSent: 0 };
    }
    const until = await markHumanActive(recipientKey);
    console.info('[whatsapp-human-takeover]', {
      phoneLast4: getLast10Digits(recipientKey).slice(-4) || '????',
      humanActiveUntil: until.toISOString(),
    });
    return { matched: false, kind: 'ignored', reason: 'human-takeover-activated', repliesSent: 0 };
  }

  if (!fromPhone || !textBody) {
    return { matched: false, kind: 'ignored', reason: 'empty', repliesSent: 0 };
  }

  const senderKey = normalizePhoneCacheKey(replyTarget || fromPhone);
  const dedupeKey = messageId
    ? `${senderKey}:${messageId}`
    : `fallback:${hmacSha256(`${senderKey}:${textBody.toLowerCase().replace(/\s+/g, ' ')}:${Math.floor(Date.now() / 60_000)}`, 'wa-msg-id').slice(0, 32)}`;

  if (isDuplicateMessageId(dedupeKey)) {
    console.info('[whatsapp-idempotency]', {
      reason: 'duplicate-message-skipped',
      phoneLast4: getLast10Digits(senderKey).slice(-4) || '????',
    });
    return { matched: false, kind: 'ignored', reason: 'duplicate-message', repliesSent: 0 };
  }
  // Mark synchronously BEFORE any async await so concurrent retries cannot double-reply.
  markMessageProcessed(dedupeKey);

  // Check persistent human takeover / bot pause state BEFORE onboarding or ANY command reply.
  const chatState = await getPersistedChatState(senderKey);
  if (chatState.botPaused || chatState.humanActiveUntil > Date.now()) {
    console.info('[whatsapp-bot-suppressed]', {
      reason: chatState.botPaused ? 'bot-paused' : 'human-active',
      phoneLast4: getLast10Digits(senderKey).slice(-4) || '????',
    });
    return { matched: false, kind: 'ignored', reason: 'human-active', repliesSent: 0 };
  }

  const isFirstMessage = isFirstEverMessageFromSender(senderKey) && chatState.lastHelpMenuAt === 0;
  markSenderSeen(senderKey);
  recordConversationTurn(senderKey, 'user', textBody);

  const publicAppUrl = getPublicAppUrl();
  const dashboardUrl = `${publicAppUrl}/referral/dashboard`;

  // Lazily resolve @lid privacy IDs via OpenWA contact API for non-JOIN order/support/invoice checks.
  // Cached per incoming message so at most one contact HTTP request is ever issued.
  let cachedResolvedPhone: string | null = null;
  let lidResolveAttempted = false;
  const resolveEffectiveSenderPhone = async (): Promise<string> => {
    if (!/@lid$/i.test(replyTarget)) return fromPhone;
    // If normalizeIncomingWebhookPayload already extracted a real alternate phone, keep it.
    if (fromPhone && fromPhone !== stripWaJidSuffix(replyTarget)) return fromPhone;
    if (lidResolveAttempted) return cachedResolvedPhone || fromPhone;
    lidResolveAttempted = true;
    const resolveLidEnabled =
      String(process.env.RESOLVE_LID_TO_PHONE ?? 'true').trim().toLowerCase() !== 'false' &&
      String(process.env.RESOLVE_LID_TO_PHONE ?? 'true').trim().toLowerCase() !== '0';
    if (!resolveLidEnabled) return fromPhone;
    const resolved = await resolveOpenWaContactPhone(replyTarget);
    cachedResolvedPhone = resolved;
    console.info('[whatsapp-lid-resolve]', {
      resolved: Boolean(resolved),
      lidLast4: getLast10Digits(replyTarget).slice(-4) || '????',
      phoneLast4: resolved ? getLast10Digits(resolved).slice(-4) : null,
    });
    return resolved || fromPhone;
  };

  // Non-blocking one-time onboarding for brand-new numbers not in Referral/Broadcast lists.
  // Guarded so unresolved @lid privacy IDs are never onboarded using fake digits.
  void (async () => {
    try {
      const effective = await resolveEffectiveSenderPhone();
      if (/@lid$/i.test(replyTarget) && effective === stripWaJidSuffix(replyTarget)) {
        return;
      }
      await sendOnboardingOnce(effective, 'WA_INBOUND');
    } catch {
      // Never disrupt inbound WhatsApp processing
    }
  })();

  // Feature 2: JOIN verification flow (ALWAYS reply with clear reason)
  if (isExplicitJoinAttempt(textBody)) {
    const code = extractJoinCodeFromMessage(textBody);
    const providedCode = code || extractProvidedJoinToken(textBody);
    const sendJoinFailureOnce = async (
      reason:
        | 'no-code'
        | 'code-not-found'
        | 'code-expired'
        | 'code-already-used'
        | 'phone-mismatch'
        | 'phone-already-verified'
        | 'self-referral',
      replyText: string,
      participantId?: string,
    ): Promise<ProcessIncomingResult> => {
      console.info('[referral-join-webhook]', {
        outcome: reason,
        hasCode: Boolean(code),
        phoneLast4: getLast10Digits(fromPhone).slice(-4) || '????',
      });
      markMessageProcessed(messageId);
      if (!shouldSendCooldownReply(replyTarget, reason, INVALID_JOIN_COOLDOWN_MS)) {
        return { matched: false, kind: 'join', reason, participantId, repliesSent: 0 };
      }
      if (!consumePhoneReplyQuota(replyTarget)) {
        return { matched: false, kind: 'join', reason, participantId, repliesSent: 0, rateLimited: true };
      }
      const sendRes = await sendWhatsAppText(replyTarget, replyText);
      return { matched: false, kind: 'join', reason, participantId, repliesSent: sendRes.ok ? 1 : 0 };
    };

    if (!code) {
      return sendJoinFailureOnce('no-code', buildIncompleteJoinReply(providedCode, dashboardUrl));
    }

    const participant = await prisma.referralParticipant.findUnique({
      where: { whatsappVerifyCode: code },
      include: {
        campaign: {
          select: {
            id: true,
            retentionDays: true,
            targetReferrals: true,
            whatsappChannelUrl: true,
          },
        },
        referralCodes: {
          where: { isActive: true },
          select: { code: true },
          take: 1,
        },
      },
    });

    if (!participant) {
      return sendJoinFailureOnce('code-not-found', buildInvalidJoinReply(providedCode, dashboardUrl));
    }

    const safeKnownName = phonesMatchStrictOrIndianLast10(fromPhone, participant.normalizedPhone)
      ? participant.fullName
      : null;

    if (participant.whatsappVerifyCodeUsedAt || participant.contactVerifiedAt) {
      const existingRefCode = participant.referralCodes[0]?.code ?? '';
      const existingRefLink = existingRefCode ? `${publicAppUrl}/r/${existingRefCode}` : null;
      return sendJoinFailureOnce(
        'code-already-used',
        buildUsedJoinReply(
          dashboardUrl,
          safeKnownName,
          safeKnownName
            ? { verifiedCode: code, referralLink: existingRefLink }
            : undefined,
        ),
        participant.id,
      );
    }

    if (
      participant.whatsappVerifyCodeExpiresAt &&
      participant.whatsappVerifyCodeExpiresAt.getTime() <= Date.now()
    ) {
      return sendJoinFailureOnce(
        'code-expired',
        buildExpiredJoinReply(dashboardUrl, safeKnownName),
        participant.id,
      );
    }

    // Attempt to resolve @lid privacy ID to real phone via OpenWA contact API (unless disabled)
    const resolveLidEnabled =
      String(process.env.RESOLVE_LID_TO_PHONE ?? 'true').trim().toLowerCase() !== 'false' &&
      String(process.env.RESOLVE_LID_TO_PHONE ?? 'true').trim().toLowerCase() !== '0';
    let matchPhone = fromPhone;
    if (/@lid$/i.test(replyTarget)) {
      if (!resolveLidEnabled) {
        return sendJoinFailureOnce('phone-mismatch', buildMismatchJoinReply(dashboardUrl), participant.id);
      }
      const resolvedPhone = await resolveOpenWaContactPhone(replyTarget);
      if (!resolvedPhone) {
        return sendJoinFailureOnce('phone-mismatch', buildMismatchJoinReply(dashboardUrl), participant.id);
      }
      matchPhone = resolvedPhone;
    }

    if (!phonesMatchStrictOrIndianLast10(matchPhone, participant.normalizedPhone)) {
      return sendJoinFailureOnce('phone-mismatch', buildMismatchJoinReply(dashboardUrl), participant.id);
    }

    const matchedE164 = normalizePhone(matchPhone) || participant.normalizedPhone;
    const senderHash = hmacSha256(matchedE164, 'wa-sender');
    const legacySenderHash = hmacSha256(getLast10Digits(matchedE164), 'wa-sender');
    const hashCandidates =
      senderHash === legacySenderHash ? [senderHash] : [senderHash, legacySenderHash];
    const now = new Date();
    let didClaim = false;
    let rejectionReason: 'phone-already-verified' | 'self-referral' | null = null;

    await prisma.$transaction(async (tx) => {
      // Anti-exploit: one WhatsApp number can be verified only once per campaign
      const existingVerified = await tx.referralParticipant.findFirst({
        where: {
          campaignId: participant.campaignId,
          id: { not: participant.id },
          contactVerifiedAt: { not: null },
          OR: [
            { whatsappSenderHash: { in: hashCandidates } },
            { normalizedPhone: matchedE164 },
          ],
        },
        select: { id: true },
      });
      if (existingVerified) {
        rejectionReason = 'phone-already-verified';
        return;
      }

      const referral = await tx.referralRecord.findUnique({
        where: {
          campaignId_referredParticipantId: {
            campaignId: participant.campaignId,
            referredParticipantId: participant.id,
          },
        },
      });
      if (referral) {
        const referrer = await tx.referralParticipant.findUnique({
          where: { id: referral.referrerParticipantId },
          select: { normalizedPhone: true, whatsappSenderHash: true },
        });
        if (
          referrer &&
          (phonesMatchStrictOrIndianLast10(matchedE164, referrer.normalizedPhone) ||
            (referrer.whatsappSenderHash && hashCandidates.includes(referrer.whatsappSenderHash)))
        ) {
          rejectionReason = 'self-referral';
          return;
        }
      }

      const claimed = await tx.referralParticipant.updateMany({
        where: {
          id: participant.id,
          whatsappVerifyCodeUsedAt: null,
          contactVerifiedAt: null,
        },
        data: {
          status: 'CONTACT_VERIFIED',
          whatsappVerifyCodeUsedAt: now,
          contactVerifiedAt: now,
          contactVerifiedMethod: 'WHATSAPP_WEBHOOK',
          whatsappWebhookMessageId: messageId.slice(0, 128),
          whatsappSenderHash: senderHash,
        },
      });
      if (claimed.count !== 1) return;
      didClaim = true;

      await logReferralStatusHistory(tx, {
        campaignId: participant.campaignId,
        participantId: participant.id,
        fromState: participant.status,
        toState: 'CONTACT_VERIFIED',
        actorType: 'WHATSAPP_WEBHOOK',
        actorId: messageId.slice(0, 128),
        note: 'Contact Verified via WhatsApp unique code webhook (not channel membership verification).',
      });

      if (
        referral &&
        !['FRAUD_REJECTED', 'ELIGIBLE', 'REWARD_APPROVED', 'REWARD_DISPATCHED', 'REWARD_DELIVERED'].includes(
          referral.state,
        )
      ) {
        await transitionReferralRecord(tx, {
          referralId: referral.id,
          toState: 'ELIGIBLE',
          actorType: 'WHATSAPP_WEBHOOK',
          actorId: messageId.slice(0, 128),
          note: 'Contact Verified via WhatsApp unique code webhook — counted immediately as eligible.',
          extraData: {
            contactVerifiedAt: referral.contactVerifiedAt ?? now,
            eligibleAt: referral.eligibleAt ?? now,
            contactVerifiedMethod: 'WHATSAPP_WEBHOOK',
            whatsappWebhookMessageId: messageId.slice(0, 128),
            whatsappSenderHash: senderHash,
          },
        });
      }
    });

    markMessageProcessed(messageId);

    if (rejectionReason === 'phone-already-verified') {
      return sendJoinFailureOnce(
        'phone-already-verified',
        buildAlreadyRegisteredWhatsappReply(dashboardUrl),
        participant.id,
      );
    }
    if (rejectionReason === 'self-referral') {
      return sendJoinFailureOnce(
        'self-referral',
        buildSelfReferralReply(dashboardUrl),
        participant.id,
      );
    }

    if (!didClaim) {
      return sendJoinFailureOnce(
        'code-already-used',
        buildUsedJoinReply(dashboardUrl, participant.fullName),
        participant.id,
      );
    }

    if (!consumePhoneReplyQuota(replyTarget)) {
      return {
        matched: true,
        kind: 'join',
        participantId: participant.id,
        repliesSent: 0,
        rateLimited: true,
      };
    }

    const displayName = formatParticipantDisplayName(participant.fullName);
    const refCode = participant.referralCodes[0]?.code ?? '';
    const referralLink = refCode
      ? `${publicAppUrl}/r/${refCode}`
      : dashboardUrl;
    const targetCount = participant.campaign.targetReferrals || 20;
    const channelBlock = participant.campaign.whatsappChannelUrl
      ? ['', '📢 *Join our WhatsApp Channel:*', participant.campaign.whatsappChannelUrl]
      : [];

    const approvalMsg = [
      '✅ *Contact Verified!*',
      '',
      `Hi *${displayName}*,`,
      `Your WhatsApp number is verified for your referral code *${code}*.`,
      ...(refCode ? [`Your personal referral code: *${refCode}*`] : []),
    ].join('\n');

    const welcomeMsg = [
      `🎉 *Welcome to ShopVault Referral Campaign, ${displayName}!*`,
      '',
      `Invite ${targetCount} genuine friends to win exciting rewards.`,
      '',
      '🔗 *Your Referral Link:*',
      referralLink,
      ...channelBlock,
      '',
      '📊 *Track your progress & JOIN code:*',
      dashboardUrl,
      '',
      '*How it works:*',
      '1. Share your referral link with friends',
      '2. Friends register with their WhatsApp number',
      '3. Friends send JOIN <CODE> from their WhatsApp',
      `4. Each Contact Verified friend counts immediately toward your ${targetCount} target!`,
    ].join('\n');

    const r1 = await sendWhatsAppText(replyTarget, approvalMsg);
    const r2 = await sendWhatsAppText(replyTarget, welcomeMsg);
    console.info('[referral-join-webhook]', {
      outcome: 'verified',
      code,
      phoneLast4: getLast10Digits(matchPhone).slice(-4) || '????',
      repliesSent: (r1.ok ? 1 : 0) + (r2.ok ? 1 : 0),
    });

    // Non-blocking progress notification to referrer (deduped + rate-limited, masked name only)
    void notifyReferrerOnContactVerified({
      campaignId: participant.campaignId,
      referredParticipantId: participant.id,
      referredFullName: participant.fullName,
      targetReferrals: targetCount,
      dashboardUrl,
    });

    return {
      matched: true,
      kind: 'join',
      participantId: participant.id,
      repliesSent: (r1.ok ? 1 : 0) + (r2.ok ? 1 : 0),
    };
  }

  // Priority 2: Order confirmation reply (OK / ACCEPTED / NO / NAHI / CANCEL)
  // ONLY triggers decline/confirm when an actual PENDING confirmation exists in DB.
  const confirmDecision = parseOrderConfirmationDecision(textBody);
  if (confirmDecision) {
    const effectivePhone = await resolveEffectiveSenderPhone();
    const confirmRes = await handleOrderConfirmationReply({
      senderPhone: effectivePhone,
      replyTo: replyTarget,
      decision: confirmDecision,
      rawText: textBody,
    });
    if (confirmRes.handled) {
      return {
        matched: true,
        kind: 'confirmation',
        reason: confirmRes.status?.toLowerCase(),
        repliesSent: confirmRes.repliesSent,
      };
    }
  }

  // Priority 3: Issue reports (seller WA alert + admin notification) & human support escalations
  const issueIntent = detectIssueOrSupportIntent(textBody);
  if (issueIntent) {
    markMessageProcessed(messageId);
    if (!consumePhoneReplyQuota(replyTarget)) {
      return { matched: false, kind: 'support', reason: 'rate-limited', repliesSent: 0, rateLimited: true };
    }
    const effectivePhone = await resolveEffectiveSenderPhone();
    if (issueIntent.isIssue) {
      const issueRes = await handleIssueReportAndSellerAlert({
        senderPhone: effectivePhone,
        replyTo: replyTarget,
        messageText: textBody,
        issueLabel: issueIntent.label,
        reqBaseUrl: params.reqBaseUrl,
      });
      return {
        matched: true,
        kind: 'support',
        reason: `issue-${issueIntent.kind}${issueRes.sellerNotified ? '-seller-alerted' : '-admin-only'}`,
        repliesSent: issueRes.buyerRepliesSent,
      };
    }
    const escRes = await handleCriticalSupportEscalation({
      senderPhone: effectivePhone,
      replyTo: replyTarget,
      messageText: textBody,
      reasonLabel: issueIntent.label,
      dashboardUrl,
    });
    return {
      matched: true,
      kind: 'support',
      reason: 'human-support-escalated',
      repliesSent: escRes.repliesSent,
    };
  }

  // Priority 3.5: Explicit INVOICE <ORDER_NO> resend command (phone-ownership verified)
  const invoiceOrderNo = parseInvoiceResendCommand(textBody);
  if (invoiceOrderNo) {
    markMessageProcessed(messageId);
    if (!consumePhoneReplyQuota(replyTarget)) {
      return { matched: false, kind: 'order', reason: 'rate-limited', repliesSent: 0, rateLimited: true };
    }
    const effectivePhone = await resolveEffectiveSenderPhone();
    const invRes = await resendInvoiceByOrderNumberForWhatsapp({
      orderNumber: invoiceOrderNo,
      senderPhone: effectivePhone,
      replyTo: replyTarget,
    });
    return {
      matched: invRes.found && invRes.authorized,
      kind: 'order',
      reason: invRes.reason,
      repliesSent: invRes.repliesSent,
    };
  }

  // Priority 4: Order status lookup by order number (strict last-10 phone privacy check)
  const orderNumber = extractOrderNumberFromText(textBody);
  if (orderNumber) {
    markMessageProcessed(messageId);
    if (!consumePhoneReplyQuota(replyTarget)) {
      return { matched: false, kind: 'order', reason: 'rate-limited', repliesSent: 0, rateLimited: true };
    }
    const effectivePhone = await resolveEffectiveSenderPhone();
    const orderRes = await lookupOrderStatusForWhatsapp({
      orderNumber,
      senderPhone: effectivePhone,
      replyTo: replyTarget,
      includeHindiHint: isHindiOrHinglishQuery(textBody),
    });
    return {
      matched: orderRes.found && orderRes.authorized,
      kind: 'order',
      reason: !orderRes.found
        ? 'order-not-found'
        : orderRes.authorized
          ? 'order-status-sent'
          : 'order-phone-mismatch',
      repliesSent: orderRes.repliesSent,
    };
  }

  // Priority 4.2: No-ID / Hindi order list query ("mera order", "order status", "track my order", etc.)
  if (isNoIdOrderListQuery(textBody)) {
    markMessageProcessed(messageId);
    if (!consumePhoneReplyQuota(replyTarget)) {
      return { matched: false, kind: 'order', reason: 'rate-limited', repliesSent: 0, rateLimited: true };
    }
    const effectivePhone = await resolveEffectiveSenderPhone();
    const listRes = await lookupLatestOrdersByPhoneForWhatsapp({
      senderPhone: effectivePhone,
      replyTo: replyTarget,
      includeHindiHint: isHindiOrHinglishQuery(textBody),
    });
    return {
      matched: listRes.count > 0,
      kind: 'order',
      reason: listRes.count > 0 ? 'order-list-sent' : 'order-list-empty',
      repliesSent: listRes.repliesSent,
    };
  }

  // Priority 4.5: WhatsApp is NOT an order-placement channel -> redirect to ShopVault website
  if (isOrderPlacementIntent(textBody)) {
    markMessageProcessed(messageId);
    if (!consumePhoneReplyQuota(replyTarget)) {
      return { matched: false, kind: 'product', reason: 'rate-limited', repliesSent: 0, rateLimited: true };
    }
    const webRes = await sendWhatsAppText(
      replyTarget,
      buildWebsiteOrderOnlyReply(publicAppUrl),
    );
    return {
      matched: true,
      kind: 'product',
      reason: 'website-order-only',
      repliesSent: webRes.ok ? 1 : 0,
    };
  }

  // Priority 5: BUY / PRODUCT / productCode (SV-XXXXXX) / ASIN / Amazon product link lookup
  if (parseProductInquiry(textBody)) {
    markMessageProcessed(messageId);
    if (!consumePhoneReplyQuota(replyTarget)) {
      return {
        matched: false,
        kind: 'product',
        reason: 'rate-limited',
        repliesSent: 0,
        rateLimited: true,
      };
    }
    const productRes = await handleProductInquiry({
      fromPhone: replyTarget,
      textBody,
      reqBaseUrl: params.reqBaseUrl,
    });
    return {
      matched: productRes.matchCount > 0,
      kind: 'product',
      reason: productRes.matchCount === 0 ? 'product-not-found' : undefined,
      repliesSent: productRes.repliesSent,
    };
  }

  // Priority 5.5: Explicit greeting / help menu (persisted rate limit: max once per 30 min per phone)
  if (isGreetingOrHelpMessage(textBody)) {
    const withinHelpCooldown =
      chatState.lastHelpMenuAt > 0 && Date.now() - chatState.lastHelpMenuAt < HELP_MENU_COOLDOWN_MS;
    if (withinHelpCooldown || !canSendFullHelpMenuNow(senderKey)) {
      return {
        matched: false,
        kind: 'help',
        reason: 'help-menu-rate-limited',
        repliesSent: 0,
      };
    }
    if (!consumePhoneReplyQuota(replyTarget)) {
      return {
        matched: false,
        kind: 'help',
        reason: 'rate-limited',
        repliesSent: 0,
        rateLimited: true,
      };
    }
    const helpRes = await sendDeduplicatedWhatsappText(
      replyTarget,
      buildHelpMenuReply(dashboardUrl, publicAppUrl),
      senderKey,
    );
    if (helpRes.ok) {
      await persistHelpMenuSent(senderKey);
    }
    return {
      matched: true,
      kind: 'help',
      reason: helpRes.suppressed ? 'help-menu-suppressed' : 'help-menu-sent',
      repliesSent: helpRes.ok && !helpRes.suppressed ? 1 : 0,
    };
  }

  // Priority 5.6: Casual short Hindi/Hinglish messages ("Hm", "Nahi", "Lenge phir", etc.)
  // SILENT IGNORE — never spam help menus, short acks, or false declines.
  const casualMatch = matchCasualConversationReply(textBody);
  if (casualMatch) {
    return {
      matched: false,
      kind: 'ignored',
      reason: `silent-${casualMatch.kind}`,
      repliesSent: 0,
    };
  }

  // Priority 6: Unrecognized messages — silent ignore unless AI provider returns a genuine answer.
  // Never fall back to the static help menu or spam replies.
  const aiConfigured = Boolean(
    process.env.AI_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim() ||
      process.env.GEMINI_API_KEY?.trim(),
  );
  if (!aiConfigured) {
    return { matched: false, kind: 'ignored', reason: 'silent-unrecognized', repliesSent: 0 };
  }
  if (!shouldSendCooldownReply(replyTarget, 'ai', AI_REPLY_COOLDOWN_MS)) {
    return { matched: false, kind: 'ignored', reason: 'ai-cooldown', repliesSent: 0 };
  }
  if (!consumePhoneReplyQuota(replyTarget)) {
    return { matched: false, kind: 'ignored', reason: 'rate-limited', repliesSent: 0, rateLimited: true };
  }
  const aiRes = await generateWhatsappAiReply({
    userText: textBody,
    dashboardUrl,
    browseUrl: publicAppUrl,
    recentTurns: getRecentConversationTurns(senderKey).slice(0, -1),
    suppressFullHelpFallback: !isFirstMessage,
  });
  if (aiRes.needsEscalation) {
    const escRes = await handleCriticalSupportEscalation({
      senderPhone: fromPhone,
      replyTo: replyTarget,
      messageText: textBody,
      reasonLabel: 'AI Escalated Query',
      dashboardUrl,
    });
    return {
      matched: true,
      kind: 'support',
      reason: `ai-escalated-${aiRes.provider}`,
      repliesSent: escRes.repliesSent,
    };
  }
  if (!aiRes.ok) {
    return {
      matched: false,
      kind: 'ignored',
      reason: `silent-ai-${aiRes.reason ?? 'unavailable'}`,
      repliesSent: 0,
    };
  }
  const sendRes = await sendDeduplicatedWhatsappText(
    replyTarget,
    aiRes.reply,
    senderKey,
  );
  return {
    matched: true,
    kind: 'ai',
    reason: sendRes.suppressed ? 'ai-duplicate-suppressed' : `ai-${aiRes.provider}`,
    repliesSent: sendRes.ok && !sendRes.suppressed ? 1 : 0,
  };
}

/**
 * Manual admin Contact Verification fallback when WhatsApp webhook isn't configured yet.
 * Requires mandatory note and writes immutable admin audit log.
 */
export async function manualVerifyParticipantContact(params: {
  participantId: string;
  adminUserId: string;
  adminEmail?: string | null;
  note: string;
}) {
  const cleanNote = params.note.trim();
  if (cleanNote.length < 3) {
    const err = new Error('Admin verification note is required (min 3 characters).');
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const result = await prisma.$transaction(async (tx) => {
    const participant = await tx.referralParticipant.findUnique({
      where: { id: params.participantId },
      include: { campaign: { select: { retentionDays: true, targetReferrals: true } } },
    });
    if (!participant) {
      const err = new Error('Participant not found.');
      (err as Error & { status?: number }).status = 404;
      throw err;
    }

    const now = new Date();
    const matchedE164 = normalizePhone(participant.normalizedPhone) || participant.normalizedPhone;
    const senderHash = hmacSha256(matchedE164, 'wa-sender');
    const legacySenderHash = hmacSha256(getLast10Digits(matchedE164), 'wa-sender');
    const hashCandidates =
      senderHash === legacySenderHash ? [senderHash] : [senderHash, legacySenderHash];

    const existingVerified = await tx.referralParticipant.findFirst({
      where: {
        campaignId: participant.campaignId,
        id: { not: participant.id },
        contactVerifiedAt: { not: null },
        OR: [
          { whatsappSenderHash: { in: hashCandidates } },
          { normalizedPhone: matchedE164 },
        ],
      },
      select: { id: true },
    });
    if (existingVerified) {
      const err = new Error('This WhatsApp number is already verified for another referral account in this campaign.');
      (err as Error & { status?: number }).status = 409;
      throw err;
    }

    const referral = await tx.referralRecord.findUnique({
      where: {
        campaignId_referredParticipantId: {
          campaignId: participant.campaignId,
          referredParticipantId: participant.id,
        },
      },
    });
    if (referral) {
      const referrer = await tx.referralParticipant.findUnique({
        where: { id: referral.referrerParticipantId },
        select: { normalizedPhone: true, whatsappSenderHash: true },
      });
      if (
        referrer &&
        (phonesMatchStrictOrIndianLast10(matchedE164, referrer.normalizedPhone) ||
          (referrer.whatsappSenderHash && hashCandidates.includes(referrer.whatsappSenderHash)))
      ) {
        const err = new Error('Self-referral is not allowed: referrer and referred WhatsApp numbers match.');
        (err as Error & { status?: number }).status = 409;
        throw err;
      }
    }

    await tx.referralParticipant.update({
      where: { id: participant.id },
      data: {
        status: 'CONTACT_VERIFIED',
        whatsappVerifyCodeUsedAt: participant.whatsappVerifyCodeUsedAt ?? now,
        contactVerifiedAt: participant.contactVerifiedAt ?? now,
        contactVerifiedMethod: 'ADMIN_MANUAL',
        whatsappSenderHash: participant.whatsappSenderHash ?? senderHash,
      },
    });

    await logReferralStatusHistory(tx, {
      campaignId: participant.campaignId,
      participantId: participant.id,
      fromState: participant.status,
      toState: 'CONTACT_VERIFIED',
      actorType: 'ADMIN',
      actorId: params.adminUserId,
      note: `Admin manual Contact Verified: ${cleanNote}`,
    });
    if (
      referral &&
      !['FRAUD_REJECTED', 'ELIGIBLE', 'REWARD_APPROVED', 'REWARD_DISPATCHED', 'REWARD_DELIVERED'].includes(
        referral.state,
      )
    ) {
      await transitionReferralRecord(tx, {
        referralId: referral.id,
        toState: 'ELIGIBLE',
        actorType: 'ADMIN',
        actorId: params.adminUserId,
        note: `Admin manual Contact Verified — counted immediately as eligible: ${cleanNote}`,
        extraData: {
          contactVerifiedAt: referral.contactVerifiedAt ?? now,
          eligibleAt: referral.eligibleAt ?? now,
          contactVerifiedMethod: 'ADMIN_MANUAL',
        },
      });
    }

    await logReferralAdminAudit(tx, {
      campaignId: participant.campaignId,
      adminUserId: params.adminUserId,
      adminEmail: params.adminEmail,
      action: 'CONTACT_VERIFY_MANUAL',
      entityType: 'ReferralParticipant',
      entityId: participant.id,
      summary: `Marked Contact Verified manually for ${participant.fullName}. Note: ${cleanNote}`,
    });

    return {
      ok: true,
      participantId: participant.id,
      contactVerifiedAt: now.toISOString(),
      campaignId: participant.campaignId,
      fullName: participant.fullName,
      targetReferrals: participant.campaign.targetReferrals || 20,
    };
  });

  const dashboardUrl = `${getPublicAppUrl()}/referral/dashboard`;
  void notifyReferrerOnContactVerified({
    campaignId: result.campaignId,
    referredParticipantId: result.participantId,
    referredFullName: result.fullName,
    targetReferrals: result.targetReferrals,
    dashboardUrl,
  });

  return {
    ok: result.ok,
    participantId: result.participantId,
    contactVerifiedAt: result.contactVerifiedAt,
  };
}
