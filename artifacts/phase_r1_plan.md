# Phase R1 Plan — Information Architecture Fix

## Scope
Isolate Admin routes behind a hardcoded feature/auth guard (`RequireAdmin`) with `ADMIN_ENABLED = false`, remove all Admin links and copy from the public Landing page and User/Mediator navigation, and scope `AppShell` strictly by `variant: "user" | "mediator" | "admin"` with a dev-only (`import.meta.env.DEV`) portal switcher.

## Token & Dependency Check
- `src/styles/tokens.css`: untouched (all needed colors, spacing, typography, and motion variables already exist).
- `src/lib/theme.ts`: untouched.
- Dependencies: zero new packages.

## Deliverables
1. **`src/components/auth/RequireAdmin.tsx`**:
   - Holds `const ADMIN_ENABLED = false;` (single source of truth).
   - When `false`, renders a calm `"This area is not available."` screen using `EmptyState` (`SV` watermark, `H1`, `"Admin access is restricted."`, ghost `"Return home"` → `/`) with zero admin navigation.
2. **`src/components/layout/AppShell.tsx`**:
   - Accepts `variant: "user" | "mediator" | "admin"` prop and renders only that variant's navigation links.
   - Mobile top bar: ShapVault wordmark left, search icon + theme toggle right, plus dev-only portal dropdown when `import.meta.env.DEV === true` (excluded from production builds).
   - Desktop sidebar: fixed `240px` dark sidebar showing only the active variant's nav + theme toggle + dev-only portal switcher when `import.meta.env.DEV === true`.
3. **`src/pages/LandingPage.tsx`**:
   - Editorial Apple-grade hero: `ShapVault` Display wordmark (`280ms` `12px` fade-up), `"The quiet place for loud deals."` in `--ink-secondary`, supporting line `"A calmer way to find, claim, and settle deals — with mediators when it matters."`, subtle CSS-only ambient accent glow behind hero (disabled under `prefers-reduced-motion`).
   - Only two primary CTAs: `"Open User Portal"` → `/user/discover` and `"Open Mediator Portal"` → `/mediator/queue`. Zero mention of Admin.
4. **`src/App.tsx` + Portal Page Props**:
   - Wrap `/admin` and `/admin/*` in `<RequireAdmin>`; redirect `/admin` → `/admin/dashboard` only when `ADMIN_ENABLED` is `true`.
   - Pass explicit `variant` prop to `AppShell` across all User, Mediator, and Admin pages.

## Exit Criteria
- `npm run build` passes with 0 errors
- Production bundle contains no visible Admin portal links/switchers; `/admin` and `/admin/*` show `"This area is not available."`
- Grep `src` for raw hex/px returns 0 violations; `ADMIN_ENABLED` appears only in `RequireAdmin.tsx`
- `artifacts/phase_r1_report.md` written before Phase R2
