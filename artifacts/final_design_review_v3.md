# Final Design Review v3 (Phase S4 — Shop Model)

**Reviewer**: `design-guardian`

## Findings
- **Tokens & Theme Untouched**: `src/styles/tokens.css` and `src/lib/theme.ts` remain locked and unmodified.
- **Brand Color Exception**: Raw hex grep across `src/components`, `src/pages`, and `src/data` returns zero raw hex/px style literals outside the single documented exception in `src/components/shop/SourceBadge.tsx` (`// brand colors — exception per phase_s2_plan`: `#b85d00` Amazon amber, `#1e62d0` Flipkart blue).
- **Visual Defects Caught & Resolved During Screenshot Review**:
  1. Removed duplicate mobile `"See on [Platform]"` link leakage at `>= 768px` (`sv-mobile-see-link` media rule).
  2. Added `!important` media rule on `.sv-fab-mobile` so desktop `/admin/products` never shows the mobile FAB.
  3. Widened mobile `Toast` (`width: calc(100vw - 32px)`) and increased mobile modal-sheet `max-height` (`94dvh`) for clean 2-line toasts and unclipped form actions.
  4. Added `window.scrollTo(0, 0)` on route changes in `AppShell.tsx` so `/user/orders` always opens cleanly at scroll top.

**Verdict**: **APPROVED FOR SHIP**.
