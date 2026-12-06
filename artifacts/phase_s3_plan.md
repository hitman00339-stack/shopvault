# Phase S3 Plan — Buy Now Flow + 20-Hour Rule

## Scope
Implement the complete Buy Now modal/sheet order submission flow with the prominent 20-hour deadline rule (both on the order form and on the success screen), `localStorage` order persistence (`sv_orders_<userId>`), `/user/orders`, `/user/profile`, and the 5-item User bottom tab bar (`Discover`, `Orders`, `Saved`, `Thread`, `Profile`).

## Token & Dependency Check
- `src/styles/tokens.css` & `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages.

## Deliverables
1. **`src/components/ui/BottomSheet.tsx` & `src/components/ui/Input.tsx`**:
   - Add `variant?: "sheet" | "modal"` on `BottomSheet` (desktop centered modal `max-width: 520px`, mobile full-height sheet with drag handle).
   - Add `'url'` to `InputProps` `type`.
2. **`src/components/shop/BuyNowSheet.tsx`**:
   - Responsive `variant` (`"modal"` on `>= 768px`, `"sheet"` on `< 768px`).
   - Header (`"Submit your order"` + `Close` button), product summary strip (`56px` thumb, name, ₹ offer price, `"via Amazon/Flipkart"`), `"HOW IT WORKS"` 3 numbered micro-steps, `"Open [Platform] order page ↗"` link, validated `Order ID` (`>= 6` chars) + `Order confirmation URL` (`https://...`), prominent bordered warning `DEADLINE` card with pulsing dot + live `"You have XXh XXm left"` countdown (`Date.now() + 20h`), full-width `"Submit order form"`, and `"Cancel"`.
   - Success screen (`240ms` cross-fade): centered `48px` `CheckCircle2`, `"Order submitted."`, 24h verification note, **second appearance of the 20-hour deadline note Card**, formatted `Deadline: DD MMM, HH:MM`, `"View in My Orders"`, `"Back to shop"`, plus `Toast` (`"Order submitted. Don't forget the 20-hour window."`).
3. **`src/pages/user/OrdersPage.tsx` (`/user/orders`) & `src/pages/user/ProfilePage.tsx` (`/user/profile`)**:
   - Orders list with product thumb, order ID, submitted time, live countdown, status chip (`Pending` / `Approved` / `Rejected`), `"Deadline passed"` warning chip + `"Reopen form"` action, and `EmptyState`.
4. **Navigation (`AppShell.tsx`, `App.tsx`, `DiscoverPage.tsx`, `SavedPage.tsx`)**:
   - Wire `BuyNowSheet` into `DiscoverPage`, `SavedPage`, and `OrdersPage`.
   - Add `Orders`, `Saved`, and `Profile` to User portal navigation (`5` bottom tabs tested at `320px`).

## Exit Criteria
- `npm run build` passes with 0 errors
- Full audit across User routes + Buy Now modal/sheet states + 20-hour deadline notes + 5-item bottom bar at `320px`
- `artifacts/phase_s3_report.md` and `artifacts/design_review_phase_s3.md` written before Phase S4
