import { sendEmailOtp } from '../../utils/mailer';
import { getLast10Digits } from '../../utils/referral/phone';

export type ReferralOtpChannel =
  | 'EMAIL_RESEND'
  | 'SMS_BULKBLASTER'
  | 'SMS_FAST2SMS'
  | 'SMS_MSG91'
  | 'SMS_TWILIO'
  | 'SMS_AWS_SNS'
  | 'DEV_MOCK';

export interface ReferralOtpSendResult {
  channel: ReferralOtpChannel;
  delivered: boolean;
  devCode?: string;
}

export interface ReferralOtpProviderStatus {
  emailResendConfigured: boolean;
  smsProviderConfigured: boolean;
  configuredSmsProvider: string | null;
  otpChannelsOrder: string[];
  devMockAllowed: boolean;
  availableChannels: ReferralOtpChannel[];
}

export interface ReferralOtpProvider {
  channel: ReferralOtpChannel;
  isConfigured: () => boolean;
  sendOtp: (params: {
    normalizedPhone: string;
    email?: string | null;
    otp: string;
  }) => Promise<ReferralOtpSendResult>;
}

const DEFAULT_BULKBLASTER_BASE_URL =
  'https://bulkblaster-india-sms-lc-290441563653.asia-south1.run.app';
const SMS_TIMEOUT_MS = 7000;

const isProd = () => process.env.NODE_ENV === 'production';

const isDevMockAllowed = () =>
  !isProd() &&
  String(process.env.REFERRAL_ALLOW_DEV_OTP ?? '')
    .trim()
    .toLowerCase() === 'true';

function getBulkBlasterBaseUrl(): string {
  const raw =
    process.env.BULKBLASTER_SMS_BASE_URL?.trim() ||
    DEFAULT_BULKBLASTER_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export function normalizeIndianPhone10(raw: string): string {
  const last10 = getLast10Digits(raw);
  if (!/^[6-9]\d{9}$/.test(last10)) {
    const err = new Error(
      'Enter a valid 10-digit Indian mobile number for SMS OTP.',
    );
    (err as Error & { status?: number }).status = 400;
    throw err;
  }
  return last10;
}

function getOtpChannelsPreference(): Array<'sms' | 'email'> {
  const raw = String(process.env.REFERRAL_OTP_CHANNELS ?? 'sms,email')
    .trim()
    .toLowerCase();
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter((p): p is 'sms' | 'email' => p === 'sms' || p === 'email');
  return parts.length > 0 ? Array.from(new Set(parts)) : ['sms', 'email'];
}

export const emailResendProvider: ReferralOtpProvider = {
  channel: 'EMAIL_RESEND',
  isConfigured: () => Boolean(process.env.RESEND_API_KEY?.trim()),
  async sendOtp({ email, otp }) {
    const target = (email ?? '').trim().toLowerCase();
    if (!target) {
      throw new Error('Email address is required to deliver OTP via Resend.');
    }
    await sendEmailOtp(target, otp, 'signup');
    return { channel: 'EMAIL_RESEND', delivered: true };
  },
};

export const bulkBlasterSmsProvider: ReferralOtpProvider = {
  channel: 'SMS_BULKBLASTER',
  isConfigured: () => {
    const selected = String(process.env.REFERRAL_SMS_PROVIDER ?? '')
      .trim()
      .toLowerCase();
    return (
      selected === 'bulkblaster' &&
      Boolean(process.env.BULKBLASTER_SMS_API_KEY?.trim())
    );
  },
  async sendOtp({ normalizedPhone, otp }) {
    const apiKey = process.env.BULKBLASTER_SMS_API_KEY?.trim();
    if (!apiKey) {
      const err = new Error(
        'Bulk Blaster SMS API key is not configured on this server.',
      );
      (err as Error & { status?: number }).status = 503;
      throw err;
    }

    const phone10 = normalizeIndianPhone10(normalizedPhone);
    const message = `Your ShopVault verification code is ${otp}. Valid for 10 minutes. Do not share this code with anyone.`;
    const url = `${getBulkBlasterBaseUrl()}/send-sms`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SMS_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        // Never log apiKey or otp
        body: JSON.stringify({
          apiKey,
          phone: phone10,
          message,
        }),
      });

      const text = await res.text();
      let payload: { success?: unknown; error?: unknown; message?: unknown } | null =
        null;
      if (text) {
        try {
          payload = JSON.parse(text) as {
            success?: unknown;
            error?: unknown;
            message?: unknown;
          };
        } catch {
          payload = null;
        }
      }

      if (!res.ok || !payload || payload.success !== true) {
        const err = new Error(
          typeof payload?.error === 'string' && payload.error.trim()
            ? payload.error.trim()
            : `SMS delivery failed (HTTP ${res.status}).`,
        );
        (err as Error & { status?: number }).status = 502;
        throw err;
      }

      return { channel: 'SMS_BULKBLASTER', delivered: true };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        const timeoutErr = new Error(
          'SMS gateway timed out. Please try again or use email OTP.',
        );
        (timeoutErr as Error & { status?: number }).status = 504;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },
};

/**
 * Admin-only helper to inspect Bulk Blaster SMS wallet balance.
 * Never returns or logs BULKBLASTER_SMS_API_KEY.
 */
export async function getBulkBlasterBalance(): Promise<{
  ok: boolean;
  data?: unknown;
  error?: string;
}> {
  const apiKey = process.env.BULKBLASTER_SMS_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: 'BULKBLASTER_SMS_API_KEY is not configured.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SMS_TIMEOUT_MS);
  try {
    const res = await fetch(`${getBulkBlasterBaseUrl()}/account-balance`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });
    const text = await res.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!res.ok) {
      return { ok: false, error: `Balance check failed (HTTP ${res.status}).` };
    }
    return { ok: true, data: payload };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Balance check timed out.'
          : 'Unable to reach SMS gateway.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function getConfiguredSmsProviderName():
  | 'BULKBLASTER'
  | 'FAST2SMS'
  | 'MSG91'
  | 'TWILIO'
  | 'AWS_SNS'
  | null {
  const chosen = String(process.env.REFERRAL_SMS_PROVIDER ?? '')
    .trim()
    .toLowerCase();
  if (chosen === 'bulkblaster' && process.env.BULKBLASTER_SMS_API_KEY?.trim()) {
    return 'BULKBLASTER';
  }
  if (chosen === 'fast2sms' && process.env.FAST2SMS_API_KEY?.trim()) {
    return 'FAST2SMS';
  }
  if (
    chosen === 'msg91' &&
    process.env.MSG91_AUTH_KEY?.trim() &&
    process.env.MSG91_TEMPLATE_ID?.trim()
  ) {
    return 'MSG91';
  }
  if (
    chosen === 'twilio' &&
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
    process.env.TWILIO_AUTH_TOKEN?.trim() &&
    process.env.TWILIO_FROM_NUMBER?.trim()
  ) {
    return 'TWILIO';
  }
  if (chosen === 'aws_sns' && process.env.AWS_SNS_REGION?.trim()) {
    return 'AWS_SNS';
  }
  return null;
}

const smsAdapterNotWiredError = (provider: string) =>
  new Error(
    `SMS provider "${provider}" is not wired in this build yet. Configure bulkblaster or supply an email address for Resend OTP.`,
  );

const smsPlaceholderProvider = (
  channel: Extract<
    ReferralOtpChannel,
    'SMS_FAST2SMS' | 'SMS_MSG91' | 'SMS_TWILIO' | 'SMS_AWS_SNS'
  >,
  name: string,
): ReferralOtpProvider => ({
  channel,
  isConfigured: () => getConfiguredSmsProviderName() === name,
  async sendOtp() {
    throw smsAdapterNotWiredError(name);
  },
});

const devMockProvider: ReferralOtpProvider = {
  channel: 'DEV_MOCK',
  isConfigured: isDevMockAllowed,
  async sendOtp({ otp }) {
    if (!isDevMockAllowed()) {
      throw new Error('DEV_MOCK OTP provider is strictly disabled.');
    }
    return { channel: 'DEV_MOCK', delivered: true, devCode: otp };
  },
};

const SMS_PROVIDERS: ReferralOtpProvider[] = [
  bulkBlasterSmsProvider,
  smsPlaceholderProvider('SMS_FAST2SMS', 'FAST2SMS'),
  smsPlaceholderProvider('SMS_MSG91', 'MSG91'),
  smsPlaceholderProvider('SMS_TWILIO', 'TWILIO'),
  smsPlaceholderProvider('SMS_AWS_SNS', 'AWS_SNS'),
];

export function getOtpProviderStatus(): ReferralOtpProviderStatus {
  const emailOk = emailResendProvider.isConfigured();
  const smsName = getConfiguredSmsProviderName();
  const devOk = isDevMockAllowed();
  const availableChannels: ReferralOtpChannel[] = [];
  if (smsName === 'BULKBLASTER') availableChannels.push('SMS_BULKBLASTER');
  if (smsName === 'FAST2SMS') availableChannels.push('SMS_FAST2SMS');
  if (smsName === 'MSG91') availableChannels.push('SMS_MSG91');
  if (smsName === 'TWILIO') availableChannels.push('SMS_TWILIO');
  if (smsName === 'AWS_SNS') availableChannels.push('SMS_AWS_SNS');
  if (emailOk) availableChannels.push('EMAIL_RESEND');
  if (devOk) availableChannels.push('DEV_MOCK');

  return {
    emailResendConfigured: emailOk,
    smsProviderConfigured: Boolean(smsName),
    configuredSmsProvider: smsName,
    otpChannelsOrder: getOtpChannelsPreference(),
    devMockAllowed: devOk,
    availableChannels,
  };
}

/**
 * Returns ordered candidate OTP providers (primary first, fallback second).
 * REFERRAL_SMS_PROVIDER=bulkblaster is always selected first when configured;
 * Resend email OTP acts as fallback when an email address is provided.
 */
export function selectReferralOtpProviders(params: {
  email?: string | null;
  preferSms?: boolean;
}): ReferralOtpProvider[] {
  const hasEmail = Boolean(params.email && params.email.trim());
  const configuredSms = SMS_PROVIDERS.find((p) => p.isConfigured()) ?? null;
  const emailReady = hasEmail && emailResendProvider.isConfigured();
  const order = getOtpChannelsPreference();
  const candidates: ReferralOtpProvider[] = [];

  if (configuredSms && configuredSms.channel === 'SMS_BULKBLASTER') {
    candidates.push(configuredSms);
    if (emailReady) candidates.push(emailResendProvider);
    return candidates;
  }

  for (const ch of order) {
    if (ch === 'sms' && configuredSms && !candidates.includes(configuredSms)) {
      candidates.push(configuredSms);
    }
    if (ch === 'email' && emailReady && !candidates.includes(emailResendProvider)) {
      candidates.push(emailResendProvider);
    }
  }

  if (candidates.length > 0) return candidates;
  if (isDevMockAllowed()) return [devMockProvider];

  if (!hasEmail) {
    const err = new Error(
      'SMS OTP gateway is not configured yet on this server. Please enter an email address to receive your verification code via Resend.',
    );
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const err = new Error('OTP delivery provider is not configured on this server.');
  (err as Error & { status?: number }).status = 503;
  throw err;
}

export function selectReferralOtpProvider(params: {
  email?: string | null;
  preferSms?: boolean;
}): ReferralOtpProvider {
  return selectReferralOtpProviders(params)[0];
}
