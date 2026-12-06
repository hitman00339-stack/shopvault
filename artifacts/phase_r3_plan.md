# Phase R3 Plan — User Portal Redesign

## Scope
Elevate all four User Portal screens (`/user/discover`, `/user/deal/:id`, `/user/deals`, `/user/thread/:id`) using the refined R2 primitives and locked tokens.

## Token & Dependency Check
- `src/styles/tokens.css` & `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages.

## Deliverables
1. **`/user/discover` (`DiscoverPage.tsx`)**:
   - Hero card with `media`, CSS `--ink` 20% corner vignette, top-right floating glass Save heart button (`200ms` cross-fade), Display price, pulsing urgency `Chip`, counterparty `Avatar`, and thumb-reachable `"Inspect & Claim Deal"` CTA (`leadingDot`).
   - Snap-scroll `"Active deals"` (`82vw` mobile / `320px` desktop) with `media`, `H2` price, urgency chip, tiny avatar, and right-edge fade scroll hint.
   - `"Saved"` (`1:1` thumb + chip) and quieter `"Recently viewed"` (no chip) vertical cards; `900ms` skeleton shimmer (3 hero + 3 card shimmers) cross-fading to content; desktop-only `"See all"` section buttons.
2. **`/user/deal/:id` (`DealDetailPage.tsx`)**:
   - `-8%` scroll-driven parallax (disabled under `prefers-reduced-motion`), `280ms` price fade-up, `"Message mediator"` secondary ghost link in floating glass price bar, `180°` rotating chevron accordions (`220ms`), counterparty `"View profile"` `BottomSheet`, and 3-item transparent neutral trust strip.
3. **`/user/deals` (`DealsPage.tsx`)**:
   - Sliding segmented tab indicator (`transform` over `220ms`), `120ms` panel cross-fade, leading colored status dot per card, `4px` warning edge accent exclusively on Disputed cards, and `EmptyState` with ghost `"Browse deals"` secondary button.
4. **`/user/thread/:id` (`ThreadPage.tsx` + `ThreadView.tsx`)**:
   - `--accent-soft` user bubbles and `--surface` mediator bubbles with `4px` speaker-side tail corner + `180ms` message slide-in, centered hairline system dividers, sticky glass composer with disabled `Paperclip` ghost button and primary icon Send button, and clean header with back chevron + deal `Chip`.

## Exit Criteria
- `npm run build` passes with 0 errors
- Audit across `320 / 390 / 768 / 1024 / 1440` × `light / dark` on all 4 user routes passes with 0 overflows and 0 tap-target violations
- `artifacts/audit_phase_r3.md`, `artifacts/design_review_phase_r3.md`, and `artifacts/phase_r3_report.md` written before Phase R4
