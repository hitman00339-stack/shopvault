# Vine Hub Setup Guide

The **Vine Hub** module is an isolated system for tracking sealed Amazon Vine parcels for 3 members (**A**, **B**, **C**) arriving at a hub, with 3-layer matching, **Sent / Gone** handover approval, auto-unpublish from Fixed Store, Admin-only watermarked PDF export, and confirmation-gated deletion.

It uses dedicated `vine_*` tables (`vine_members`, `vine_expected`, `vine_received_logs`), isolated `/api/vine-hub/*` PIN/secret auth, and unlinked frontend routes outside `AppShell` and main JWT auth. Existing User, Mediator, and Admin portals are untouched.

---

## 1. Environment Variables (Backend)

Set these in your backend host (Render / `server/.env`):

```env
VINE_INBOUND_SECRET="random-long-secret-for-generic-inbound-webhook"
VINE_RECEIVER_PIN="pin-for-hub-receiver-phone"
VINE_ADMIN_PIN="separate-pin-for-vine-admin"
NIRMAL_WHATSAPP_NUMBER="918175044956" # Accepts 8175044956, +918175044956, or 918175044956
RESEND_API_KEY="re_..."
RESEND_WEBHOOK_SECRET="whsec_..."
```

All endpoints fail closed with `503` if their required secret/PIN env var is missing, and return `401` on invalid credentials.

---

## 2. Gmail Auto-Forwarding (Per Member)

In each Vine member's Gmail settings (zero manual entry required):

1. Open **Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address**.
2. Forward Amazon shipment emails to the Resend receiving domain alias:
   - Member A: `vine-a@inbound.niranshtechnologies.com`
   - Member B: `vine-b@inbound.niranshtechnologies.com`
   - Member C: `vine-c@inbound.niranshtechnologies.com`
3. Complete Gmail verification confirmation.
4. Create filter:
   - **From:** `shipment-tracking@amazon.in`
   - **Action:** **Forward it to** that member's alias above.

`+tags` (e.g., `vine-a+shipping@inbound.niranshtechnologies.com`) are ignored and matched case-insensitively.

---

## 3. Inbound Webhook Setup

### Option A: Resend Inbound Webhook (Recommended)
- **URL:** `POST https://<your-backend-host>/api/vine-hub/resend-webhook`
- **Event:** `email.received` (other events return `200 { ok: true, ignored: true }`)
- **Verification:** Raw payload verified via Svix headers (`svix-id`, `svix-timestamp`, `svix-signature`) using `RESEND_WEBHOOK_SECRET` before JSON parsing (`express.raw` mounted before `express.json()` in `server/src/index.ts`).
- **Full Content Fetch:** Backend calls `resend.emails.receiving.get(email_id)` using `RESEND_API_KEY` (`GET https://api.resend.com/emails/receiving/{email_id}`), then reuses the shared `processInboundVineEmail` parser.

### Option B: Generic Webhook (Cloudflare / Mailgun)
- **URL:** `POST https://<your-backend-host>/api/vine-hub/inbound-email`
- **Header:** `x-vine-secret: <VINE_INBOUND_SECRET>`
- **Body:** `{ "to": "...", "from": "...", "subject": "...", "text": "...", "html": "..." }`

---

## 4. Multi-Receiver PINs & Management

Three default named receivers are auto-seeded in `vine_receivers` on first access (never overwriting Admin changes):

| Receiver | Initial PIN | Action Needed |
| --- | --- | --- |
| Sudhanshu | `1001` | Change PIN from `/vine-admin` → **Receivers** after first login |
| Kaleen | `1002` | Change PIN from `/vine-admin` → **Receivers** after first login |
| Nirmal | `1003` | Change PIN from `/vine-admin` → **Receivers** after first login |

- **Legacy fallback:** `VINE_RECEIVER_PIN` continues to work for backward compatibility (recorded as `"Receiver"`).
- **Optional mediator link:** Admin can set `linkedMediatorId` / `linkedMediatorName` (e.g., `"Sudhanshu (Mediator)"`) in `/vine-admin` → **Receivers** without coupling to ShopVault's main JWT auth.
- **Receiver attribution:** Every `receive`, `mark-sent`, and `unknown` action records who performed it (`receivedByReceiverId/Name`, `sentByReceiverId/Name`, `receiverId/Name`), visible in `/vine-scan-receiver`, `/vine-admin`, and Admin PDF exports.
- **Admin management:** In `/vine-admin` → **Receivers**, add/update receivers, reset PINs (raw PINs are never returned by `GET /api/vine-hub/receivers`), or soft-disable a receiver (`isActive = false`).

---

## 5. Unlinked URLs

Neither page appears in any sidebar or navigation bar:

- **Receiver (Hub Phone):** `/vine-scan-receiver` (`localStorage` keys `vine_receiver_pin`, `vine_receiver_id`, `vine_receiver_name`)
- **Admin (Laptop / Phone):** `/vine-admin` (`localStorage` key `vine_admin_pin`)

---

## 6. Receiver Rules & Flow

1. **Login:** Enter individual Receiver PIN (`POST /api/vine-hub/receiver-login`). Header shows `Logged in as [Name] · Switch / Logout`.
2. **Scan button at the very top:** Immediately below the sticky top bar (before the banner, tabs, filters, or cards) is the full-width **`Scan Label QR / Barcode`** button (`min-height: 56px`).
3. **Never open the box or poly bag.** Scan the label QR/barcode or tap a card to mark Received.
3. Matched scan opens a **prefilled Confirm Sheet** (product photo, full title, Member A/B/C, Order last-4, AMWB if present, Ship-To) with a big **Received ✓** button → moves `EXPECTED → RECEIVED` with vibration/beep.
4. Unmatched scan shows toast `"Not in Expected list"` + **Save to Unknown Tray**.
5. On the **Received** tab, each card has a **1-tap `Sent / Gone`** button (defaults recipient to original member, plus an optional quick-select sheet for Member A/B/C or Other receiver name + phone):
   - Moves status `RECEIVED → SENT` (awaiting Admin approval).
   - If the item was published to Fixed Store, it is **automatically hidden** (`Product.isVisible = false`) while retaining `publishedProductId` for audit traceability.
6. The **Sent** tab is read-only (`"Sent — Awaiting Admin Approval"`). No PDF download exists on the Receiver page.

---

## 6. Admin Rules & Controls (`/vine-admin`)

- **Tabs & Counters:** `In Delivery` (`EXPECTED`) | `Received at Hub` (`RECEIVED`) | `Sent (Pending Approval)` (`SENT`) | `Completed` (`COMPLETED` + legacy `HANDED_OVER`) | `Unknown`.
- **Publish to Fixed Store:** Available **only** on `Received at Hub` (`status === 'RECEIVED'`). Creates a ShopVault `Product` (`catalogType: "FIXED"`, `pricingMode: "REQUEST"`, full title as-is, first image, `category: "Other"`, `available: 1`, `isVisible: true`, `brandId: null`, zero pricing/review/escrow fields). Idempotent via `publishedProductId`.
- **Sent (Pending Approval):** Click **Approve Handover ✓** (`SENT → COMPLETED`) or **Reject / Revert** (with optional note, reverts `SENT → RECEIVED`).
- **Delete (Confirmation Required):** Every item and Unknown log has a `⋯ → Delete` modal showing title/order, optional checkbox to **soft-hide** a published Fixed Store product (`isVisible = false`, never hard-deletes `Product`), optional reason, and requires typing `DELETE` or checking confirm. Backend rejects any delete missing `confirm=true`.
- **Download PDF (Admin Only):** Landscape A4 ledger generated via `jspdf` + `jspdf-autotable` + `pdfWatermark` (diagonal low-opacity ShopVault watermark on every page, page numbers, generated timestamp, product thumbnails, Member, Order No, AMWB, Status, Received At, Sent/Gone At, Handed Over To, Approved At, Published status).
- **Low Server Load:** `limit=50` pagination, `300ms` search debounce, React Query `staleTime: 60s`, zero polling loops, 3s/500-entry LRU scan dedupe, lazy-loaded scanner & PDF chunks, 200KB email HTML cap, and 6s timeout on optional Amazon `"Track parcel"` fetches.
