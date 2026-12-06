# Phase 7 Plan — Admin Portal

## Scope
Build all four Admin Portal screens (`/admin/dashboard`, `/admin/users`, `/admin/deals`, `/admin/settings`) plus a reusable two-step destructive confirmation `BottomSheet` (`ConfirmSheet`) per `/AGENTS.md`.

## Deliverables
1. **`src/components/ui/ConfirmSheet.tsx`**:
   - Two-step confirmation `BottomSheet` for destructive actions (Step 1 review → Step 2 explicit danger confirm). Never uses `window.confirm()`.
2. **`src/data/admin.ts`**:
   - Static KPI, volume chart series, mediator load, recent signups, users/mediators, deals ledger, and permission definitions marked with `// TODO: wire to API`.
3. **`src/pages/admin/DashboardPage.tsx` (`/admin/dashboard`)**:
   - 4 KPI cards (`Active users`, `GMV`, `Open disputes`, `Mediator SLA`) with value, label, trend arrow, and delta.
   - Lightweight hand-rolled SVG volume trend chart using locked CSS tokens (max 4 semantic colors).
   - Side-by-side desktop / stacked mobile `"Mediator load"` and `"Recent signups"` cards.
4. **`src/pages/admin/UsersPage.tsx` (`/admin/users`)**:
   - Filter chips (`All`, `Active`, `Suspended`, `Pending`).
   - Full-width desktop `Table` with hover glass action menu (`Edit`, `Suspend`, `View`); mobile `Card` list with status `Chip` and overflow sheet; two-step `ConfirmSheet` on `Suspend`.
5. **`src/pages/admin/DealsPage.tsx` (`/admin/deals`)**:
   - Status tabs + search `Input`, filterable desktop `Table` / mobile `Card` list, read-only detail `BottomSheet` on row click.
6. **`src/pages/admin/SettingsPage.tsx` (`/admin/settings`)**:
   - Role-gated visibility (Admin vs Mediator preview toggle; Mediator view hides admin settings).
   - Permission switches and two-step `ConfirmSheet` for `Delete role` and `Revoke access`.

## Exit Criteria
- `npm run build` passes with 0 errors
- Responsive & accessibility audit passes at `320 / 390 / 768 / 1024 / 1440` in both themes
- `artifacts/audit_phase7.md`, `artifacts/design_review_phase7.md`, and `artifacts/phase_7_report.md` written before Phase 8
