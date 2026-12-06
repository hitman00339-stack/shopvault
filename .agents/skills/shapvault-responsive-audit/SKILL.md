---
name: shapvault-responsive-audit
description: Use when verifying any screen is mobile-responsive and accessible.
---

# ShapVault Responsive & Accessibility Audit

Run this audit before completing any UI phase or screen task.

## Viewports to Test

Verify every changed route and component at all five exact widths:
- `320px` (minimum mobile width)
- `390px` (standard mobile width)
- `768px` (tablet / md breakpoint)
- `1024px` (desktop / lg breakpoint)
- `1440px` (wide desktop)

## Required Checks

1. **Horizontal overflow**: Zero horizontal scroll (`scrollWidth <= innerWidth`) at 320, 390, 768, 1024, and 1440.
2. **Tap targets**: All interactive controls on mobile (`<768px`) meet `>= 44x44px` minimum hit area (primary buttons `min-height >= 44px` mobile, `>= 40px` desktop).
3. **Focus visibility**: Visible `2px` accent focus ring with `2px` offset on every button, link, input, tab, and card trigger via keyboard navigation.
4. **Bottom tab bar safe-area inset**: Mobile bottom tab bar respects `env(safe-area-inset-bottom)`, uses glass elevation, and does not overlap page content or sticky CTAs.
5. **Dark mode**: Toggle `[data-theme="dark"]` and inspect every surface, border (`--line` at `rgba(255,255,255,0.1)` minimum), text contrast (WCAG AA `>= 4.5:1`), and status chip.
6. **`prefers-reduced-motion`**: Verify parallax, scale, and slide animations are disabled while opacity fades remain intact.
7. **Responsive rules**:
   - User portal primary actions are thumb-reachable in the bottom 40% of the mobile viewport.
   - Admin/Mediator tables degrade to stacked cards below `md` (`768px`) with no horizontal scroll.
   - Desktop (`>=1024px`) displays the fixed `240px` dark sidebar and hides the mobile bottom tab bar.

## Reporting

Report pass/fail per check and per viewport in `artifacts/audit_<phase>.md` (or `artifacts/final_audit.md` for Phase 8). Flag any failure and fix before proceeding.
