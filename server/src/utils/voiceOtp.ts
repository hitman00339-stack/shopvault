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

export async function sendVoiceOtp(
  phoneNumber: string,
  otp: string,
): Promise<void> {
  try {
    const client = await getOmniDimClient();
    const formattedNumber = normalizePhoneForVoice(phoneNumber);
    const rawAgentId = process.env.OMNIDIM_AGENT_ID;
    const agentId = rawAgentId ? Number(rawAgentId) : NaN;

    if (!rawAgentId || !Number.isFinite(agentId) || agentId <= 0) {
      throw new Error('OMNIDIM_AGENT_ID is not configured with a valid agent ID.');
    }

    const spokenOtp = otp.split('').join(' ');

    await client.calls.dispatch({
      agent_id: agentId,
      to_number: formattedNumber,
      call_context: {
        otp,
        spoken_otp: spokenOtp,
        message: `Your ShopVault verification code is ${spokenOtp}`,
      },
    });
  } catch (error) {
    console.error('Failed to dispatch OmniDimension Voice OTP:', error);
    throw error;
  }
}
