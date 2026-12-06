# Phase R3 Design Review — User Portal Redesign

**Reviewer**: `design-guardian`

## Findings
- **Token Compliance**: Zero raw hex or pixel values in User portal pages/components. Vignettes, hover shifts, and edges use `color-mix(in srgb, ...)` and `tokens.css` variables.
- **Visual Hierarchy**: Discover uses Display price, pulsing urgency `Chip`, full-bleed `Card` media with subtle vignette and floating glass Save button, edge-bleed scroll hint on Active Deals, and desktop-only `"See all"` links.
- **Disputed Card Accent**: Warning left edge (`4px`) applied strictly to Disputed deal cards on `/user/deals`.
- **Bubble Contrast**: User bubbles use `--accent-soft` (`#e8f3ec`) paired with `--ink-on-accent-soft` (`#1d1d1f`) for `14.3:1` contrast in both light and dark modes.

**Verdict**: **APPROVED**. Proceed to Phase R4.
