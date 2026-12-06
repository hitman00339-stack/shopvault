# Phase S1 Plan — Data Model + Admin Product Management

## Scope
Implement ShapVault's real shop data model (`Product`, `OrderSubmission`), `localStorage`-backed product & order stores, and the gated Admin Product Management views (`/admin/products`, `/admin/products/new`, `/admin/products/:id/edit`).

## Token & Brand-Color Exception
- `src/styles/tokens.css` and `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages (native `FileReader` data-URL image upload, native CSS, `lucide-react`, existing primitives).
- **Documented Hex Exception**: Per Phase S1.2 / S4.3 specifications, `Amazon` (`#b85d00` text / `rgba(217, 119, 6, 0.16)` tint) and `Flipkart` (`#1e62d0` text / `rgba(40, 116, 240, 0.16)` tint) brand colors are applied inline exclusively in `src/components/shop/SourceBadge.tsx` with the comment `// brand colors — exception per phase_s2_plan`. All other UI colors consume locked CSS tokens.

## Deliverables
1. **`src/data/products.ts` & `src/lib/shopStore.ts`**:
   - `Product` and `OrderSubmission` TypeScript interfaces.
   - 9 realistic seeded products (INR MRP & offer prices, Amazon & Flipkart mix, including available, low-stock `< 5`, and sold-out items) marked `// TODO: wire to API`.
   - Seeded sample orders (`pending`, `approved`, and `deadline-passed` test cases) plus `localStorage` helpers (`sv_products`, `sv_orders_<userId>`, `sv_saved_products`, `sv_recent_products`).
2. **`src/components/shop/SourceBadge.tsx` & `src/components/ui/Toast.tsx`**:
   - `SourceBadge` for `"Amazon"` / `"Flipkart"` pills (16% brand tint + full-color text).
   - `Toast` glass notification (`2400ms` auto-dismiss, top-center mobile, top-right desktop).
3. **`src/components/shop/ProductCard.tsx` (initial shared card for Admin live preview + S2 Discover)**:
   - Compact 1:1 media, floating source badge & save heart, availability dot, offer price + MRP strikethrough + discount chip, `"See on [Platform]"`, `"Buy Now"`, and `"Order link"`.
4. **Admin Product Pages (`src/pages/admin/ProductsPage.tsx`, `src/pages/admin/ProductFormPage.tsx`)**:
   - `/admin/products`: desktop `Table` + mobile `Card` list, search + status/platform filter chips, `"Add product"` desktop button + mobile FAB above bottom bar.
   - `/admin/products/new` & `/admin/products/:id/edit`: image upload (`<= 2MB`, data URL), name (`<= 80` chars), two selectable source platform tiles (`Amazon` / `Flipkart`), domain-validated `https://` source URL, numeric `available` stepper (`0–9999`), ₹ MRP & Offer price (`offerPrice < actualPrice`), live right/bottom `ProductCard` preview, save toast + redirect.
   - Wired under `<RequireAdmin>` in `src/App.tsx` and added to `PORTAL_NAV.admin` in `AppShell.tsx`.

## Exit Criteria
- `npm run build` passes with 0 errors
- `/admin/products*` blocked when `ADMIN_ENABLED = false`; functional & audited at `320 / 390 / 768 / 1024 / 1440` × `light / dark` when `ADMIN_ENABLED = true`
- `artifacts/phase_s1_report.md` and `artifacts/design_review_phase_s1.md` written before Phase S2
