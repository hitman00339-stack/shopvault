import { Resend } from 'resend';

let resendClient: Resend | null = null;

function getResendClient(): Resend {
  if (!resendClient) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      throw new Error('RESEND_API_KEY is not configured in environment.');
    }
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

export async function sendEmailOtp(
  email: string,
  otp: string,
  type: 'signup' | 'login' = 'login',
): Promise<void> {
  const resend = getResendClient();
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || 'shopvault@niranshtechnologies.com';
  const heading =
    type === 'signup'
      ? 'Verify your ShopVault account'
      : 'Your ShopVault sign-in code';
  const subtitle =
    type === 'signup'
      ? 'Enter the verification code below to finish creating your ShopVault account.'
      : 'Use the one-time code below to sign in to your ShopVault workspace.';

  const html = `
    <div style="background-color:#f5f5f7;padding:40px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1d1f;">
      <div style="max-width:480px;margin:0 auto;background-color:#ffffff;border-radius:16px;border:1px solid rgba(0,0,0,0.08);padding:32px;box-shadow:0 4px 16px rgba(0,0,0,0.04);">
        <div style="display:inline-block;background-color:#e8f3ec;color:#1a7f4b;font-weight:700;font-size:13px;letter-spacing:0.04em;text-transform:uppercase;padding:6px 12px;border-radius:999px;margin-bottom:20px;">
          ShopVault
        </div>
        <h1 style="margin:0 0 8px 0;font-size:22px;font-weight:600;letter-spacing:-0.02em;color:#1d1d1f;">
          ${heading}
        </h1>
        <p style="margin:0 0 24px 0;font-size:15px;line-height:1.5;color:#6e6e73;">
          ${subtitle}
        </p>
        <div style="background-color:#e8f3ec;border:1px solid rgba(26,127,75,0.2);border-radius:14px;padding:20px;text-align:center;margin-bottom:24px;">
          <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#1a7f4b;font-family:monospace;">
            ${otp}
          </span>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.5;color:#86868b;">
          This code expires in 10 minutes. If you did not request this verification code, you can safely ignore this email.
        </p>
      </div>
    </div>
  `;

  const result = await resend.emails.send({
    from: `ShopVault <${fromEmail}>`,
    to: [email],
    subject: 'Your ShopVault Verification Code',
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send OTP email.');
  }
}
