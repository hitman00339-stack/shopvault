# Phase 3 Plan — User Portal: Discover

## Scope
Replace the `/user/discover` placeholder with the full Discover screen per `/AGENTS.md` without modifying `tokens.css`, `theme.ts`, or Phase 2 UI primitives.

## Deliverables
1. **Static Deal Assets & Data**:
   - Minimal geometric SVG visuals in `public/deals/` using ShapVault's locked palette
   - `src/data/deals.ts` defining `Deal`, `Counterparty`, and static arrays (`FEATURED_DEAL`, `ACTIVE_DEALS`, `SAVED_DEALS`, `RECENT_DEALS`) each annotated with `// TODO: wire to API`
2. **Shared Screen Styles (`src/styles/screens.css`)**:
   - Imported in `src/styles/index.css`; consumes only `tokens.css` variables (zero raw hex or px in components/pages)
   - Horizontal snap-scroll track, full-bleed hero card, sticky glass bottom/top controls, and responsive grid helpers
3. **Reusable `BottomSheet` (`src/components/ui/BottomSheet.tsx`)**:
   - Focus-trapped, `aria-modal="true"`, Esc-dismissible, returns focus to trigger on close; used here for location selector and reused in Phases 6–7
4. **Discover Screen (`src/pages/user/DiscoverPage.tsx`)**:
   - Glass bar with interactive location pill + search `Input`
   - 1.2s simulated loading state using `Skeleton` shimmer
   - Full-bleed featured hero card with price + urgency on one line and thumb-reachable primary CTA in the bottom 40% at `390px`
   - Horizontal snap-scroll `"Active deals"` using `Card`
   - Vertical `"Saved"` and `"Recent"` lists with `EmptyState` when search filtering returns empty

## Exit Criteria
- `npm run build` passes with 0 errors
- Zero raw hex or px in `src/` `.tsx`/`.ts` files
- Responsive & accessibility audit passes at `320 / 390 / 768 / 1024 / 1440` in light & dark modes
- `artifacts/audit_phase3.md`, `artifacts/design_review_phase3.md`, and `artifacts/phase_3_report.md` written before Phase 4
