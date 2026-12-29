import { sendEmailOtp } from '../../utils/mailer';

export type ReferralOtpChannel =
  | 'EMAIL_RESEND'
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

const isProd = () => process.env.NODE_ENV === 'production';

const isDevMockAllowed = () =>
  !isProd() && String(process.env.REFERRAL_ALLOW_DEV_OTP ?? '').trim().toLowerCase() === 'true';

const emailResendProvider: ReferralOtpProvider = {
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

function getConfiguredSmsProviderName(): 'FAST2SMS' | 'MSG91' | 'TWILIO' | 'AWS_SNS' | null {
  const chosen = String(process.env.REFERRAL_SMS_PROVIDER ?? '')
    .trim()
    .toUpperCase();
  if (chosen === 'FAST2SMS' && process.env.FAST2SMS_API_KEY?.trim()) return 'FAST2SMS';
  if (chosen === 'MSG91' && process.env.MSG91_AUTH_KEY?.trim() && process.env.MSG91_TEMPLATE_ID?.trim()) return 'MSG91';
  if (
    chosen === 'TWILIO' &&
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
    process.env.TWILIO_AUTH_TOKEN?.trim() &&
    process.env.TWILIO_FROM_NUMBER?.trim()
  ) {
    return 'TWILIO';
  }
  if (chosen === 'AWS_SNS' && process.env.AWS_SNS_REGION?.trim()) return 'AWS_SNS';
  return null;
}

const smsAdapterNotWiredError = (provider: string) =>
  new Error(
    `SMS provider "${provider}" credentials detected, or provider is not wired in this build yet. Configure the SMS adapter or supply an email address for Resend OTP.`,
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
    // Never fake SMS delivery without a verified real gateway response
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
  if (emailOk) availableChannels.push('EMAIL_RESEND');
  if (smsName === 'FAST2SMS') availableChannels.push('SMS_FAST2SMS');
  if (smsName === 'MSG91') availableChannels.push('SMS_MSG91');
  if (smsName === 'TWILIO') availableChannels.push('SMS_TWILIO');
  if (smsName === 'AWS_SNS') availableChannels.push('SMS_AWS_SNS');
  if (devOk) availableChannels.push('DEV_MOCK');

  return {
    emailResendConfigured: emailOk,
    smsProviderConfigured: Boolean(smsName),
    configuredSmsProvider: smsName,
    devMockAllowed: devOk,
    availableChannels,
  };
}

export function selectReferralOtpProvider(params: {
  email?: string | null;
  preferSms?: boolean;
}): ReferralOtpProvider {
  const hasEmail = Boolean(params.email && params.email.trim());
  const configuredSms = SMS_PROVIDERS.find((p) => p.isConfigured());

  if (params.preferSms && configuredSms) {
    return configuredSms;
  }
  if (hasEmail && emailResendProvider.isConfigured()) {
    return emailResendProvider;
  }
  if (configuredSms) {
    return configuredSms;
  }
  if (isDevMockAllowed()) {
    return devMockProvider;
  }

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
