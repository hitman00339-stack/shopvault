# Phase 2 Plan — Foundation

## Scope
Build the ShapVault design system foundation, theme engine, core UI primitives, responsive `AppShell`, and all 10 foundation routes with `EmptyState` placeholders. No fake data, no API calls, no ShopVault assets.

## Deliverables
1. **Project Initialization**:
   - React + Vite + TypeScript at `c:\Users\HP\shopvault`
   - Tailwind CSS (v4 via `@tailwindcss/vite`, falling back to v3 + PostCSS only if unstable)
   - `react-router-dom` v6
   - `@fontsource-variable/inter` (or `@fontsource/inter` variable) + `lucide-react` for crisp geometric icons
2. **Design Tokens (`src/styles/tokens.css`)**:
   - Locked light (`:root`) and dark (`[data-theme="dark"]`) palette tokens from `/AGENTS.md`
   - Typography scale (`Display`, `H1`, `H2`, `Body`, `Label`, `Micro`) and line-heights
   - Spacing scale (`4, 8, 12, 16, 20, 24, 32, 48, 64`), layout dimensions (`--sidebar-w: 240px`, `--user-max-w: 1280px`)
   - Radius (`--r-sm`, `--r-md`, `--r-lg`, `--r-full`) and Elevation (`--elev-0`..`--elev-3`)
   - Motion durations/easings and `@media (prefers-reduced-motion: reduce)` override
3. **Theme Utility (`src/lib/theme.ts`)**:
   - Reads `localStorage` or `prefers-color-scheme`
   - Applies `data-theme="light" | "dark"` to `<html>`
   - Exposes `getTheme()`, `setTheme()`, `toggleTheme()`, `initTheme()`, and `useTheme()`
4. **UI Primitives (`src/components/ui/`)**:
   - `Button.tsx` (primary/secondary/ghost/danger; sm/md/lg; fullWidth; loading; disabled; leftIcon/rightIcon)
   - `Input.tsx` (text/search; leftIcon; error; 2px accent 40% focus ring offset 2px)
   - `Chip.tsx` (success/warning/danger/neutral/info; pill; 12–16% background)
   - `Card.tsx` (tappable; Level-1 elevation; hover lift; active scale 0.98 over 160ms)
   - `Skeleton.tsx` (shimmer 0.4→0.8 over 1.4s; reduced-motion safe)
   - `EmptyState.tsx` (`SV` monogram watermark; H2 title; body description; optional action)
   - `Avatar.tsx` (image + initials fallback; `--accent-soft` background)
5. **Layout Shell (`src/components/layout/AppShell.tsx`)**:
   - Desktop (`>= 1024px`): fixed `240px` dark sidebar (`--sidebar-bg`), User content max-width `1280px` centered, Admin/Mediator full-width
   - Tablet (`768px–1023px`): collapsible left rail
   - Mobile (`< 768px`): sticky glass top bar, bottom tab bar with `env(safe-area-inset-bottom)`, bottom sheet navigation drawer via hamburger trigger (focus-trapped, Esc-dismissible)
   - Theme toggle accessible across all breakpoints
6. **Routes (`src/App.tsx` + `src/pages/`)**:
   - `/` (Landing)
   - `/user/discover`, `/user/deals`, `/user/thread`
   - `/mediator/queue`, `/mediator/case`
   - `/admin/dashboard`, `/admin/users`, `/admin/deals`, `/admin/settings`
   - Every portal page renders inside `AppShell`, displaying `H1` + subtitle + `EmptyState`.

## Gate A Exit Criteria
- `npm run dev` boots cleanly
- `npm run build` passes with zero TypeScript errors
- Zero raw hex or raw pixel values inside `src/components/` or `src/pages/`
- Responsive & accessibility audit passes at `320 / 390 / 768 / 1024 / 1440` in both light and dark modes
- `artifacts/audit_phase2.md`, `artifacts/design_review_phase2.md`, and `artifacts/phase_2_report.md` written before pausing at Gate A
