# Phase R5 Motion & Micro-Interaction Audit

**Auditor**: `qa-auditor` (headless Chromium Playwright)  
**Target**: `/`, `/user/discover`, `/user/deal/deal-studio-01`, `/user/deals`, `/user/thread/deal-disp-08`, `/mediator/*`

## Motion & Timing Verification

| Interaction | Expected Spec | Measured Implementation | Result |
| --- | --- | --- | --- |
| Page transition | `280ms cubic-bezier(0.2, 0.8, 0.2, 1)`, fade-up `8px` | `.sv-page-enter` (`var(--dur-page)` / `var(--ease-page)`) at `AppShell` level | **PASS** |
| Sidebar / tab bar active | `200ms` | `.sv-sidebar-item` & `.sv-bottom-tab` (`var(--dur-tab): 200ms`) | **PASS** |
| Card press feedback | `scale(0.985)` over `140ms ease-out`, release `180ms`, no shadow jump on mobile | `.sv-card--tappable:active` (`140ms`), `.sv-card` release (`180ms`) | **PASS** |
| BottomSheet backdrop & surface | Dim `0→0.4` (`220ms`), blur `0→4px` (`260ms`); slide up `320ms`, slide down `240ms` | `.sv-sheet-backdrop`, `.sv-sheet-enter` (`320ms`), `.sv-sheet-exit` (`240ms`) | **PASS** |
| Sheet keyboard trap & Esc | Trap `Tab`, `Esc` closes, returns focus to trigger | Verified via 10 `Tab` presses + `Escape` returning focus to `.sv-location-pill` | **PASS** |
| Desktop hover gating | `@media (hover: hover)` only; 0 hover leak on touch | `ungatedHoverRules: []`, `touchHoverMediaMatches: false` under emulated touch | **PASS** |
| `prefers-reduced-motion` | Disable parallax, scale, slide, pulse, ambient hero glow | `wordmarkAnim: "none"`, `glowAnim: "none"`, `parallaxTransform: "none"` | **PASS** |
