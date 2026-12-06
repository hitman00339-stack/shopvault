# Phase R2 Plan — Visual Upgrade Pass

## Scope
Refine existing UI primitives (`Card`, `Button`, `Input`, `Chip`) without rebuilding them or modifying `tokens.css` / `theme.ts`.

## Token & Dependency Check
- `src/styles/tokens.css`: untouched. Uses `color-mix(in srgb, ...)` and existing CSS tokens for hover/shadow/inset refinements.
- `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages.

## Deliverables
1. **`src/components/ui/Card.tsx`**:
   - Add `media?: ReactNode` (full-bleed top slot with `--r-md` top corners and subtle bottom inner shadow) and `elevated?: boolean` (`--surface-elevated` glass).
   - Gate desktop hover (`translateY(-1px)` + `--elev-2` over `220ms`) inside `@media (hover: hover)`; press `scale(0.985)` over `140ms ease-out`, release `180ms`.
2. **`src/components/ui/Button.tsx`**:
   - Primary button top inner highlight (`12%` white inset) + `@media (hover: hover)` deeper accent via `color-mix(...)` over `160ms`.
   - Add `leadingDot?: boolean` pulsing white status dot (respects `prefers-reduced-motion`).
3. **`src/components/ui/Input.tsx`**:
   - Search variant (`type="search"`) auto-renders `Search` icon, applies subtle `--canvas` inset background on focus, and reveals clear (`X`) button when non-empty (`>= 44×44px` mobile tap target).
   - Add `size?: "md" | "lg"`.
4. **`src/components/ui/Chip.tsx`**:
   - Add `pulse?: boolean` rendering a softly pulsing status dot (`2.4s` loop, `0.6→1`, disabled under `prefers-reduced-motion`).

## Exit Criteria
- `npm run build` passes with 0 errors
- Zero raw hex/px in `src/components/`, `src/pages/`, `src/data/`
- `artifacts/phase_r2_report.md` written before Phase R3
