# Phase 3 Design Review (`/user/discover`)

**Reviewer**: `design-guardian`

## Findings
- **Token Compliance**: Zero raw hex colors or raw pixel values in `DiscoverPage.tsx`, `BottomSheet.tsx`, or `src/data/deals.ts`. Product artwork stored as clean static `.svg` files in `public/deals/` using locked ShapVault colors.
- **Contrast Fix Applied**: Updated inline urgency label inside Active Deal cards from `text-warning` to `text-ink-secondary` to guarantee `>= 4.5:1` WCAG AA text contrast on `--surface`, while keeping warning semantics inside `Chip tone="warning"` on the hero card.
- **Glass Discipline**: Glass (`--surface-elevated`) restricted to the sticky location/search bar, mobile top/bottom bars, and `BottomSheet`. Hero, snap, and list cards use solid `--surface` with hairline `--line` and Level-1 elevation.
- **Layout Compliance**: Full-bleed hero card shows price and urgency on one line; `"Active deals"` uses horizontal snap-scroll; `"Saved"` and `"Recent"` render as vertical lists.

**Verdict**: **APPROVED** — zero remaining violations. Proceed to Phase 4.
