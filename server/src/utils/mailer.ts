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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMinimalEmailLayout(options: {
  eyebrow: string;
  title: string;
  lead: string;
  highlightLabel?: string;
  highlightValue?: string;
  highlightIsCode?: boolean;
  thumbnailUrl?: string;
  thumbnailLabel?: string;
  metaRows?: Array<{ label: string; value: string }>;
  footer: string;
}): string {
  const safeEyebrow = escapeHtml(options.eyebrow);
  const safeTitle = escapeHtml(options.title);
  const safeLead = escapeHtml(options.lead);
  const safeFooter = escapeHtml(options.footer);

  const metaHtml =
    options.metaRows && options.metaRows.length > 0
      ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:28px 0 0 0;border-top:1px solid #e5e5e7;">
          ${options.metaRows
            .map(
              (row) => `
            <tr>
              <td style="padding:13px 0;font-size:11px;font-weight:500;text-transform:uppercase;letter-spacing:0.08em;color:#6e6e73;border-bottom:1px solid #f0f0f2;">${escapeHtml(row.label)}</td>
              <td style="padding:13px 0;font-size:13px;font-weight:600;color:#000000;text-align:right;font-variant-numeric:tabular-nums;border-bottom:1px solid #f0f0f2;">${escapeHtml(row.value)}</td>
            </tr>`,
            )
            .join('')}
        </table>`
      : '';

  const highlightHtml =
    options.highlightValue !== undefined
      ? `<div style="margin:28px 0 0 0;padding:28px 24px;border:1px solid #000000;border-radius:12px;background-color:#fafafa;text-align:center;">
          ${
            options.highlightLabel
              ? `<div style="font-size:10px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:#6e6e73;margin-bottom:10px;">${escapeHtml(options.highlightLabel)}</div>`
              : ''
          }
          <div style="font-size:${options.highlightIsCode ? '36px' : '28px'};font-weight:700;letter-spacing:${options.highlightIsCode ? '0.24em' : '0.02em'};color:#000000;font-family:'Inter',-apple-system,BlinkMacSystemFont,sans-serif;font-variant-numeric:tabular-nums;line-height:1.15;">
            ${escapeHtml(options.highlightValue)}
          </div>
        </div>`
      : '';

  const safeThumbUrl =
    options.thumbnailUrl && /^https?:\/\//i.test(options.thumbnailUrl)
      ? escapeHtml(options.thumbnailUrl)
      : '';

  const thumbnailHtml = safeThumbUrl
    ? `<div style="margin:24px 0 0 0;padding:16px;border:1px solid #e5e5e7;border-radius:12px;background-color:#fafafa;">
        <div style="font-size:10px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#6e6e73;margin-bottom:12px;">
          ${escapeHtml(options.thumbnailLabel || 'ORDER SCREENSHOT')}
        </div>
        <a href="${safeThumbUrl}" target="_blank" rel="noopener noreferrer" style="display:block;text-decoration:none;">
          <img src="${safeThumbUrl}" alt="Order screenshot thumbnail" style="width:100%;max-height:280px;object-fit:contain;border-radius:8px;display:block;background-color:#ffffff;border:1px solid #e5e5e7;" />
        </a>
        <div style="margin-top:10px;text-align:right;">
          <a href="${safeThumbUrl}" target="_blank" rel="noopener noreferrer" style="font-size:11px;font-weight:600;color:#000000;text-decoration:underline;">Open Full Screenshot</a>
        </div>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
    </style>
  </head>
  <body style="margin:0;padding:0;background-color:#f5f5f7;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#000000;-webkit-font-smoothing:antialiased;">
    <div style="background-color:#f5f5f7;padding:48px 16px;">
      <div style="max-width:540px;margin:0 auto;background-color:#ffffff;border:1px solid #e5e5e7;border-radius:16px;padding:40px 36px;">
        <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:32px;">
          <tr>
            <td style="font-size:12px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#000000;">SHOPVAULT</td>
            <td style="text-align:right;">
              <span style="display:inline-block;font-size:10px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#000000;border:1px solid #000000;padding:4px 10px;border-radius:999px;">
                ${safeEyebrow}
              </span>
            </td>
          </tr>
        </table>
        <h1 style="margin:0 0 10px 0;font-size:24px;font-weight:600;letter-spacing:-0.03em;line-height:1.2;color:#000000;">
          ${safeTitle}
        </h1>
        <p style="margin:0;font-size:15px;line-height:1.55;color:#6e6e73;">
          ${safeLead}
        </p>
        ${highlightHtml}
        ${thumbnailHtml}
        ${metaHtml}
        <p style="margin:32px 0 0 0;padding-top:20px;border-top:1px solid #e5e5e7;font-size:12px;line-height:1.55;color:#86868b;">
          ${safeFooter}
        </p>
      </div>
    </div>
  </body>
</html>`;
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
        : 'Confirm sign-in';
  const lead =
    type === 'signup'
      ? 'Enter the code below to activate your ShopVault account.'
      : type === 'reset'
        ? 'Use the code below to set a new password.'
        : 'Enter the single-use code below to continue.';

  const html = renderMinimalEmailLayout({
    eyebrow: 'AUTH',
    title,
    lead,
    highlightLabel: 'VERIFICATION CODE',
    highlightValue: otp,
    highlightIsCode: true,
    footer: 'Valid for 10 minutes. Ignore this message if you did not request it.',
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
    eyebrow: 'SUPPORT',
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
    eyebrow: 'SUPPORT',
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
    eyebrow: 'SETTLEMENT',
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

export async function sendAdminOrderDetailsEmail(
  adminEmail: string,
  params: {
    orderRef: string;
    productName: string;
    dealCategory: string;
    orderAmount: number;
    orderDate: string;
    reviewerProfileName: string;
    userEmail?: string | null;
    whatsappNumber: string;
    mediatorName: string;
    screenshotUrl: string;
  },
): Promise<void> {
  const resend = getResendClient();
  const categoryLabel =
    params.dealCategory === 'EMPTY_BOX'
      ? 'Empty Box'
      : params.dealCategory === 'EXCHANGE'
        ? 'Exchange'
        : 'Standard';

  const html = renderMinimalEmailLayout({
    eyebrow: 'NEW ORDER',
    title: `Order #${params.orderRef}`,
    lead: `A new ${categoryLabel.toLowerCase()} deal order has been submitted and is ready for Admin verification.`,
    thumbnailUrl: params.screenshotUrl,
    thumbnailLabel: 'UPLOADED ORDER SCREENSHOT',
    metaRows: [
      { label: 'Order ID', value: `#${params.orderRef}` },
      { label: 'Deal Category', value: categoryLabel.toUpperCase() },
      { label: 'Product', value: params.productName },
      {
        label: 'Order Amount',
        value: `₹${params.orderAmount.toLocaleString('en-IN')}`,
      },
      { label: 'Order Date', value: params.orderDate },
      { label: 'Reviewer', value: params.reviewerProfileName },
      { label: 'User Email', value: params.userEmail || 'N/A' },
      { label: 'WhatsApp', value: params.whatsappNumber },
      { label: 'Mediator', value: params.mediatorName || 'Direct' },
    ],
    footer:
      'Open the Admin Dashboard to verify this order or dispatch seller details via WhatsApp.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Orders <${getFromEmail()}>`,
    to: [adminEmail],
    subject: `[ShopVault] New ${categoryLabel} Order #${params.orderRef} — ₹${params.orderAmount.toLocaleString('en-IN')}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send order details email.');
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
    screenshotUrl?: string;
  },
): Promise<void> {
  const resend = getResendClient();
  const categoryLabel =
    params.dealCategory === 'EMPTY_BOX' ? 'Empty Box' : 'Exchange';
  const html = renderMinimalEmailLayout({
    eyebrow: 'DISPATCH ALERT',
    title: `New ${categoryLabel} Order`,
    lead: 'An Exchange or Empty Box order requires seller WhatsApp dispatch from the Admin dashboard.',
    thumbnailUrl: params.screenshotUrl,
    thumbnailLabel: 'ORDER SCREENSHOT',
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
      'Switch "Seller Notified" ON once dispatched via WhatsApp to stop automated hourly reminders.',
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
    eyebrow: 'REVIEW REMINDER',
    title: '10-Day Review Window Open',
    lead: 'Your 10-day wait is over. Please submit your review details to claim your payout.',
    metaRows: [
      { label: 'Order Ref', value: `#${params.orderRef}` },
      { label: 'Product', value: params.productName },
      { label: 'Order Date', value: params.orderDate },
      { label: 'Reviewer', value: params.reviewerProfileName },
    ],
    footer:
      'Open the Mediator Queue and upload your final review or rating screenshot.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Queue <${getFromEmail()}>`,
    to: [mediatorEmail],
    subject: `[Action Required] Submit review proof for Order #${params.orderRef}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send mediator reminder email.');
  }
}

export async function sendOverdueReviewReminderEmail(
  recipientEmail: string,
  params: {
    orderRef: string;
    productName: string;
    orderDate: string;
    reviewerProfileName: string;
    daysOverdue: number;
    recipientRole?: 'USER' | 'MEDIATOR' | 'ADMIN';
  },
): Promise<void> {
  const resend = getResendClient();
  const isUser = params.recipientRole === 'USER';
  const html = renderMinimalEmailLayout({
    eyebrow: 'OVERDUE REVIEW REMINDER',
    title: `${params.daysOverdue}d Overdue — Review Proof Pending`,
    lead: isUser
      ? 'Your 10-day escrow wait is over. Please upload your review or rating proof in My Orders to unlock your payout.'
      : 'This verified order has passed its 10-day window and still needs a review or rating submission.',
    metaRows: [
      { label: 'Order Ref', value: `#${params.orderRef}` },
      { label: 'Product', value: params.productName },
      { label: 'Order Date', value: params.orderDate },
      { label: 'Reviewer', value: params.reviewerProfileName },
      { label: 'Overdue By', value: `${params.daysOverdue} day(s)` },
    ],
    footer: isUser
      ? 'Open ShopVault -> My Orders -> Submit Review/Rating.'
      : 'Follow up with the reviewer or upload review proof from Pending Reviews.',
  });

  const result = await resend.emails.send({
    from: `ShopVault Queue <${getFromEmail()}>`,
    to: [recipientEmail],
    subject: `[Overdue ${params.daysOverdue}d] Submit review proof for Order #${params.orderRef}`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send overdue review reminder email.');
  }
}

export async function sendMediatorDailyDigestEmail(
  recipientEmail: string,
  params: {
    mediatorName: string;
    pendingCount: number;
    items: Array<{
      orderRef: string;
      productName: string;
      reviewerName?: string;
      daysOverdue: number;
    }>;
    dashboardUrl: string;
  },
): Promise<void> {
  const resend = getResendClient();
  const topItems = params.items.slice(0, 5);
  const extraCount = Math.max(0, params.pendingCount - topItems.length);
  const metaRows = topItems.map((item) => ({
    label: `Order #${item.orderRef} (${item.daysOverdue}d overdue)`,
    value: item.reviewerName
      ? `${item.productName} — ${item.reviewerName}`
      : item.productName,
  }));
  if (extraCount > 0) {
    metaRows.push({
      label: 'More Pending',
      value: `+${extraCount} additional deal(s)`,
    });
  }

  const html = renderMinimalEmailLayout({
    eyebrow: 'DAILY PENDING REVIEWS SUMMARY',
    title: `${params.pendingCount} pending review(s) awaiting action`,
    lead: `Hi ${params.mediatorName}, here is your daily summary of verified deals pending review or rating proof.`,
    metaRows,
    footer: `Open your pending reviews: ${params.dashboardUrl}`,
  });

  const result = await resend.emails.send({
    from: `ShopVault Queue <${getFromEmail()}>`,
    to: [recipientEmail],
    subject: `ShopVault: ${params.pendingCount} pending review(s) awaiting action`,
    html,
  });

  if (result.error) {
    throw new Error(result.error.message || 'Failed to send mediator daily digest email.');
  }
}
