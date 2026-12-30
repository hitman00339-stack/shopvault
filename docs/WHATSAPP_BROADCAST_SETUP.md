# WhatsApp Product Broadcast Setup Guide

ShopVault includes an Admin-only **WhatsApp Product Broadcast** module (`/admin/whatsapp-broadcast`) plus enhanced customer WhatsApp order verification commands.

## 1. Two Broadcast Modes

### Mode A — `COPY_READY` (Recommended for WhatsApp Channels)
- **Important limitation:** WhatsApp Channels do **not** provide a public posting API on Meta Cloud API or OpenWA.
- ShopVault generates privacy-safe captions (name, unique code `SV-XXXXXX` / ASIN / ID, offer price, MRP strikethrough, deal fee when applicable, category, stock, and live product/order link via `getPublicAppUrl()`) plus image links.
- **How to post manually in your WhatsApp Channel:**
  1. Open **Admin → WhatsApp Broadcast → Compose Broadcast**.
  2. Filter and select the products you want to promote.
  3. Keep **Copy-ready for WhatsApp Channel** selected.
  4. Click **Open Image** to download/save the product image, and **Copy Caption** (or **Copy All Captions**).
  5. Open your WhatsApp Channel, attach the image, paste the caption, and post.
  6. Click **Save Copy-Ready Broadcast** to log it in **Broadcast History**.

### Mode B — `PROVIDER_BROADCAST` (Opted-in Subscribers)
- Sends image+caption (with automatic text fallback if image sending fails) via `whatsappSender.ts` (`WHATSAPP_PROVIDER=meta|openwa`) to active rows in `whatsapp_broadcast_subscribers`.
- Sends in batches of `20` with a `350ms` delay between batches, honors per-recipient timelock cooldowns, and skips duplicate `(broadcastId, productId, phone)` sends.
- If total deliveries (`products × subscribers`) exceed `20`, the endpoint responds `202 Accepted` (`status: 'SENDING'`) and finishes processing asynchronously in the background.
- If the provider is unconfigured or `target: 'channel'` is requested, the API does **not** crash — it returns `status: 'channel_not_supported'` and falls back to `COPY_READY`.

## 2. Managing Opted-in Subscribers
- Go to **Admin → WhatsApp Broadcast → Subscribers**.
- Add a phone number (10-digit Indian or E.164 like `+919876543210` / `+63...`) and optional name.
- Use **Deactivate** to softly opt out a subscriber (`isActive: false`); deactivated numbers are immediately excluded from broadcasts.

## 3. Provider & Compliance Notes
- **Explicit opt-in required:** Only add contacts who explicitly consented to receive ShopVault deal messages on WhatsApp.
- **Meta Cloud API:** Marketing broadcasts initiated outside the 24-hour customer service window require pre-approved Meta message templates; raw session messages outside 24h may be rejected by Meta.
- **OpenWA:** Avoid blasting large cold lists to prevent WhatsApp reach-out timelocks (`New chats blocked`). Keep subscriber lists clean and opted-in.
- **Privacy Guarantee:** Broadcast selectors strictly use public product fields — `adminProfit`, `sellerCommission`, `sellerDealAmount`, `brandId`, and Vine Hub fields are never included.

## 4. Environment Variables (Render)
All domains use `getPublicAppUrl()` (`PUBLIC_APP_URL` → `VITE_APP_URL` → `https://shopvault.earnpk.in`). No secrets are stored in the repository.
- `PUBLIC_APP_URL` — e.g. `https://shopvault.earnpk.in`
- `WHATSAPP_ORDER_NUMBER` — ShopVault WhatsApp number used in broadcast captions / post cards for ordering (falls back to `SUPPORT_WHATSAPP_CONTACT`, then omitted gracefully if unset)
- `WHATSAPP_PROVIDER` — `meta` or `openwa`
- Meta: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_GRAPH_VERSION`
- OpenWA: `OPENWA_BASE_URL`, `OPENWA_API_KEY`, `OPENWA_SESSION_ID`

## 5. Customer WhatsApp Order Verification Commands
Customers can message the ShopVault WhatsApp bot from their registered order phone number:
- `ORDERS` / `my orders` / `mera order` — lists latest 5 orders (order no, product, status, amount, date) with link to `/user/orders`.
- `ORDER <order no>` / `ORDERDETAIL <order no>` — returns complete safe details (order no, product, unique code, qty, amount, status, payout/review status where applicable, mediator, masked buyer, dates, invoice status/link, product page link, support link).
- `INVOICE <order no>` — resends invoice PDF (or text summary fallback).
- `BUY <product name | SV-XXXXXX | ASIN>` — returns product details and image.
- Phone ownership is strictly checked (last 10 digits); mismatched numbers receive a verification-required notice without exposing order details.
