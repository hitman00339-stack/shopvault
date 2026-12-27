# ShopVault Automation — Amazon Order Sync Extension

This additive Chrome MV3 extension automatically reads orders from each friend's already-logged-in Amazon (`www.amazon.in`) Chrome profile every 30 minutes and upserts them directly into ShopVault's existing shared `VineExpected` pool via `POST /api/vine-hub/manual-item`. No Amazon passwords are stored, no Amazon login endpoints are called, no orderer alias is tracked, and the existing Android receiver scanner (`/vine-scan-receiver`) continues working unchanged — now also showing **Qty** in the confirmation popup.

## File Tree

```text
shopvault-automation/
├── README.md
└── extension/
    ├── manifest.json
    ├── background.js
    ├── popup.html
    ├── popup.js
    ├── options.html
    ├── options.js
    └── icons/
        ├── icon16.png
        ├── icon48.png
        └── icon128.png
```

## What Was NOT Touched

- **Zero changes** to `server/prisma/schema.prisma` (reuses existing `VineExpected` columns).
- **Zero changes** to `server/src/index.ts` (`/api/vine-hub/manual-item` was already mounted).
- **Zero new tables**, **zero new routes**, **zero standalone receiver HTML** (`Q8 = b`, `/vine-scan-receiver` stays as the receiver page).
- **Zero changes** to User/Mediator/Admin main portals, Auth/JWT, Orders, Escrow, Commissions, Price Requests, Direct Orders, or Fixed Store flows.
- Only the two explicitly approved minimal ShopVault edits were applied:
  1. `server/src/routes/vineHub.ts` (3 contiguous regions / 4 spots: `requireManualItemAuth`, `/manual-item` middleware swap, optional `trackingId` + upsert by `orderNumber` + non-fatal duplicate `trackingId` skip).
  2. `src/pages/vine/VineReceiverPage.tsx` (added always-visible `Qty` line inside the `"Confirm & Claim Parcel"` popup only; no Orderer chip).

## First-Time Setup Order

1. **Set `EXT_API_KEY` on Render (backend):**
   - Generate a long random secret (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - Never commit this key to git or hardcode it in any file.
   - In Render Dashboard → your ShopVault backend service → **Environment** → add:
     - Key: `EXT_API_KEY`
     - Value: `<your generated secret>`
   - Review the git diff, push your commit to GitHub, and trigger/wait for Render to redeploy.

2. **Install the extension on each of the 3 friends' Chrome browsers:**
   - Open `chrome://extensions`
   - Turn on **Developer mode** (top-right toggle)
   - Click **Load unpacked**
   - Select the `shopvault-automation/extension/` folder
   - Repeat on all 3 Chrome profiles.

3. **`host_permissions` locked to your Render backend:**
   - `extension/manifest.json` already pins `https://shopvault-backend-ul0n.onrender.com/*` alongside `https://www.amazon.in/*` and `https://www.amazon.com/*`.

4. **Configure identical Options on all 3 friends' Chrome profiles:**
   - Click the extension icon → **Options** (no `accountAlias` — all 3 friends use the **exact same settings**):
     - **Amazon Domain:** `www.amazon.in`
     - **ShopVault Backend URL:** `https://shopvault-backend-ul0n.onrender.com` (no trailing slash)
     - **Extension API Key (`EXT_API_KEY`):** paste the exact same secret set in Render
     - **Receiver Location:** e.g. `Hostel Desk`
     - **Sync Interval (minutes):** `30` (range `5–240`)
   - Click **Save Settings**.

5. **Test sync & receiver flow:**
   - Make sure the friend is signed in to `www.amazon.in` in that Chrome profile.
   - Click the extension icon → **Sync Now**.
   - Check popup counters (`Orders`, `Pushed`, `Arriving today`) and errors.
   - Open **Admin → Vine Hub → Pending (Unclaimed)** and verify the order appears (even before shipment — `trackingId` fills in automatically on a later sync once Amazon assigns one).
   - On Android (`/vine-scan-receiver`), scan the parcel barcode once shipped and verify the popup shows image, title, tracking ID, and `Qty`.

## Status Enum & "Arriving Today" Rule

| Status | Match Rule (case-insensitive on `eta_raw`) |
| :--- | :--- |
| `DELIVERED` | contains `"delivered"` |
| `OUT_FOR_DELIVERY` | contains `"out for delivery"` |
| `ARRIVING_TODAY` | contains `"arriving today"`, or `"arriving"` + `/today\|by\s+\d/` |
| `ARRIVING_TOMORROW` | contains `"arriving tomorrow"` |
| `ARRIVING_SOON` | contains `"arriving"` |
| `SHIPPED` | contains `"shipped"` or `"dispatched"` |
| `PREPARING` | contains `"preparing"` or `"packing"` |
| `ORDERED` | contains `"ordered"` |
| `UNKNOWN` | fallback |

- Extension badge shows the count of `ARRIVING_TODAY` orders (red `#e53935` when `> 0`, cleared `#2e7d32` when `0`).
- Desktop notifications fire only on status **transitions** into `ARRIVING_TODAY` or `DELIVERED`.

## Sample Payload (`POST /api/vine-hub/manual-item`)

Header: `x-api-key: <EXT_API_KEY>`

```json
{
  "orderNumber": "407-1234567-8901234",
  "trackingId": "376272876524",
  "productTitle": "Wireless Earbuds (x1), Silicone Case (x2)",
  "productImageUrl": "https://m.media-amazon.com/images/I/example.jpg",
  "available": 3,
  "expectedDate": "Arriving Today by 9 PM"
}
```

- Single-item orders send the exact single product title (no `(x1)` suffix).
- Multi-item orders concatenate `"Title A (xN), Title B (xM), ..."` truncated to `300` chars; `available` is the total quantity across all items; `productImageUrl` is the first item's image.
- `trackingId` is omitted when the order has not shipped yet.
- `expectedDate` is truncated to `48` chars.
- No `ordererAlias` field is sent; `assignedToName`, `assignedToType`, and `recipient` stay `null`.

## Troubleshooting

| Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| Red badge `"!"` | Backend URL or `EXT_API_KEY` not set, or signed out of Amazon | Open extension **Options** and save URL + key; sign into `www.amazon.in` in this Chrome profile |
| `Orders: 0` / empty sync | Not logged into Amazon in this profile, or Amazon HTML changed | Log into `www.amazon.in/gp/your-account/order-history`; if still `0`, update selectors in `parseOrderList` / `extractItemsFromHtml` in `extension/background.js` |
| `trackingId` missing on order | Order has not shipped yet | Expected — the extension upserts the row now and fills `trackingId` automatically on a later sync |
| `HTTP 401` in popup | `EXT_API_KEY` in Options does not match Render env var (or Render not redeployed) | Verify exact value in Render env vars, redeploy, and re-paste in Options |
| `trackingSkipped: true` in backend logs | Duplicate `trackingId` already belongs to a different `orderNumber` | Expected non-fatal guard — warning is logged and other fields still update |

## Rollback Plan

- **Instant pause (zero ShopVault impact):** Open `chrome://extensions` on each friend's Chrome and toggle **ShopVault Order Sync** off.
- **Full backend + UI rollback:** Revert the 3 regions in `server/src/routes/vineHub.ts` and the single `Qty` `<span>` in `src/pages/vine/VineReceiverPage.tsx`, then redeploy. Existing `VineExpected` records remain intact.
