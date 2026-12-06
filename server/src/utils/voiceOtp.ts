import type OmniDimensionType from '@omnidim-ai/sdk';

let omniClient: OmniDimensionType | null = null;

async function getOmniDimClient(): Promise<OmniDimensionType> {
  if (!omniClient) {
    const apiKey = process.env.OMNIDIM_API_KEY;
    if (!apiKey) {
      throw new Error('OMNIDIM_API_KEY is not configured in environment.');
    }
    const mod = await import('@omnidim-ai/sdk');
    const OmniDimension = mod.default ?? mod.OmniDimension;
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

export async function sendVoiceOtp(
  phoneNumber: string,
  otp: string,
): Promise<void> {
  const client = await getOmniDimClient();
  const formattedNumber = normalizePhoneForVoice(phoneNumber);
  const rawAgentId = process.env.OMNIDIM_AGENT_ID;
  const parsedAgentId = rawAgentId ? Number(rawAgentId) : 0;
  const hasConfiguredAgent =
    Boolean(rawAgentId) && Number.isFinite(parsedAgentId) && parsedAgentId > 0;

  if (!hasConfiguredAgent) {
    console.warn(
      '[voiceOtp] OMNIDIM_AGENT_ID is missing. Using placeholder agent_id=0. Create an agent in the OmniDimension dashboard and set OMNIDIM_AGENT_ID in server/.env to dispatch live voice calls.',
    );
  }

  const agentId = hasConfiguredAgent ? parsedAgentId : 0;
  const spokenOtp = otp.split('').join(' ');

  try {
    await client.calls.dispatch({
      agent_id: agentId,
      to_number: formattedNumber,
      call_context: {
        otp,
        spoken_otp: spokenOtp,
        message: `Your ShopVault verification code is ${spokenOtp}`,
      },
    });
  } catch (err) {
    if (!hasConfiguredAgent) {
      console.warn(
        `[voiceOtp] Placeholder dispatch skipped/failed for ${formattedNumber} (OTP: ${otp}):`,
        err instanceof Error ? err.message : err,
      );
      return;
    }
    throw err;
  }
}
