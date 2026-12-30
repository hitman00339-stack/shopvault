import crypto from 'crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomChars(length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

/**
 * Generates a readable unique referral code such as SHIV8K29.
 */
export function generateReferralCode(fullName: string): string {
  const prefixRaw = fullName
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
  const prefix = prefixRaw.padEnd(4, 'X');
  return `${prefix}${randomChars(4)}`;
}

/**
 * Generates a short human-typeable WhatsApp verification code such as QTR-82941.
 */
export function generateWhatsappVerifyCode(): string {
  const letters = randomChars(3).replace(/[0-9]/g, 'X');
  const digits = String(crypto.randomInt(10000, 100000));
  return `${letters}-${digits}`;
}

export function extractJoinCodeFromMessage(text: string | null | undefined): string | null {
  const raw = String(text ?? '').trim().toUpperCase();
  if (!raw) return null;
  const joinMatch = raw.match(/\bJOIN[\s:,-]+([A-Z]{3}-\d{5})\b/);
  if (joinMatch?.[1]) return joinMatch[1];
  const bareMatch = raw.match(/\b([A-Z]{3}-\d{5})\b/);
  return bareMatch?.[1] ?? null;
}

export function buildWhatsappClickToChatUrl(
  verifyNumber: string | null | undefined,
  code: string | null | undefined,
): string | null {
  const digits = String(verifyNumber ?? '').replace(/\D/g, '');
  const cleanCode = String(code ?? '').trim().toUpperCase();
  if (!digits || !cleanCode) return null;
  const message = `JOIN ${cleanCode}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
