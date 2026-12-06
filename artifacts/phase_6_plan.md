# Phase 6 Plan — Mediator Portal

## Scope
Build Mediator Portal screens (`/mediator/queue`, `/mediator/case/:id`, `/mediator/log/:id`) and a reusable accessible `Table` primitive per `/AGENTS.md`.

## Deliverables
1. **`src/components/ui/Table.tsx`**:
   - Sticky header with Micro uppercase labels, `<th scope="col">`, `56px` row height, hairline row separators, no vertical borders, identity left / numeric right, `--accent-soft` hover.
2. **`src/data/mediator.ts`**:
   - Static dispute queue, evidence timelines, and communication logs annotated with `// TODO: wire to API`.
3. **`src/pages/mediator/QueuePage.tsx` (`/mediator/queue`)**:
   - 3 metric Cards (`Open disputes` danger, `Awaiting response` warning, `Resolved this week` success).
   - Default sort: oldest unresolved first.
   - Desktop `Table` + mobile stacked `Card` rows with inline status `Chip` and overflow `BottomSheet`.
4. **`src/pages/mediator/CasePage.tsx` (`/mediator/case/:id` & `/mediator/case`)**:
   - Two-column desktop layout (timeline + evidence left, sticky glass action rail right); mobile sticky bottom bar with primary resolution action always above the fold.
   - Confirmation `BottomSheet` for `Resolve`, `Request info`, and `Escalate` writing append-only entries to local activity log.
5. **`src/pages/mediator/LogPage.tsx` (`/mediator/log/:id` & `/mediator/log`)**:
   - Reuses `ThreadView` with `allowInternalNote={true}` for append-only public replies and monospace micro-labeled internal notes.

## Exit Criteria
- `npm run build` passes with 0 errors
- Responsive & accessibility audit passes at `320 / 390 / 768 / 1024 / 1440` in both themes
- `artifacts/audit_phase6.md`, `artifacts/design_review_phase6.md`, and `artifacts/phase_6_report.md` written before Phase 7
