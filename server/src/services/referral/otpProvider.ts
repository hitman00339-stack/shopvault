import { getLast10Digits } from '../../utils/referral/phone';

export type ReferralOtpChannel =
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
    otp: string;
  }) => Promise<ReferralOtpSendResult>;
}

const DEFAULT_BULKBLASTER_BASE_URL =
  'https://bulkblaster-india-sms-lc-290441563653.asia-south1.run.app';
const SMS_TIMEOUT_MS = 7000;
const FRIENDLY_SMS_ERROR = 'Unable to send SMS OTP right now. Please try again.';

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
      const err = new Error(FRIENDLY_SMS_ERROR);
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
      let payload: { success?: unknown } | null = null;
      if (text) {
        try {
          payload = JSON.parse(text) as { success?: unknown };
        } catch {
          payload = null;
        }
      }

      if (!res.ok || !payload || payload.success !== true) {
        const err = new Error(FRIENDLY_SMS_ERROR);
        (err as Error & { status?: number }).status = 502;
        throw err;
      }

      return { channel: 'SMS_BULKBLASTER', delivered: true };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        const timeoutErr = new Error(FRIENDLY_SMS_ERROR);
        (timeoutErr as Error & { status?: number }).status = 504;
        throw timeoutErr;
      }
      if (err && typeof err === 'object' && 'status' in err) {
        throw err;
      }
      const wrapped = new Error(FRIENDLY_SMS_ERROR);
      (wrapped as Error & { status?: number }).status = 502;
      throw wrapped;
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
    const err = new Error(FRIENDLY_SMS_ERROR);
    (err as Error & { status?: number }).status = 503;
    throw err;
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
  const smsName = getConfiguredSmsProviderName();
  const devOk = isDevMockAllowed();
  const availableChannels: ReferralOtpChannel[] = [];
  if (smsName === 'BULKBLASTER') availableChannels.push('SMS_BULKBLASTER');
  if (smsName === 'FAST2SMS') availableChannels.push('SMS_FAST2SMS');
  if (smsName === 'MSG91') availableChannels.push('SMS_MSG91');
  if (smsName === 'TWILIO') availableChannels.push('SMS_TWILIO');
  if (smsName === 'AWS_SNS') availableChannels.push('SMS_AWS_SNS');
  if (devOk) availableChannels.push('DEV_MOCK');

  return {
    emailResendConfigured: false,
    smsProviderConfigured: Boolean(smsName),
    configuredSmsProvider: smsName,
    otpChannelsOrder: ['sms'],
    devMockAllowed: devOk,
    availableChannels,
  };
}

/**
 * Referral flow is strictly SMS-only (no Resend email fallback even if RESEND_API_KEY exists).
 * Dev mock is allowed strictly when NODE_ENV !== 'production' && REFERRAL_ALLOW_DEV_OTP === 'true'.
 */
export function selectReferralOtpProviders(): ReferralOtpProvider[] {
  const configuredSms = SMS_PROVIDERS.find((p) => p.isConfigured()) ?? null;
  if (configuredSms) {
    return [configuredSms];
  }
  if (isDevMockAllowed()) {
    return [devMockProvider];
  }

  const err = new Error(FRIENDLY_SMS_ERROR);
  (err as Error & { status?: number }).status = 503;
  throw err;
}

export function selectReferralOtpProvider(): ReferralOtpProvider {
  return selectReferralOtpProviders()[0];
}
