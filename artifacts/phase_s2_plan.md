# Phase S2 Plan — Shop Product Card & Discover Grid

## Scope
Upgrade `/user/discover` to the Amazon/Flipkart shop model powered by `ProductCard`, interactive `Chip` filters, responsive multi-column grids (`2` cols at `390px`, `3` at `768px`, `4` at `1024px`, `5` at `1440px`), and `/user/saved`.

## Token & Brand-Color Exception
- `src/styles/tokens.css` & `src/lib/theme.ts`: untouched.
- Brand hex exception documented in `src/components/shop/SourceBadge.tsx` (`// brand colors — exception per phase_s2_plan`).

## Deliverables
1. **`src/pages/user/DiscoverPage.tsx`**:
   - Top offer-price hero product with full-bleed `media`, vignette, glass Save heart, Display ₹ offer price, MRP strikethrough, discount chip, pulsing availability chip, `"See on [Platform]"` link, `"Order link"`, and `"Buy Now"` CTA.
   - Interactive filter chips row (`All`, `Amazon`, `Flipkart`, `Under ₹2000`, `Under ₹5000`, `Available now`).
   - Horizontal snap-scroll `"Active deals"` (`78vw` mobile / `300px` desktop) using `ProductCard`.
   - Responsive `"All products"` grid (`sv-product-grid`) plus conditional `"Saved"` and `"Recently viewed"` `ProductCard` grids.
2. **`src/pages/user/SavedPage.tsx` (`/user/saved`)**:
   - Saved `ProductCard` grid with `EmptyState` when no items are bookmarked.
3. **`src/App.tsx`**:
   - Wire `/user/saved` route.

## Exit Criteria
- `npm run build` passes with 0 errors
- Playwright audit at `320 / 390 / 768 / 1024 / 1440` × `light / dark` on `/user/discover` & `/user/saved` passes with 0 overflows and 0 tap-target violations
- `artifacts/phase_s2_report.md` and `artifacts/design_review_phase_s2.md` written before Phase S3
