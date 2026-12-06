---
name: shapvault-screen-builder
description: Use when building a new portal screen (Discover, Deal detail, Queue, Case detail, Dashboard, etc.).
---

# ShapVault Screen Builder

Follow this step-by-step protocol when building or updating any ShapVault portal screen:

1. **Read `/AGENTS.md` portal section**: Review the exact layout, components, and interaction requirements for the target portal (User, Mediator, or Admin).
2. **List required components**: Identify every UI primitive, layout shell element, and screen-specific composition needed.
3. **Check `src/components/ui/`**: Inspect existing primitives (`Button`, `Input`, `Chip`, `Card`, `Skeleton`, `EmptyState`, `Avatar`, `Sheet`, `Table`, etc.) and reuse them instead of duplicating styles or building one-off components.
4. **Enforce locked tokens**: Load `shapvault-design-tokens` and consume CSS custom properties only — zero raw hex or pixel literals in components.
5. **Build mobile-first at `390px`**:
   - Ensure `24px` mobile page padding (`--space-24`).
   - Keep User portal primary actions thumb-reachable in the bottom 40% of the viewport.
   - Verify `320px` does not overflow horizontally.
6. **Adapt to `768px`, `1024px`, and `1440px`**:
   - `768px`: collapsible left rail / tablet grids.
   - `1024px` / `1440px`: fixed `240px` dark sidebar; User portal centered up to `1280px`; Admin/Mediator full-width data density; desktop tables use sticky `<th scope="col">` headers.
7. **Handle empty & loading states**: Use `EmptyState` until real data exists (never bare `"No data."`), and `Skeleton` shimmer during loading simulation.
8. **Run responsive audit**: Execute `shapvault-responsive-audit` across all 5 widths (`320 / 390 / 768 / 1024 / 1440`) and both themes (`light` / `dark`) before reporting completion.
