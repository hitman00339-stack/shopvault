# Phase R4 Plan — Mediator Portal Polish

## Scope
Upgrade `/mediator/queue`, `/mediator/case/:id`, and `/mediator/log/:id` with semantic sparklines, desktop `aria-sort` + hover row action, 12-col desktop case layout, evidence `Card` lightbox sheets, required resolution note validation, and chronological log cards.

## Token & Dependency Check
- `src/styles/tokens.css` & `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages (plain 8-point SVG sparklines).

## Deliverables
1. **`src/components/ui/Table.tsx`**:
   - Support `headerNode?: ReactNode` and `ariaSort?: "ascending" | "descending" | "none"` on `TableColumn`.
2. **`src/data/mediator.ts`**:
   - Add 8-point `sparkline: number[]` series per metric and `evidenceItems` (`id`, `title`, `image`, `caption`) + `status: "resolved" | "open" | "pending"` on timeline events.
3. **`src/pages/mediator/QueuePage.tsx`**:
   - Leading semantic icon + 8-point SVG sparkline (`60%` opacity semantic stroke) per metric card.
   - Desktop row hover reveals ghost `"Open case"` link; `"Age"` header shows `ChevronDown` + `aria-sort="ascending"`.
4. **`src/pages/mediator/CasePage.tsx`**:
   - 12-col desktop grid (`8` cols left / `4` cols sticky rail at `top: 96px`).
   - Timeline vertical hairline with semantic status dots; tappable `media` evidence cards opening a lightbox `BottomSheet`.
   - Mobile bottom bar (`Resolve`, `Request info`, ghost danger `Escalate`); `Resolve` confirmation sheet requires non-empty `<textarea>` note and displays `"This action is logged and cannot be undone."`.
5. **`src/pages/mediator/LogPage.tsx`**:
   - Chronological stack of `Card`s (no chat bubbles); internal notes styled with monospace `"INTERNAL NOTE"` micro label (`--warning`), left `--warning` hairline, and muted surface tint.

## Exit Criteria
- `npm run build` passes with 0 errors
- Audit across `320 / 390 / 768 / 1024 / 1440` × `light / dark` on all 3 mediator routes passes
- `artifacts/audit_phase_r4.md`, `artifacts/design_review_phase_r4.md`, and `artifacts/phase_r4_report.md` written before Phase R5
