# ShapVault Ship Report v2

**Build Status**: `npm run build` (`tsc -b && vite build`) **PASS** (`3.91s`, 0 errors)  
**Grep Verification**:
- Raw hex/px in `src/components`, `src/pages`, `src/data`: **0 code hits**
- `ADMIN_ENABLED` occurrences in `src/`: **only** `src/components/auth/RequireAdmin.tsx` (`const ADMIN_ENABLED = false;`)

## Route Inventory & `ADMIN_ENABLED` Status

| Route | Portal / Guard | `ADMIN_ENABLED = false` (Production) | `ADMIN_ENABLED = true` (Internal) |
| --- | --- | --- | --- |
| `/` | Public Landing | Editorial hero + User & Mediator CTAs | Editorial hero + User & Mediator CTAs |
| `/user/discover` | User (`variant="user"`) | Live | Live |
| `/user/deal/:id` | User (`variant="user"`) | Live | Live |
| `/user/deals` | User (`variant="user"`) | Live | Live |
| `/user/thread`, `/user/thread/:id` | User (`variant="user"`) | Live | Live |
| `/mediator/queue` | Mediator (`variant="mediator"`) | Live | Live |
| `/mediator/case`, `/mediator/case/:id` | Mediator (`variant="mediator"`) | Live | Live |
| `/mediator/log`, `/mediator/log/:id` | Mediator (`variant="mediator"`) | Live | Live |
| `/admin` | `<RequireAdmin>` | `"This area is not available."` (`EmptyState`) | Redirects → `/admin/dashboard` |
| `/admin/dashboard`, `/admin/users`, `/admin/deals`, `/admin/settings`, `/admin/*` | `<RequireAdmin>` | `"This area is not available."` (`EmptyState`) | Live (`variant="admin"`) |

## Per-Phase Pass/Fail Summary

| Phase | Scope | Verification Result |
| --- | --- | --- |
| R1 | Information architecture, `RequireAdmin`, `LandingPage`, `AppShell` variant scoping & dev switcher | **PASS** (`build` + `ADMIN_ENABLED` grep) |
| R2 | Primitive refinements (`Card`, `Button`, `Input`, `Chip`) | **PASS** (`build` + hex/px grep) |
| R3 | User Portal redesign (`Discover`, `DealDetail`, `Deals`, `Thread`) | **PASS** (40/40 checks after `.sv-tap-link` fix) |
| R4 | Mediator Portal polish (`Queue`, `Case`, `Log`) | **PASS** (30/30 checks + functional tests) |
| R5 | Motion timings, `BottomSheet` exit animation, `@media (hover: hover)` gating, `prefers-reduced-motion` | **PASS** (keyboard trap, touch isolation, reduced motion) |
| R6 | Production preview sweep (`100` checks) + dev Admin sweep (`40` checks) + `16` `v2` screenshots | **PASS** (140/140 checks, 0 errors, 0 overflows, 0 small targets) |

## Remaining TODOs
1. **API Wiring**: Replace static arrays (`// TODO: wire to API`) in `src/data/deals.ts`, `src/data/mediator.ts`, and `src/data/admin.ts` with backend queries and mutations.
2. **Authentication & RBAC**: Replace `const ADMIN_ENABLED = false` in `src/components/auth/RequireAdmin.tsx` with verified session role claims (`role === 'admin'`) plus server-side route/API authorization.
3. **Internal Admin Rollout Plan**: Keep `ADMIN_ENABLED = false` on public deployments; gate internal admin access behind VPN/SSO + server-issued admin JWT before enabling `RequireAdmin` dynamically in production.

## Next Manual Check for Human Verification
Open `/user/discover`, `/user/deal/deal-studio-01`, and `/mediator/case/case-408` on a physical iPhone (Safari) and Android phone (Chrome) to check real-hardware `env(safe-area-inset-bottom)` spacing and swipe-scroll feel on the `"Active deals"` horizontal snap carousel, since headless Chromium cannot simulate physical notches or native touch momentum.
