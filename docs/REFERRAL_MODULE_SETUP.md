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

### OTP Delivery (Option c — Provider Adapter)
- **Active now:** Email OTP via existing `RESEND_API_KEY` + `RESEND_FROM_EMAIL`.
- **Dev/test mock only:** `REFERRAL_ALLOW_DEV_OTP="true"` (strictly ignored when `NODE_ENV === 'production'`).
- **Optional SMS Gateway Slots (unwired until credentials & gateway SDK/HTTP calls are enabled):**
  - `REFERRAL_SMS_PROVIDER` (`FAST2SMS` | `MSG91` | `TWILIO` | `AWS_SNS`)
  - `FAST2SMS_API_KEY`
  - `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`
  - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`
  - `AWS_SNS_REGION`

### WhatsApp Business Platform / Cloud API Webhook (Optional)
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN` — Token echoed during Meta webhook `GET /api/referral/v1/whatsapp/webhook` verification.
- `WHATSAPP_APP_SECRET` — App secret for `x-hub-signature-256` HMAC verification.
- **Note for byte-exact Meta HMAC verification:** Currently `server/src/index.ts` parses JSON globally before routes run (to keep existing-file changes minimal at 2 lines). When enabling live Meta webhook traffic in production, add `express.raw({ type: '*/*' })` specifically for `/api/referral/v1/whatsapp/webhook` before `express.json(...)` in `server/src/index.ts`.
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
