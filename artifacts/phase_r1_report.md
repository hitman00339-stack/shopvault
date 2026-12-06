# Phase R1 Report — Information Architecture Fix

**Status**: Complete and verified.

## Changes Made
- `src/components/auth/RequireAdmin.tsx`: Added `RequireAdmin` guard with single `const ADMIN_ENABLED = false;`. When false, `/admin` and `/admin/*` render the calm `"This area is not available."` screen (`EmptyState` + `"Return home"` ghost button) with no admin nav.
- `src/pages/LandingPage.tsx`: Replaced 3-portal cards with an editorial Apple-restrained hero (`ShapVault` Display wordmark with `280ms` `12px` fade-up, subtle ambient accent drift glow, tagline `"The quiet place for loud deals."`, supporting copy, and only two CTAs: `"Open User Portal"` and `"Open Mediator Portal"`). Zero mention of Admin.
- `src/components/layout/AppShell.tsx`: Refactored to require `variant: "user" | "mediator" | "admin"`. Renders only the active variant's nav group. Mobile top bar shows ShapVault wordmark left, search icon + theme toggle right. Dev-only portal switcher renders strictly when `import.meta.env.DEV === true`.
- `src/App.tsx` + all portal pages: Wrapped `/admin` and `/admin/*` in `<RequireAdmin>`; passed explicit `variant` to `AppShell`.

## Verification
- `npm run build`: **PASS** (0 errors)
- Raw hex/px grep on `src/components`, `src/pages`, `src/data`: **0 code hits**
- `ADMIN_ENABLED` grep across `src`: appears only in `src/components/auth/RequireAdmin.tsx`
