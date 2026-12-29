import crypto from 'crypto';
import jwt from 'jsonwebtoken';

function getSigningSecret(): string {
  const dedicated = process.env.REFERRAL_SIGNING_SECRET?.trim();
  if (dedicated) return dedicated;
  const jwtSecret = process.env.JWT_SECRET?.trim();
  if (jwtSecret) return `${jwtSecret}:referral-v1`;
  // Dev-only ephemeral fallback; never hardcode a shared production secret
  if (process.env.NODE_ENV === 'production') {
    throw new Error('REFERRAL_SIGNING_SECRET or JWT_SECRET must be set.');
  }
  return ephemeralDevSecret;
}

const ephemeralDevSecret = crypto.randomBytes(32).toString('hex');

function getHashSalt(): string {
  const dedicated = process.env.REFERRAL_HASH_SALT?.trim();
  if (dedicated) return dedicated;
  return getSigningSecret();
}

export function hmacSha256(value: string, namespace = 'default'): string {
  return crypto
    .createHmac('sha256', getHashSalt())
    .update(`${namespace}:${value}`)
    .digest('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

export interface AttributionTokenPayload {
  jti: string;
  cid: string;
  rcid: string;
  code: string;
  rpid: string;
  purpose: 'referral-attribution';
}

export function signAttributionToken(
  payload: Omit<AttributionTokenPayload, 'purpose'>,
  expiresInSeconds = 7 * 24 * 60 * 60,
): string {
  return jwt.sign(
    { ...payload, purpose: 'referral-attribution' },
    getSigningSecret(),
    { expiresIn: expiresInSeconds },
  );
}

export function verifyAttributionToken(
  token: string,
): AttributionTokenPayload | null {
  try {
    const decoded = jwt.verify(
      token.trim(),
      getSigningSecret(),
    ) as Partial<AttributionTokenPayload>;
    if (
      decoded.purpose !== 'referral-attribution' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.cid !== 'string' ||
      typeof decoded.rcid !== 'string' ||
      typeof decoded.code !== 'string' ||
      typeof decoded.rpid !== 'string'
    ) {
      return null;
    }
    return decoded as AttributionTokenPayload;
  } catch {
    return null;
  }
}

export function generateSixDigitOtp(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

export function hashOtpCode(
  campaignId: string,
  normalizedPhone: string,
  otp: string,
): string {
  return hmacSha256(`${campaignId}:${normalizedPhone}:${otp.trim()}`, 'otp');
}

export function hashIp(ip: string): string {
  return hmacSha256(ip.trim().toLowerCase(), 'ip');
}

export function hashDeviceSignal(rawSignal: string): string {
  return hmacSha256(rawSignal.trim(), 'device');
}

export function hashDestination(dest: string): string {
  return hmacSha256(dest.trim().toLowerCase(), 'dest');
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const provided = signatureHeader.slice(7).trim();
  const expected = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');
  return timingSafeEqualHex(provided, expected);
}
