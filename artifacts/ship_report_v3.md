# ShapVault Ship Report v3 — Shop Business Model

**Build Status**: `npm run build` (`tsc -b && vite build`) **PASS** (`3.64s`, 0 errors)  
**Responsive & A11y Sweep**: **110 / 110** production checks + **30 / 30** admin product dev checks = **140 / 140 PASS**

## Product Spec Recap & Enforcement
1. **Product Model (`src/data/products.ts`)**: `id`, `name`, `imageUrl`, `sourcePlatform` (`"amazon" | "flipkart"`), `sourceUrl` (used for both `"See on [Platform]"` and `"Order link"`), `available`, `actualPrice` (MRP ₹), `offerPrice` (ShapVault ₹), `status` (`"active" | "paused" | "sold_out"`), `createdAt`, `updatedAt`.
2. **Shop Card (`src/components/shop/ProductCard.tsx`)**: 1:1 media, floating glass `SourceBadge` + Save heart, availability dot (`success >= 5`, `warning 1–4`, `danger 0`), INR offer price + MRP strikethrough + `-%` chip, external `"See on Amazon/Flipkart"` + `"Order link"` (`target="_blank"`), and `"Buy Now"` CTA (disabled with `"Sold out"` when unavailable).
3. **Buy Now & 20-Hour Rule (`src/components/shop/BuyNowSheet.tsx`)**:
   - Mobile `< 768px` opens as `BottomSheet` (`variant="sheet"`); desktop `>= 768px` opens as `520px` centered modal (`variant="modal"`).
   - Enforces `Order ID` (`>= 6` chars) and `Order confirmation URL` (`https://...`).
   - **Two places the 20-hour rule appears** (both verified at `320`–`1440px`):
     1. **Order form (`DeadlineNotice` card)**: bordered warning card (`1px --warning` 40%, `8%` tint) with pulsing dot, Clock icon, `"DEADLINE"`, exact 20-hour notice, and live `XXh XXm` countdown (`Date.now() + 20h`).
     2. **Success confirmation screen (`Order submitted.`)**: repeats the exact same `DeadlineNotice` card alongside the formatted `Deadline: DD MMM, HH:MM` timestamp and `"Order submitted. Don't forget the 20-hour window."` toast.
4. **Orders Tracking (`/user/orders`, `src/pages/user/OrdersPage.tsx`)**: Lists persisted `OrderSubmission` entries from `localStorage` (`sv_orders_demo-user`) with live ticking countdowns, `"Deadline passed"` warning chip, and `"Reopen form"` action.

## Route Inventory & `ADMIN_ENABLED` Status

| Route | Portal / Guard | `ADMIN_ENABLED = false` (Production) | `ADMIN_ENABLED = true` (Internal) |
| --- | --- | --- | --- |
| `/` | Public Landing | Live | Live |
| `/user/discover` | User (`variant="user"`) | Live (Hero + Active snap + Filterable grid + Saved/Recent) | Live |
| `/user/orders` | User (`variant="user"`) | Live | Live |
| `/user/saved` | User (`variant="user"`) | Live | Live |
| `/user/thread`, `/user/thread/:id` | User (`variant="user"`) | Live | Live |
| `/user/profile`, `/user/deals`, `/user/deal/:id` | User (`variant="user"`) | Live | Live |
| `/mediator/queue`, `/mediator/case*`, `/mediator/log*` | Mediator (`variant="mediator"`) | Live | Live |
| `/admin`, `/admin/products`, `/admin/products/new`, `/admin/products/:id/edit`, `/admin/*` | `<RequireAdmin>` | `"This area is not available."` (`EmptyState`) | Live Admin Portal + Product Management |

## Remaining TODOs
1. **Backend API**: Replace `// TODO: wire to API` stores in `src/data/products.ts`, `src/lib/shopStore.ts`, `src/data/deals.ts`, `src/data/mediator.ts`, and `src/data/admin.ts` with real REST/GraphQL endpoints and atomic inventory decrement on approved orders.
2. **Real Image Upload**: Replace `FileReader` data-URL `localStorage` persistence in `ProductFormPage.tsx` with signed object-storage uploads (S3/GCS/Cloudinary).
3. **Admin Authentication**: Replace `const ADMIN_ENABLED = false` in `src/components/auth/RequireAdmin.tsx` with verified server-side admin RBAC/SSO session checks.
4. **Order Verification Workflow**: Connect submitted `OrderSubmission` records (`pending`) to Mediator/Admin verification queues so disputed offer-price claims flow directly into `/mediator/case/:id`.

## Single Manual Check Recommended Next
Open `BuyNowSheet` on `/user/discover` on a **real mobile device** (iOS Safari / Android Chrome) and tap into the `Order confirmation URL` input to verify how the virtual keyboard pushes/scrolls the `DEADLINE` card and `"Submit order form"` button inside the `94dvh` bottom sheet.
