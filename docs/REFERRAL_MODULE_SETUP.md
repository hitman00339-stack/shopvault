# ShopVault WhatsApp Referral & Reward Module — Setup & Rollback Guide

This module lives in complete isolation on top of ShopVault:
- **Backend:** `server/src/routes/referral/`, `server/src/services/referral/`, `server/src/middleware/referral/`, `server/src/utils/referral/` mounted at `/api/referral/v1`.
- **Database:** 17 additive `referral_*` tables in Supabase Postgres (zero foreign keys to existing ShopVault models).
- **Frontend:** `src/modules/referral/public/*`, `src/modules/referral/admin/*`, `src/modules/referral/referral.css`, `src/lib/referralApi.ts`.

## Required / Optional Environment Variables (Render Backend)

### Core (Recommended)
- `REFERRAL_SIGNING_SECRET` — Dedicated HMAC/JWT secret for referral attribution tokens & OTP proofs (if unset, derives from `JWT_SECRET`).
- `REFERRAL_HASH_SALT` — Dedicated salt for hashing OTP codes, historical IPs, destinations, and WhatsApp sender hashes.
- `REFERRAL_TRUST_PROXY_HOPS` — Number of trusted reverse-proxy hops (default `1` in production on Render, `0` locally).

### OTP Delivery (SMS-Only Referral Registration — Bulk Blaster BioOTP API)
- **Strictly SMS-only for `/referral/register`:** No Email OTP fallback is used on the referral flow even if `RESEND_API_KEY` is configured.
- **Bulk Blaster BioOTP API (set `BULKBLASTER_SMS_API_KEY` on Render only — never commit real keys):**
  - `REFERRAL_SMS_PROVIDER=bulkblaster`
  - `BULKBLASTER_SMS_API_KEY=<set-on-render-only>`
  - `BULKBLASTER_SMS_BASE_URL=https://bulkblaster-biotp-api-290441563653.asia-south1.run.app` (default if omitted)
  - `BULKBLASTER_SENDER_TYPE=DPCORN` (default if omitted)
  - Sends `POST ${BULKBLASTER_SMS_BASE_URL}/send-otp` with `Content-Type: application/json` and body fields `{ apiKey, phone, otp, senderType }` (no `message` field). Requires HTTP 2xx AND `success === true`.
- **Dev/test mock only:** `REFERRAL_ALLOW_DEV_OTP="true"` (strictly ignored when `NODE_ENV === 'production'`).
- **Other optional SMS Gateway Slots (unwired placeholders until SDK/HTTP calls are enabled):**
  - `FAST2SMS_API_KEY`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `AWS_SNS_REGION`

### WhatsApp Automated Replies & Webhook (`meta` or `openwa`)
- `WHATSAPP_PROVIDER` — Outbound & inbound provider selector: `meta` (Meta Cloud API) or `openwa`.
- `PUBLIC_APP_URL` — Public frontend origin used inside WhatsApp referral links, dashboard links, and product fallback links (e.g. `https://shopvault-two.vercel.app`).
- **Meta Cloud API (`WHATSAPP_PROVIDER=meta`):**
  - `WHATSAPP_PHONE_NUMBER_ID` — Meta WhatsApp Business phone number ID.
  - `WHATSAPP_ACCESS_TOKEN` — Meta Graph API bearer token (set on Render only; never commit or log).
  - `WHATSAPP_GRAPH_VERSION` — Graph API version (default: `v20.0`).
  - `WHATSAPP_WEBHOOK_VERIFY_TOKEN` — Token echoed during Meta webhook `GET /api/referral/v1/whatsapp/webhook` verification.
  - `WHATSAPP_APP_SECRET` — App secret for `x-hub-signature-256` HMAC verification.
- **OpenWA (`WHATSAPP_PROVIDER=openwa`):**
  - `OPENWA_BASE_URL` — Base URL of your OpenWA REST service (e.g. `https://openwa.example.com`).
  - `OPENWA_API_KEY` — API key sent as `x-api-key` / `Authorization: Bearer` on outbound calls and verified on inbound webhooks (`x-api-key` checked first, `Authorization: Bearer` fallback).
  - `OPENWA_SESSION_ID` — Active OpenWA session ID (default endpoints: `POST /api/<sessionId>/sendText` and `POST /api/<sessionId>/sendImage`).
  - `OPENWA_WEBHOOK_SECRET` *(optional)* — Raw-body HMAC-SHA256 signing secret validated against `x-hub-signature-256` or `x-webhook-signature` on inbound OpenWA webhooks.
- **Core ShopVault Registration & Mediator Reminders (shared sender):**
  - Core `/api/auth/send-otp` (signup) sends **WhatsApp OTP first** (`5 min` expiry, HMAC-SHA256 hashed in `User.otpCode`) and auto-falls back to Email via Resend if WhatsApp is unavailable. Referral `/referral/register` stays Bulk Blaster SMS-only.
  - `OVERDUE_REVIEW_THRESHOLD_HOURS` — Overdue review threshold for mediator reminders (default: `240` = 10 days).
  - `MEDIATOR_REMINDER_COOLDOWN_HOURS` — Minimum cooldown between repeat mediator reminders (default: `24`). Reminders send WhatsApp first → Email fallback and track `mediatorReminderChannel`, `mediatorReminderStatus`, and `mediatorReminderCount` on `Order`.
- **Byte-exact Meta HMAC verification:** `server/src/index.ts` mounts `express.raw({ type: '*/*', limit: '1mb' })` specifically on `/api/referral/v1/whatsapp/webhook` before `express.json(...)` so `x-hub-signature-256` verifies against the exact raw request bytes without affecting any other route.
- **Supported inbound commands:**
  - `JOIN <CODE>` — Case-insensitive; validates code exists, is unused/unexpired, and sender matches registered mobile (last 10 digits). Atomically marks **Contact Verified** and sends 2 replies once (Approval + Welcome with referral link, channel link, and dashboard link). Duplicate webhook retries never re-send welcome/approval replies. Invalid/expired/wrong-phone sends 1 failure reply (cooled down per phone/reason).
  - `BUY <query>` / `PRODUCT <query>` / raw 10-char ASIN / Amazon product URL — Looks up **only public, visible, active** products (never exposes hidden/draft products, `adminProfit`, `sellerCommission`, `brand`, or mediator commission). Masks `REQUEST` items as `"Price on Request"`. Sends image + text for single matches (canonical `/dp/<ASIN>` or ShopVault link), top 2–3 summary for multiple matches, or a browse link when nothing matches.
- **Safety:** Outbound adapter enforces a 7s timeout, never logs API keys/tokens/OTP, and inbound auto-replies are rate-limited per phone.
- **Honesty disclosure:** WhatsApp Channels do **not** provide a public API to verify individual follower/member identity or join/leave events. Unique code receipt verifies sender contact (**Contact Verified**), never continuous channel membership. If the webhook is not configured, admins use the manual **Mark Contact Verified** button (requires a mandatory logged note).

## First-Time Launch Steps
1. Set the optional env vars above on Render and redeploy.
2. Sign in to the ShopVault Admin panel (`/admin`) and open **Referrals** → **Campaigns** (`/admin/referrals/campaigns`).
3. Create your active campaign (`status: ACTIVE`, `targetReferrals: 20`, `retentionDays: 7`, `whatsappChannelUrl`, `whatsappVerifyNumber`, `supportContact`, `rulesText`).
4. Add showcase products and eligible rewards (manual admin approval is always required before dispatch).
5. Share `/referral` publicly; participants receive personal links formatted as `/r/<CODE>`.

## Rollback Instructions
1. **Frontend/Backend code:** Checkout `main` (or revert the `feat/referral-module` merge commit). Existing ShopVault routes, auth, Vine Hub, Deals, Orders, and Escrow are unaffected.
2. **Database tables (optional, only if you want to drop new empty data):** Run `DROP TABLE` only on the 17 `referral_*` tables — zero existing ShopVault tables reference them.
