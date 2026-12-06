# Phase 8 Plan — Motion Pass, Accessibility Audit & Final QA

## Scope
Perform end-to-end verification across all 12 ShapVault routes (10 core routes + parameterized deal/thread/case/log routes), capture visual screenshots of key screens at `390px` and `1440px`, verify motion and `prefers-reduced-motion` behavior, audit accessibility and WCAG AA contrast in both light and dark modes, and produce final QA + ship documentation.

## Deliverables
1. **`artifacts/screenshots/`**: PNG captures at `390px` and `1440px` for `/user/discover`, `/user/deal/deal-studio-01`, `/mediator/queue`, and `/admin/dashboard` (inspected visually).
2. **`artifacts/final_audit.md`**: Pass/fail matrix across all routes × `320 / 390 / 768 / 1024 / 1440` × `light / dark`, plus motion, focus, ARIA, `<th scope="col">`, and contrast checks.
3. **`artifacts/final_design_review.md`**: Final token, layout, glass, and anti-pattern sign-off.
4. **`artifacts/ship_report.md`**: Complete file tree, routes covered, validation checklist, known TODOs, and recommended next steps.
