import { dispatchVoiceCall } from './voiceOtp';

export const ADMIN_EXCHANGE_HINDI_MESSAGE =
  'नमस्ते एडमिन। शॉपवॉल्ट में एक नया एक्सचेंज या एम्प्टी बॉक्स ऑर्डर आया है। कृपया अपना डैशबोर्ड चेक करें और सेलर को डिटेल्स भेजें। धन्यवाद।';

export function getShortProductName(name: string, maxWords = 4): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'ShopVault Deal';
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ')}...`;
}

export function buildOtpHindiMessage(otp: string): string {
  return `नमस्ते। आपका शॉपवॉल्ट वेरिफिकेशन कोड है: ${otp}। यह कोड 10 मिनट के लिए मान्य है। धन्यवाद।`;
}

export function buildMediatorReminderHindiMessage(productName: string): string {
  const shortProductName = getShortProductName(productName, 4);
  return `नमस्ते, आपके ShopVault ऑर्डर ${shortProductName} के 10 दिन पूरे हो गए हैं। कृपया अपना रिव्यू अपलोड करें ताकि आपको पेमेंट मिल सके। धन्यवाद।`;
}

export function buildAbandonedCartHindiMessage(productName: string): string {
  const shortName = getShortProductName(productName, 4);
  return `नमस्ते, मैं ShopVault से बोल रहा हूँ। आपने 10 मिनट पहले ${shortName} देखा था लेकिन ऑर्डर नहीं किया। क्या आपको कोई दिक्कत आ रही है, या आप इसे खरीदना नहीं चाहते?`;
}

export function isOmniDimVoiceDisabled(): boolean {
  return (
    String(process.env.DISABLE_OMNIDIM_VOICE ?? '').trim().toLowerCase() === 'true' ||
    !process.env.OMNIDIM_API_KEY?.trim()
  );
}

export function isOmniDimPaymentRequiredError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { status?: unknown; statusCode?: unknown; message?: unknown; code?: unknown };
  if (obj.status === 402 || obj.statusCode === 402) return true;
  const msg = `${String(obj.code ?? '')} ${String(obj.message ?? '')}`;
  return /\b402\b|payment_required|insufficient\s+(balance|credits|funds)/i.test(msg);
}

/**
 * Triggers an OmniDimension voice call in Hindi without crashing the caller on failure.
 */
export async function triggerHindiVoiceCall(
  phoneNumber: string,
  messageContext: string,
  extraContext: Record<string, unknown> = {},
): Promise<boolean> {
  if (isOmniDimVoiceDisabled()) {
    console.info('OmniDimension voice call skipped (disabled/no balance)');
    return false;
  }

  if (!phoneNumber || !phoneNumber.replace(/\D/g, '')) {
    console.warn('Skipping Hindi voice call: missing phone number.');
    return false;
  }

  try {
    await dispatchVoiceCall(
      phoneNumber,
      {
        ...extraContext,
        message: messageContext,
        message_context: messageContext,
        language: 'hi',
        spoken_language: 'Hindi',
      },
      'Hindi Voice Call',
    );
    return true;
  } catch (err) {
    if (isOmniDimPaymentRequiredError(err)) {
      console.info('OmniDimension voice call skipped (disabled/no balance)');
      return false;
    }
    console.warn('triggerHindiVoiceCall handled error:', err instanceof Error ? err.message : 'unknown');
    return false;
  }
}

export async function triggerAdminExchangeAlertCall(
  phoneNumber: string,
  extraContext: Record<string, unknown> = {},
): Promise<boolean> {
  return triggerHindiVoiceCall(
    phoneNumber,
    ADMIN_EXCHANGE_HINDI_MESSAGE,
    extraContext,
  );
}

export async function triggerMediatorReminderCall(
  phoneNumber: string,
  productName: string,
  extraContext: Record<string, unknown> = {},
): Promise<boolean> {
  return triggerHindiVoiceCall(
    phoneNumber,
    buildMediatorReminderHindiMessage(productName),
    extraContext,
  );
}

export async function triggerAbandonedCartCall(
  phoneNumber: string,
  productName: string,
  extraContext: Record<string, unknown> = {},
): Promise<boolean> {
  return triggerHindiVoiceCall(
    phoneNumber,
    buildAbandonedCartHindiMessage(productName),
    {
      await_user_response: true,
      conversation_mode: 'interactive',
      ...extraContext,
    },
  );
}
