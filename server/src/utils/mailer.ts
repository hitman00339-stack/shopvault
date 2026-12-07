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

function getFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL || 'shopvault@niranshtechnologies.com';
}

function renderMinimalEmailLayout(options: {
  eyebrow: string;
  title: string;
  lead: string;
  highlightLabel?: string;
  highlightValue?: string;
  metaRows?: Array<{ label: string; value: string }>;
  footer: string;
}): string {
  const metaHtml =
    options.metaRows && options.metaRows.length > 0
      ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:20px 0 0 0;border-top:1px solid rgba(0,0,0,0.1);">
          ${options.metaRows
            .map(
              (row) => `
            <tr>
              <td style="padding:12px 0;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#6e6e73;border-bottom:1px solid rgba(0,0,0,0.08);">${row.label}</td>
              <td style="padding:12px 0;font-size:13px;font-weight:600;color:#0a0a0f;text-align:right;font-family:'SF Mono',ui-monospace,Menlo,monospace;border-bottom:1px solid rgba(0,0,0,0.08);">${row.value}</td>
            </tr>`,
            )
            .join('')}
        </table>`
      : '';

  const highlightHtml =
    options.highlightValue !== undefined
      ? `<div style="margin:24px 0 0 0;padding:24px;border:1px solid #0a0a0f;border-radius:12px;background-color:#fafafa;text-align:center;">
          ${
            options.highlightLabel
              ? `<div style="font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#6e6e73;margin-bottom:8px;">${options.highlightLabel}</div>`
              : ''
          }
          <div style="font-size:28px;font-weight:700;letter-spacing:0.12em;color:#0a0a0f;font-family:'SF Mono',ui-monospace,Menlo,monospace;">
            ${options.highlightValue}
          </div>
        </div>`
      : '';

  return `
    <div style="background-color:#f5f5f7;padding:48px 16px;font-family:-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',sans-serif;color:#0a0a0f;">
      <div style="max-width:520px;margin:0 auto;background-color:#ffffff;border:1px solid rgba(0,0,0,0.12);border-radius:16px;padding:40px 32px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:28px;">
          <span style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#0a0a0f;border:1px solid #0a0a0f;padding:5px 10px;border-radius:999px;">
            ${options.eyebrow}
          </span>
        </div>
        <h1 style="margin:0 0 12px 0;font-size:24px;font-weight:600;letter-spacing:-0.03em;line-height:1.2;color:#0a0a0f;">
          ${options.title}
        </h1>
        <p style="margin:0;font-size:15px;line-height:1.55;color:#6e6e73;">
          ${options.lead}
        </p>
        ${highlightHtml}
        ${metaHtml}
        <p style="margin:28px 0 0 0;padding-top:20px;border-top:1px solid rgba(0,0,0,0.08);font-size:12px;line-height:1.5;color:#86868b;">
          ${options.footer}
        </p>
      </div>
    </div>
  `;
}

export async function sendEmailOtp(
  email: string,
  otp: string,
  type: 'signup' | 'login' | 'reset' = 'login',
): Promise<void> {
  const resend = getResendClient();
  const title =
    type === 'signup'
      ? 'Verify your account'
      : type === 'reset'
        ? 'Reset your password'
        : 'Confirm your sign-in';
  const lead =
    type === 'signup'
      ? 'Enter the one-time verification code below to activate your account.'
      : type === 'reset'
        ? 'Enter the single-use verification code below to set a new password.'
        : 'Use the single-use code below to access your workspace.';

  const html = renderMinimalEmailLayout({
    eyebrow: 'SHOPVAULT // AUTH',
    title,
    lead,
    highlightLabel: 'ONE-TIME VERIFICATION CODE',
    highlightValue: otp,
    footer:
      'Expires in 10 minutes. If you did not initiate this request, ignore this email.',
  });

  const result = await resend.emails.send({
    from: `ShopVault <${getFromEmail()}>`,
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
  const html = renderMinimalEmailLayout({
    eyebrow: 'SHOPVAULT // SUPPORT',
    title: `Ticket Logged (#${params.ticketId.slice(-6).toUpperCase()})`,
    lead: 'Your request has been queued for review.',
    metaRows: [
      { label: 'Ticket ID', value: params.ticketId.slice(-8).toUpperCase() },
      { label: 'Subject', value: params.subject },
      { label: 'Status', value: 'OPEN' },
    ],
    footer: 'You will receive an email update once an administrator responds.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Support <${getFromEmail()}>`,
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
  const html = renderMinimalEmailLayout({
    eyebrow: 'SHOPVAULT // SUPPORT',
    title: `Ticket ${params.status}`,
    lead: 'An administrator updated the status of your support ticket.',
    metaRows: [
      { label: 'Ticket ID', value: params.ticketId.slice(-8).toUpperCase() },
      { label: 'Subject', value: params.subject },
      { label: 'Status', value: params.status },
    ],
    footer: 'Need more help? Open the Support tab inside your workspace.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Support <${getFromEmail()}>`,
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
  const formattedAmount = amount.toLocaleString('en-IN');

  const lead =
    role === 'USER'
      ? `Your submission for ${productName} passed final review. Settlement has been queued.`
      : `Order verification for ${productName} is complete. Your commission is queued.`;

  const html = renderMinimalEmailLayout({
    eyebrow: 'SHOPVAULT // SETTLEMENT',
    title: 'Approval Confirmed',
    lead,
    highlightLabel: role === 'USER' ? 'APPROVED PAYOUT' : 'APPROVED COMMISSION',
    highlightValue: `₹${formattedAmount}`,
    metaRows: [
      { label: 'Product', value: productName },
      { label: 'Role', value: role },
    ],
    footer: 'Settlements transfer directly to your saved UPI ID or bank account.',
  });

  const result = await resend.emails.send({
    from: `ShopVault <${getFromEmail()}>`,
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

export async function sendAdminExchangeOrderEmail(
  adminEmail: string,
  params: {
    orderRef: string;
    productName: string;
    dealCategory: string;
    orderAmount: number;
    reviewerProfileName: string;
  },
): Promise<void> {
  const resend = getResendClient();
  const categoryLabel =
    params.dealCategory === 'EMPTY_BOX' ? 'Empty Box' : 'Exchange';
  const html = renderMinimalEmailLayout({
    eyebrow: 'SHOPVAULT // DISPATCH ALERT',
    title: `New ${categoryLabel} Order`,
    lead: 'An Exchange or Empty Box order requires seller WhatsApp dispatch from the Admin dashboard.',
    metaRows: [
      { label: 'Order Ref', value: `#${params.orderRef}` },
      { label: 'Category', value: categoryLabel.toUpperCase() },
      { label: 'Product', value: params.productName },
      { label: 'Reviewer', value: params.reviewerProfileName },
      {
        label: 'Order Amount',
        value: `₹${params.orderAmount.toLocaleString('en-IN')}`,
      },
    ],
    footer:
      'Toggle "Send Details to Seller" ON once dispatched via WhatsApp to clear automated hourly reminders.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Dispatch <${getFromEmail()}>`,
    to: [adminEmail],
    subject: `[Action Required] New ${categoryLabel} Order #${params.orderRef}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send admin dispatch email.');
  }
}

export async function sendMediatorReviewReminderEmail(
  mediatorEmail: string,
  params: {
    orderRef: string;
    productName: string;
    orderDate: string;
    reviewerProfileName: string;
  },
): Promise<void> {
  const resend = getResendClient();
  const html = renderMinimalEmailLayout({
    eyebrow: 'SHOPVAULT // 15-DAY REMINDER',
    title: 'Review Upload Due',
    lead: 'The 15-day holding window has elapsed and no final review screenshot has been submitted yet.',
    metaRows: [
      { label: 'Order Ref', value: `#${params.orderRef}` },
      { label: 'Product', value: params.productName },
      { label: 'Order Date', value: params.orderDate },
      { label: 'Reviewer', value: params.reviewerProfileName },
    ],
    footer:
      'Open the Mediator Queue and upload the final review or rating screenshot now.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Queue <${getFromEmail()}>`,
    to: [mediatorEmail],
    subject: `[Reminder] Submit review proof for Order #${params.orderRef}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send mediator reminder email.');
  }
}
