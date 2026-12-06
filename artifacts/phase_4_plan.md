# Phase 4 Plan — User Portal: Deal Detail (`/user/deal/:id`)

## Scope
Build `/user/deal/:id` matching `/AGENTS.md` "USER PORTAL / Deal detail".

## Deliverables
1. **`src/pages/user/DealDetailPage.tsx`**:
   - Reads `:id` via `useParams()`; looks up deal from `ALL_DEALS_BY_ID` (`// TODO: wire to API`)
   - Simulated loading (`Skeleton`), not-found (`EmptyState` + button back to `/user/discover`), and claimed state (`Chip tone="success"` + ghost CTA `"View in My Deals"` linking to `/user/deals`)
   - Full-width hero image with scroll-driven parallax (`--scroll-ratio` CSS variable, disabled under `prefers-reduced-motion`)
   - Expandable **Description**, **Terms**, and **Timeline** sections using CSS grid height transition (`sv-accordion-panel`)
   - Floating glass bottom price bar (`sv-floating-cta-bar sv-glass`) with price left and Claim/Buy pill right, respecting `env(safe-area-inset-bottom)` with matching bottom padding on content
2. **Route Registration (`src/App.tsx`)**:
   - Add `/user/deal/:id` route

## Exit Criteria
- `npm run build` passes with 0 errors
- Responsive & accessibility audit passes at `320 / 390 / 768 / 1024 / 1440` in both themes
- `artifacts/audit_phase4.md`, `artifacts/design_review_phase4.md`, and `artifacts/phase_4_report.md` written before Phase 5
