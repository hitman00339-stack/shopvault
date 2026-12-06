# Phase S1 Report — Data Model + Admin Product Management

**Status**: Complete and verified.

## Files Created / Changed
- `src/data/products.ts` (`Product`, `OrderSubmission`, 9 seeded INR products + 3 seeded orders, `// TODO: wire to API`)
- `src/lib/shopStore.ts` (`localStorage` persistence for `sv_products`, `sv_orders_<userId>`, saved/recent IDs, `formatINR`, `discountPercent`)
- `src/components/shop/SourceBadge.tsx` (`Amazon` amber & `Flipkart` blue badge with documented exception comment)
- `src/components/shop/ProductCard.tsx`
- `src/components/ui/Chip.tsx` (`interactive` & `active` prop support)
- `src/components/ui/Toast.tsx` + `src/components/ui/index.ts`
- `src/styles/shop.css` + `src/styles/index.css`
- `src/pages/admin/ProductsPage.tsx` (`/admin/products`)
- `src/pages/admin/ProductFormPage.tsx` (`/admin/products/new`, `/admin/products/:id/edit`)
- `src/App.tsx` (added `/admin/products*` wrapped in `<RequireAdmin>`)
- `src/components/layout/AppShell.tsx` (added `Products` to `PORTAL_NAV.admin`)

## Verification
- `npm run build`: **PASS** (0 errors)
- Temporary `ADMIN_ENABLED=true` Playwright audit across `/admin/products`, `/admin/products/new`, `/admin/products/prod-sony-wh1000/edit` (`320 / 390 / 768 / 1024 / 1440` × `light / dark`): **30 / 30 PASS** (0 overflows, 0 small tap targets, domain/price validation & save toast verified).
- Restored `ADMIN_ENABLED = false` immediately after S1 audit.
