# Phase R5 Plan — Motion & Micro-Interaction Pass

## Scope
Align every transition, press, sheet open/close, `@media (hover: hover)` desktop gate, and `prefers-reduced-motion` override against `/AGENTS.md` and Phase R5 specifications.

## Token & Dependency Check
- `src/styles/tokens.css` & `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages.

## Deliverables
1. **`src/components/ui/BottomSheet.tsx` + `src/styles/index.css`**:
   - Backdrop fades dim `0 → 0.4` (`220ms`) and blurs `0 → 4px` (`260ms`).
   - Sheet slides up `320ms` spring-like cubic-bezier and slides down `240ms` on close before unmounting (skipping exit delay when `prefers-reduced-motion: reduce`).
   - Keyboard focus trap (`Tab` / `Shift+Tab`), `Esc` close, and focus return to trigger verified.
2. **Hover Gating (`src/styles/index.css`)**:
   - Wrap all remaining `:hover` rules (`.sv-btn--secondary`, `.sv-btn--ghost`, `.sv-btn--danger`, `.sv-sidebar-item`, `.sv-icon-btn`, `.sv-icon-btn--dark`) inside `@media (hover: hover)` so touch viewports never receive sticky hover states.
   - Align `.sv-sidebar-item` transition duration to `var(--dur-tab)` (`200ms`).
3. **`artifacts/motion_audit.md`**:
   - Document verified timings, keyboard trap test, touch hover-isolation test, and `prefers-reduced-motion` results.

## Exit Criteria
- `npm run build` passes with 0 errors
- `artifacts/motion_audit.md` and `artifacts/phase_r5_report.md` written before Phase R6
