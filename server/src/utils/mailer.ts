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
  type: 'signup' | 'login' | 'reset' = 'login',
): Promise<void> {
  const resend = getResendClient();
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || 'shopvault@niranshtechnologies.com';
  const heading =
    type === 'signup'
      ? 'Verify your ShopVault account'
      : type === 'reset'
        ? 'Reset your ShopVault password'
        : 'Your ShopVault sign-in code';
  const subtitle =
    type === 'signup'
      ? 'Enter the verification code below to finish creating your ShopVault account.'
      : type === 'reset'
        ? 'Enter the verification code below to reset your ShopVault password.'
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

export async function sendSupportTicketCreatedEmail(
  email: string,
  params: { ticketId: string; subject: string },
): Promise<void> {
  const resend = getResendClient();
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || 'shopvault@niranshtechnologies.com';

  const html = `
    <div style="background-color:#f5f5f7;padding:40px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1d1f;">
      <div style="max-width:480px;margin:0 auto;background-color:#ffffff;border-radius:16px;border:1px solid rgba(0,0,0,0.08);padding:32px;">
        <div style="display:inline-block;background-color:#e8f3ec;color:#1a7f4b;font-weight:700;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;padding:6px 12px;border-radius:999px;margin-bottom:20px;">
          ShopVault Support
        </div>
        <h1 style="margin:0 0 8px 0;font-size:20px;font-weight:600;color:#1d1d1f;">
          Ticket Received (#${params.ticketId.slice(-6).toUpperCase()})
        </h1>
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#6e6e73;">
          We have received your support request and assigned it to our team.
        </p>
        <div style="background-color:#f5f5f7;border-radius:12px;padding:16px;margin-bottom:16px;">
          <div style="font-size:12px;text-transform:uppercase;color:#86868b;margin-bottom:4px;">Subject</div>
          <div style="font-size:14px;font-weight:600;color:#1d1d1f;">${params.subject}</div>
          <div style="font-size:12px;color:#6e6e73;margin-top:8px;">Ticket ID: ${params.ticketId} · Status: OPEN</div>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.5;color:#86868b;">
          We will notify you by email as soon as an Admin reviews and resolves your ticket.
        </p>
      </div>
    </div>
  `;

  const result = await resend.emails.send({
    from: `ShopVault Support <${fromEmail}>`,
    to: [email],
    subject: `[ShopVault] Support Ticket #${params.ticketId.slice(-6).toUpperCase()} Created`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send support email.');
  }
}

export async function sendSupportTicketUpdatedEmail(
  email: string,
  params: { ticketId: string; subject: string; status: string },
): Promise<void> {
  const resend = getResendClient();
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || 'shopvault@niranshtechnologies.com';

  const html = `
    <div style="background-color:#f5f5f7;padding:40px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1d1f;">
      <div style="max-width:480px;margin:0 auto;background-color:#ffffff;border-radius:16px;border:1px solid rgba(0,0,0,0.08);padding:32px;">
        <div style="display:inline-block;background-color:#e8f3ec;color:#1a7f4b;font-weight:700;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;padding:6px 12px;border-radius:999px;margin-bottom:20px;">
          ShopVault Support
        </div>
        <h1 style="margin:0 0 8px 0;font-size:20px;font-weight:600;color:#1d1d1f;">
          Ticket Updated: ${params.status}
        </h1>
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:#6e6e73;">
          Your support ticket status has been updated by an Administrator.
        </p>
        <div style="background-color:#e8f3ec;border-radius:12px;padding:16px;margin-bottom:16px;">
          <div style="font-size:12px;text-transform:uppercase;color:#1a7f4b;margin-bottom:4px;">${params.status}</div>
          <div style="font-size:14px;font-weight:600;color:#1d1d1f;">${params.subject}</div>
          <div style="font-size:12px;color:#6e6e73;margin-top:8px;">Ticket ID: ${params.ticketId}</div>
        </div>
        <p style="margin:0;font-size:13px;line-height:1.5;color:#86868b;">
          If you need further assistance, reply or raise a new ticket from your ShopVault Support page.
        </p>
      </div>
    </div>
  `;

  const result = await resend.emails.send({
    from: `ShopVault Support <${fromEmail}>`,
    to: [email],
    subject: `[ShopVault] Ticket #${params.ticketId.slice(-6).toUpperCase()} is now ${params.status}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send support update email.');
  }
}

export async function sendApprovalEmail(
  email: string,
  role: 'USER' | 'MEDIATOR',
  productName: string,
  amount: number,
): Promise<void> {
  const resend = getResendClient();
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || 'shopvault@niranshtechnologies.com';
  const formattedAmount = amount.toLocaleString('en-IN');

  const bodyText =
    role === 'USER'
      ? `Your review for ${productName} has been approved! Your payout of ₹${formattedAmount} is being processed.`
      : `The order for ${productName} has been approved. Your commission of ₹${formattedAmount} is being processed.`;

  const html = `
    <div style="background-color:#f5f5f7;padding:40px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1d1f;">
      <div style="max-width:480px;margin:0 auto;background-color:#ffffff;border-radius:16px;border:1px solid rgba(0,0,0,0.08);padding:32px;">
        <div style="display:inline-block;background-color:#e8f3ec;color:#1a7f4b;font-weight:700;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;padding:6px 12px;border-radius:999px;margin-bottom:20px;">
          ShopVault Payout
        </div>
        <h1 style="margin:0 0 12px 0;font-size:20px;font-weight:600;color:#1d1d1f;">
          Approval Confirmed
        </h1>
        <p style="margin:0 0 20px 0;font-size:15px;line-height:1.5;color:#1d1d1f;">
          ${bodyText}
        </p>
        <div style="background-color:#e8f3ec;border-radius:12px;padding:16px;text-align:center;">
          <div style="font-size:12px;text-transform:uppercase;color:#1a7f4b;margin-bottom:4px;">
            ${role === 'USER' ? 'Approved Payout' : 'Approved Commission'}
          </div>
          <div style="font-size:24px;font-weight:700;color:#1a7f4b;">
            ₹${formattedAmount}
          </div>
        </div>
      </div>
    </div>
  `;

  const result = await resend.emails.send({
    from: `ShopVault <${fromEmail}>`,
    to: [email],
    subject:
      role === 'USER'
        ? `Payout Approved: ₹${formattedAmount} for ${productName}`
        : `Commission Approved: ₹${formattedAmount} for ${productName}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send approval email.');
  }
}
