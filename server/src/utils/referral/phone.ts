/**
 * Phone normalization & masking utilities for India (+91) & general E.164 inputs.
 * Uniqueness is enforced on normalizedPhone per campaign.
 */

export function normalizePhone(raw: string | null | undefined): string | null {
  const input = String(raw ?? '').trim();
  if (!input) return null;

  const hasPlus = input.startsWith('+');
  const digits = input.replace(/\D/g, '');
  if (!digits) return null;

  // Standard Indian 10-digit mobile number (starts with 6-9)
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91${digits}`;
  }
  // Indian number with leading 0 (11 digits)
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  // Indian number with 91 prefix (12 digits)
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return `+${digits}`;
  }
  // General E.164 fallback (8 to 15 digits)
  if ((hasPlus || digits.length >= 11) && digits.length >= 8 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

export function getLast10Digits(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function isIndianNormalizedPhone(raw: string | null | undefined): boolean {
  const norm = normalizePhone(raw);
  return Boolean(norm && /^\+91[6-9]\d{9}$/.test(norm));
}

/**
 * Matches last 10 digits ONLY when both numbers normalize to Indian (+91) numbers;
 * for international numbers (e.g. +63...), requires an exact full E.164 match.
 */
export function phonesMatchStrictOrIndianLast10(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const normA = normalizePhone(a);
  const normB = normalizePhone(b);
  if (!normA || !normB) {
    return false;
  }
  if (isIndianNormalizedPhone(normA) && isIndianNormalizedPhone(normB)) {
    return getLast10Digits(normA) === getLast10Digits(normB);
  }
  return normA === normB;
}

export function phonesMatchByLast10(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const la = getLast10Digits(a);
  const lb = getLast10Digits(b);
  return la.length === 10 && la === lb;
}

export function getPhoneLast4(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  return digits.slice(-4);
}

export function maskPhone(normalizedPhone: string): string {
  const last4 = getPhoneLast4(normalizedPhone);
  return `••••••${last4}`;
}

export function maskParticipantName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Participant';
  const first = parts[0];
  const maskedFirst =
    first.length <= 2 ? `${first[0] ?? '*'}*` : `${first.slice(0, 2)}${'*'.repeat(Math.min(4, first.length - 2))}`;
  if (parts.length === 1) return maskedFirst;
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() ?? '';
  return lastInitial ? `${maskedFirst} ${lastInitial}.` : maskedFirst;
}

export function maskEmail(email: string | null | undefined): string | null {
  const clean = String(email ?? '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return null;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  if (!domain) return null;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}
