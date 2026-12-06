# Phase 5 Plan — User Portal: My Deals & Mediator Thread

## Scope
Build `/user/deals` (5a) and `/user/thread/:id` (5b) per `/AGENTS.md` using Phase 2 primitives and a shared `ThreadView` component.

## Deliverables
1. **`src/components/thread/ThreadView.tsx`**:
   - Reusable thread renderer supporting `user` (right-aligned accent-tinted glass bubble), `mediator` (left-aligned `--surface` bubble), `system` (centered micro-text with hairline divider, never a bubble), and `internal` (monospace micro-label + muted surface for Mediator Portal Phase 6c).
   - Sticky bottom composer bar (`sv-thread-composer sv-glass`) positioned above the mobile tab bar and respecting `env(safe-area-inset-bottom)`.
2. **`src/pages/user/DealsPage.tsx` (`/user/deals`)**:
   - Accessible `tablist` for `Active`, `Pending`, `Completed`, `Disputed` with animated active underline indicator and `120ms` content cross-fade.
   - Each deal row rendered as a `Card` with status `Chip`, counterparty `Avatar` + name, title, amount, and context action (`Open mediator chat` → `/user/thread/:id` for Disputed rows).
   - Empty tab renders `EmptyState` with primary action back to `/user/discover`.
3. **`src/pages/user/ThreadPage.tsx` (`/user/thread/:id` & `/user/thread`)**:
   - Header showing mediator name, deal status `Chip`, and back link to `/user/deals`.
   - Append-only local message state with `ThreadView`.

## Exit Criteria
- `npm run build` passes with 0 errors
- Responsive & accessibility audit passes at `320 / 390 / 768 / 1024 / 1440` in both themes
- `artifacts/audit_phase5.md`, `artifacts/design_review_phase5.md`, and `artifacts/phase_5_report.md` written before Phase 6
