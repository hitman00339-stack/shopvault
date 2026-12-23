# Vine Hub Setup Guide

The **Vine Hub** module is an isolated system for tracking sealed Amazon Vine parcels for 3 members (**A**, **B**, **C**) arriving at a hub, with 3-layer matching and one-click publishing to ShopVault's **Fixed Store (Price on Request)**.

It uses dedicated `vine_*` tables (`vine_members`, `vine_expected`, `vine_received_logs`), isolated `/api/vine-hub/*` PIN/secret auth, and unlinked frontend routes outside `AppShell` and main JWT auth. Existing User, Mediator, and Admin portals are untouched.

---

## 1. Environment Variables (Backend)

Add these three environment variables to your backend host (e.g., Render / `server/.env`):

```env
VINE_INBOUND_SECRET="random-long-secret-for-email-webhook"
VINE_RECEIVER_PIN="pin-for-hub-receiver-phone"
VINE_ADMIN_PIN="separate-pin-for-vine-admin"
RESEND_API_KEY="re_..."
RESEND_WEBHOOK_SECRET="whsec_..."
```

All endpoints fail closed with `503` if their env var is missing, and return `401` on invalid secrets/PINs.

---

## 2. Gmail Auto-Forwarding (Per Member)

In each Vine member's Gmail settings (zero manual entry required):

1. Open **Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address**.
2. Add the member's alias:
   - Member A: `vine-a@<your-domain>`
   - Member B: `vine-b@<your-domain>`
   - Member C: `vine-c@<your-domain>`
3. Complete Gmail's verification confirmation.
4. Go to **Filters and Blocked Addresses → Create a new filter**:
   - **From:** `shipment-tracking@amazon.in`
   - **Action:** **Forward it to** that member's alias (`vine-a@...`, `vine-b@...`, or `vine-c@...`).

`+tags` (such as `vine-a+shipping@<domain>`) are supported automatically and matched case-insensitively.

---

## 3. Inbound Email Webhook Setup

Configure your inbound email provider (**Cloudflare Email Worker**, **Mailgun Inbound**, or **Resend Inbound**) to forward parsed emails as JSON:

- **URL:** `POST https://<your-backend-host>/api/vine-hub/inbound-email`
- **Header:** `x-vine-secret: <VINE_INBOUND_SECRET>`
- **Content-Type:** `application/json`
- **Body:**
  ```json
  {
    "to": "vine-a@yourdomain.com",
    "from": "shipment-tracking@amazon.in",
    "subject": "Shipped: ...",
    "text": "...",
    "html": "..."
  }
  ```

### Cloudflare Email Worker example

```ts
export default {
  async email(message, env) {
    const raw = await new Response(message.raw).text();
    await fetch(`${env.BACKEND_URL}/api/vine-hub/inbound-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vine-secret': env.VINE_INBOUND_SECRET,
      },
      body: JSON.stringify({
        to: message.to,
        from: message.from,
        subject: message.headers.get('subject') ?? '',
        text: raw,
        html: raw,
      }),
    });
  },
};
```

*(For cleaner HTML extraction, parse MIME parts with `postal-mime` inside the Cloudflare Worker before forwarding `text` and `html`.)*

### How Identifier Enrichment Works

Amazon shipment emails do not always display tracking IDs visibly. The parser:
1. Extracts **Order Number** (`\d{3}-\d{7}-\d{7}`), **full Product Title** (never truncated; multi-item emails joined with ` + `), **first Amazon CDN product image** (upgraded to `._SL1500_`), **Expected Date**, and **Recipient / Ship-To**.
2. Deeply scans HTML/text for `TBA...`, `1Z...`, 12-digit waybill (`AMWB`), and query params (`shipmentId`, `trackingId`, `packageId`, `amwb`) inside `"Track parcel"` links.
3. Optionally performs a safe server-side fetch on verified Amazon `"Track parcel"` URLs (6s timeout, 150KB cap, silent failure) to enrich hidden identifiers.
4. Upserts by `orderNumber`, filling missing fields only and never overwriting `RECEIVED` or `HANDED_OVER` status.

If no Order Number is found in the email, the endpoint returns `200 { ok: true, skipped: true }`.

---

## 4. Unlinked URLs

Neither page appears in any navigation bar or sidebar:

- **Receiver (Hub Phone):** `/vine-scan-receiver`
  - PIN stored in `localStorage` as `vine_receiver_pin`.
- **Admin (Laptop / Phone):** `/vine-admin`
  - PIN stored in `localStorage` as `vine_admin_pin`.

---

## 5. Receiver Instructions (Sealed Parcels Only)

1. **Never open the box or poly bag.**
2. Tap **Scan Label QR / Barcode** (uses native `BarcodeDetector`, with lazy-loaded `html5-qrcode` fallback).
3. If the label matches (Order ID, last 4 digits, AMWB, shipment/tracking ID, or extracted token), review the product photo, Member A/B/C, and Ship-To, then tap **Received ✓**.
4. For grey poly bags or unreadable labels, use **Filter Pills** (`Member A/B/C`) + **Search** (last-4, AMWB, title, Ship-To) and tap **Received ✓** on the matching visual card.
5. If a parcel is not in the expected list, tap **Save to Unknown Tray** (or floating **+ Unknown Package**).

---

## 6. Admin Publish Instructions (Fixed Store)

1. Open `/vine-admin` and enter `VINE_ADMIN_PIN`.
2. Switch to the **Received at Hub** tab (publishing is strictly blocked for `In Delivery` / `EXPECTED` parcels).
3. Tap **Publish to Fixed Store**. This creates a ShopVault `Product` with:
   - `catalogType: "FIXED"`
   - `pricingMode: "REQUEST"` (Price on Request)
   - `name`: full product title as-is
   - `imageUrl`: first product image from email (or empty string if absent)
   - `category: "Other"`, `available: 1`, `isVisible: true`, `brandId: null`
   - Zero review/escrow/source URL fields
4. Once published, a **Published ✓** chip appears with **Edit Product →** linking to `/admin/products/:id/edit` (if you need to update category or description) and an **Unpublish** button.
5. Tap **Mark Handed Over** after transferring the sealed parcel to the member.
6. Check **Unknown Scanned** at the bottom to assign unmatched packages to `VineExpected` or remove duplicate entries.

---

## 7. Low Server Load Design

- React Query uses `staleTime: 60s` and `refetchOnWindowFocus: true` (zero polling).
- All list endpoints use `take`/`skip` pagination (default `50`, max `200`) with minimal `select` projections.
- Search inputs are debounced `300ms`.
- `/api/vine-hub/scan-match` deduplicates identical codes within `3s` (in-memory LRU, max 500 entries per receiver PIN).
- `html5-qrcode` is dynamically imported only when the scanner modal is opened.
- Product images use `loading="lazy"` and `decoding="async"`.
