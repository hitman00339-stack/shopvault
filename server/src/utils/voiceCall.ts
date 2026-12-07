import { dispatchVoiceCall } from './voiceOtp';

export const ADMIN_EXCHANGE_HINDI_MESSAGE =
  'नमस्ते एडमिन। शॉपवॉल्ट में एक नया एक्सचेंज या एम्प्टी बॉक्स ऑर्डर आया है। कृपया अपना डैशबोर्ड चेक करें और सेलर को डिटेल्स भेजें।';

export function buildMediatorReminderHindiMessage(mediatorName: string): string {
  const cleanName = mediatorName.trim() || 'मीडिएटर';
  return `नमस्ते ${cleanName}। ShopVault से आपके एक ऑर्डर के 10 दिन पूरे हो गए हैं। कृपया अपना रिव्यू और स्क्रीनशॉट अपलोड करें।`;
}

export function buildAbandonedCartHindiMessage(productName: string): string {
  const cleanProduct = productName.trim() || 'यह प्रोडक्ट';
  return `नमस्ते सर, आपने ShopVault पर ${cleanProduct} देखा था लेकिन ऑर्डर नहीं किया। अगर आप इसे खरीदना चाहते हैं, तो हमारी टीम जल्द ही आपसे संपर्क करेगी।`;
}

/**
 * Triggers an OmniDimension voice call in Hindi without crashing the caller on failure.
 */
export async function triggerHindiVoiceCall(
  phoneNumber: string,
  messageContext: string,
  extraContext: Record<string, unknown> = {},
): Promise<boolean> {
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
    console.warn('triggerHindiVoiceCall handled error:', err);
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
  mediatorName: string,
  extraContext: Record<string, unknown> = {},
): Promise<boolean> {
  return triggerHindiVoiceCall(
    phoneNumber,
    buildMediatorReminderHindiMessage(mediatorName),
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
    extraContext,
  );
}
