import { buildOtpHindiMessage, triggerHindiVoiceCall } from './voiceCall';

interface OmniDimensionClient {
  calls: {
    dispatch(body: {
      agent_id: number;
      to_number: string;
      call_context?: Record<string, unknown>;
    }): Promise<unknown>;
  };
}

interface OmniDimensionConstructor {
  new (options: { apiKey: string }): OmniDimensionClient;
}

interface OmniDimensionModule {
  default?: OmniDimensionConstructor;
  OmniDimension?: OmniDimensionConstructor;
}

// Keep TypeScript's CommonJS output from rewriting `import()` into `require()`
// for ESM-only packages like `@omnidim-ai/sdk`.
const dynamicImport = new Function(
  'specifier',
  'return import(specifier)',
) as <T>(specifier: string) => Promise<T>;

let omniClient: OmniDimensionClient | null = null;

async function getOmniDimClient(): Promise<OmniDimensionClient> {
  if (!omniClient) {
    const apiKey = process.env.OMNIDIM_API_KEY;
    if (!apiKey) {
      throw new Error('OMNIDIM_API_KEY is not configured in environment.');
    }
    const mod = await dynamicImport<OmniDimensionModule>('@omnidim-ai/sdk');
    const OmniDimension = mod.default ?? mod.OmniDimension;
    if (!OmniDimension) {
      throw new Error('OmniDimension constructor was not exported by SDK.');
    }
    omniClient = new OmniDimension({ apiKey });
  }
  return omniClient;
}

function normalizePhoneForVoice(phoneNumber: string): string {
  const trimmed = phoneNumber.trim();
  if (trimmed.startsWith('+')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  return `+${digits}`;
}

export async function dispatchVoiceCall(
  phoneNumber: string,
  callContext: Record<string, unknown>,
  label: string,
): Promise<void> {
  if (
    String(process.env.DISABLE_OMNIDIM_VOICE ?? '').trim().toLowerCase() === 'true' ||
    !process.env.OMNIDIM_API_KEY?.trim()
  ) {
    const err = new Error('OmniDimension voice call skipped (disabled/no balance)');
    (err as Error & { status?: number; code?: string }).status = 503;
    (err as Error & { status?: number; code?: string }).code = 'OMNIDIM_DISABLED';
    throw err;
  }

  try {
    const client = await getOmniDimClient();
    const formattedNumber = normalizePhoneForVoice(phoneNumber);
    const rawAgentId = process.env.OMNIDIM_AGENT_ID;
    const agentId = rawAgentId ? Number(rawAgentId) : NaN;

    if (!rawAgentId || !Number.isFinite(agentId) || agentId <= 0) {
      throw new Error('OMNIDIM_AGENT_ID is not configured with a valid agent ID.');
    }

    const messageText =
      typeof callContext.message === 'string' && callContext.message.trim()
        ? callContext.message.trim()
        : typeof callContext.message_context === 'string'
          ? callContext.message_context.trim()
          : '';

    const normalizedContext: Record<string, unknown> = {
      ...callContext,
      ...(messageText ? { message: messageText } : {}),
    };

    await client.calls.dispatch({
      agent_id: agentId,
      to_number: formattedNumber,
      call_context: normalizedContext,
    });
  } catch (error) {
    const obj = error && typeof error === 'object' ? (error as { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown }) : null;
    const msg = obj ? `${String(obj.code ?? '')} ${String(obj.message ?? '')}` : '';
    const isPaymentErr =
      obj?.status === 402 ||
      obj?.statusCode === 402 ||
      /\b402\b|payment_required|insufficient\s+(balance|credits|funds)/i.test(msg);
    if (!isPaymentErr) {
      console.error(`Failed to dispatch OmniDimension ${label}:`, error);
    }
    throw error;
  }
}

export async function sendVoiceOtp(
  phoneNumber: string,
  otp: string,
): Promise<void> {
  const spokenOtp = otp.split('').join(' ');
  const messageText = buildOtpHindiMessage(otp);
  const called = await triggerHindiVoiceCall(phoneNumber, messageText, {
    type: 'OTP',
    otp,
    spoken_otp: spokenOtp,
  });
  if (!called) {
    throw new Error('Failed to dispatch OmniDimension Voice OTP.');
  }
}

export async function sendVoiceAlert(
  phoneNumber: string,
  message: string,
  extraContext: Record<string, unknown> = {},
): Promise<void> {
  await dispatchVoiceCall(
    phoneNumber,
    {
      message,
      ...extraContext,
    },
    'Voice Alert',
  );
}

export { triggerHindiVoiceCall };
