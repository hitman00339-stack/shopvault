# Phase R6 Plan — Final Audit & Ship Report v2

## Scope
Run the complete responsive, accessibility, contrast, and security-gate sweep across all ShapVault routes in both light and dark modes, verify `ADMIN_ENABLED=false` production behavior, capture `390px` and `1440px` `v2` screenshots, and deliver `final_audit_v2.md`, `final_design_review_v2.md`, and `ship_report_v2.md`.

## Verification Steps
1. Temporarily set `ADMIN_ENABLED = true` in a dev-only pass to sweep `/admin/dashboard`, `/admin/users`, `/admin/deals`, `/admin/settings` at `320 / 390 / 768 / 1024 / 1440` × `light / dark`, then immediately restore `ADMIN_ENABLED = false`.
2. Run final `npm run build` (`tsc -b && vite build`) with `ADMIN_ENABLED = false`.
3. Serve the production build via `vite preview` and verify:
   - `/admin` and `/admin/*` render `"This area is not available."` (`EmptyState` + `"Return home"`)
   - Dev-only portal switcher does NOT render in production (`import.meta.env.DEV === false`)
   - All Landing, User (`4` routes), and Mediator (`3` routes) pass `320 / 390 / 768 / 1024 / 1440` × `light / dark` with `0` overflows, `0` tap-target violations, `0` console errors, `<th scope="col">`, `aria-label` on icon-only buttons, and WCAG AA contrast.
4. Capture `v2` screenshots at `390px` and `1440px` in `artifacts/screenshots/v2/` for Landing, Discover, Deal Detail, My Deals, Thread, Mediator Queue, Mediator Case, and Mediator Log.
5. Grep `src` for raw hex/px and `ADMIN_ENABLED` before writing final artifacts.
