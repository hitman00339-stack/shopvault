# ShapVault — Current State Inventory

**Audit Type**: Read-only codebase inventory at `c:\Users\HP\shopvault`  
**Scope**: `src/`, `public/`, and `artifacts/` (excluding `node_modules`, `dist`, `.git`)

---

## 1. FILE TREE

```text
src/                              # Application source root (entry, router, styles, pages, components, data)
├── App.tsx                       # BrowserRouter route definitions across Landing, User, Mediator, and guarded Admin portals
├── main.tsx                      # React root mount, Inter variable font import, theme initialization
├── vite-env.d.ts                 # Vite client ambient types
├── components/                   # Reusable UI, layout, auth, shop, and thread components
│   ├── auth/                     # Route-level access guards
│   │   └── RequireAdmin.tsx      # Hardcoded ADMIN_ENABLED = false guard rendering "This area is not available."
│   ├── layout/                   # Shared portal chrome and legacy placeholder wrapper
│   │   ├── AppShell.tsx          # Responsive dark sidebar (desktop/tablet) + glass top bar & bottom tab bar (mobile)
│   │   └── PortalPlaceholder.tsx # Unused Phase 2 placeholder shell (0 call sites)
│   ├── shop/                     # Shop business-model components
│   │   ├── BuyNowSheet.tsx       # Responsive order submission modal/sheet with 20-hour deadline rule
│   │   ├── ProductCard.tsx       # Amazon/Flipkart e-commerce product card
│   │   └── SourceBadge.tsx       # Amazon amber / Flipkart blue platform pill (brand color exception)
│   ├── thread/                   # Messaging UI
│   │   └── ThreadView.tsx        # Bubble log + hairline system dividers + sticky glass composer
│   └── ui/                       # Design-system primitives
│       ├── Avatar.tsx            # Circular user/counterparty avatar with initials fallback
│       ├── BottomSheet.tsx       # Focus-trapped, Esc-dismissible modal/bottom sheet primitive
│       ├── Button.tsx            # Primary/secondary/ghost/danger button primitive with leadingDot & loading
│       ├── Card.tsx              # Level-1 surface card with media slot, elevated glass option, and press feedback
│       ├── Chip.tsx              # Semantic pill badge with optional pulse dot and interactive filter mode
│       ├── ConfirmSheet.tsx      # Two-step destructive action confirmation BottomSheet
│       ├── EmptyState.tsx        # Monogram "SV" empty-state card with H2, description, and actions
│       ├── Input.tsx             # Text/search/url input with clear button, focus ring, and error display
│       ├── Skeleton.tsx          # Shimmer loading placeholder respecting prefers-reduced-motion
│       ├── Table.tsx             # Sticky-header desktop table with <th scope="col"> and ariaSort
│       ├── Toast.tsx             # Auto-dismissing (2400ms) glass status toast
│       └── index.ts              # Barrel export for ui primitives
├── data/                         # TypeScript models and static seed datasets (// TODO: wire to API)
│   ├── admin.ts                  # Admin KPIs, volume series, mediator load, signups, users, deals ledger, permissions
│   ├── deals.ts                  # Legacy Deal model, discover locations, my deals, and initial mediator thread messages
│   ├── mediator.ts               # DisputeCase model, metrics with sparklines, timelines, evidence, and logs
│   └── products.ts               # Shop Product & OrderSubmission interfaces, 9 seeded products, 3 seeded orders
├── lib/                          # Client-side state and theme utilities
│   ├── shopStore.ts              # localStorage CRUD for sv_products, sv_orders_demo-user, saved/recent IDs, INR formatter
│   └── theme.ts                  # Light/dark data-theme persistence, system preference sync, and useTheme hook
├── pages/                        # Route-level page components
│   ├── LandingPage.tsx           # Public editorial landing hero with User & Mediator CTAs
│   ├── admin/                    # Admin portal pages (gated by RequireAdmin)
│   │   ├── DashboardPage.tsx     # Admin KPIs, SVG volume/dispute chart, mediator load, recent signups
│   │   ├── DealsPage.tsx         # Filterable escrow deals ledger table/cards with detail sheet
│   │   ├── ProductFormPage.tsx   # Add/Edit shop product form with image upload and live ProductCard preview
│   │   ├── ProductsPage.tsx      # Admin catalog table/cards with search, filters, Add FAB, and Delete ConfirmSheet
│   │   ├── SettingsPage.tsx      # Role-gated permissions and two-step ConfirmSheet governance actions
│   │   └── UsersPage.tsx         # Filterable user/mediator directory with edit sheet and suspend ConfirmSheet
│   ├── mediator/                 # Mediator portal pages
│   │   ├── CasePage.tsx          # 12-col dispute case detail with evidence lightbox and resolution rail
│   │   ├── LogPage.tsx           # Chronological immutable communication & internal-note log
│   │   └── QueuePage.tsx         # Semantic metric sparklines + oldest-unresolved-first queue table/cards
│   └── user/                     # User portal pages
│       ├── DealDetailPage.tsx    # Legacy deal detail page (reads ALL_DEALS_BY_ID from deals.ts)
│       ├── DealsPage.tsx         # Legacy tabbed My Deals page (reads MY_DEALS from deals.ts)
│       ├── DiscoverPage.tsx      # Shop Discover page with Hero, Active snap-scroll, filters, ProductCard grids, BuyNowSheet
│       ├── OrdersPage.tsx        # Submitted orders list with live 20h countdowns, Deadline passed chip, Reopen form
│       ├── ProfilePage.tsx       # User account summary, order/saved counts, and theme toggle
│       ├── SavedPage.tsx         # Grid of saved shop ProductCards with BuyNowSheet
│       └── ThreadPage.tsx        # User-facing mediator chat thread with sticky glass composer
└── styles/                       # Locked tokens, Tailwind v4 theme mapping, and layout/component CSS
    ├── index.css                 # Tailwind v4 setup, @theme tokens, base typography, primitive & shell CSS
    ├── screens.css               # Page transitions, Discover hero/snap, DealDetail, Tabs, Thread, Mediator, Table CSS
    ├── shop.css                  # Shop grids, ProductCard, BuyNow modal/sheet, Deadline card, Admin form & Toast CSS
    └── tokens.css                # Locked light/dark palette, typography, spacing, radii, elevation, motion tokens

public/                           # Static public assets served verbatim by Vite
└── deals/                        # Placeholder geometric SVG product/deal illustrations
    ├── deal-1.svg
    ├── deal-2.svg
    ├── deal-3.svg
    ├── deal-4.svg
    └── deal-hero.svg

artifacts/                        # Phase plans, QA audits, design reviews, ship reports, and screenshots
├── audit_phase2.md .. audit_phase7.md, audit_phase_r3.md, audit_phase_r4.md
├── design_review_phase2.md .. design_review_phase7.md, design_review_phase_r3.md, design_review_phase_r4.md, design_review_phase_s1.md .. s3.md
├── final_audit.md, final_audit_v2.md, final_audit_v3.md
├── final_design_review.md, final_design_review_v2.md, final_design_review_v3.md
├── motion_audit.md
├── phase_2_plan.md .. phase_8_plan.md, phase_r1_plan.md .. phase_r6_plan.md, phase_s1_plan.md .. phase_s4_plan.md
├── phase_2_report.md .. phase_8_report.md, phase_r1_report.md .. phase_r5_report.md, phase_s1_report.md .. phase_s3_report.md
├── ship_report.md, ship_report_v2.md, ship_report_v3.md
└── screenshots/                  # Captured PNGs at 390px and 1440px across Phase 8, v2, and v3
    ├── admin-dashboard-{390,1440}.png, deal-detail-{390,1440}.png, discover-{390,1440}.png, mediator-queue-{390,1440}.png
    ├── v2/                       # 16 screenshots (landing, discover, deal-detail, my-deals, thread, mediator-{queue,case,log})
    └── v3/                       # 14 screenshots (admin-product-new, admin-products, buy-now-{empty,filled,success}, discover-grid, user-orders)
```

---

## 2. ROUTE INVENTORY

| Path | Component file | Auth guard? | Inside AppShell? | Portal variant | Renders real content or placeholder? |
| --- | --- | --- | --- | --- | --- |
| `/` | `src/pages/LandingPage.tsx` | None | No | N/A (public) | Real content |
| `/user/discover` | `src/pages/user/DiscoverPage.tsx` | None | Yes | `user` | Real content |
| `/user/deal/:id` | `src/pages/user/DealDetailPage.tsx` | None | Yes | `user` | Real content (legacy Deal model; `EmptyState` if ID missing) |
| `/user/deals` | `src/pages/user/DealsPage.tsx` | None | Yes | `user` | Real content (legacy `MY_DEALS`; `Completed` tab is empty) |
| `/user/orders` | `src/pages/user/OrdersPage.tsx` | None | Yes | `user` | Real content |
| `/user/saved` | `src/pages/user/SavedPage.tsx` | None | Yes | `user` | Real content |
| `/user/profile` | `src/pages/user/ProfilePage.tsx` | None | Yes | `user` | Real content |
| `/user/thread` | `src/pages/user/ThreadPage.tsx` | None | Yes | `user` | Real content (defaults to `deal-disp-08`) |
| `/user/thread/:id` | `src/pages/user/ThreadPage.tsx` | None | Yes | `user` | Real content |
| `/mediator/queue` | `src/pages/mediator/QueuePage.tsx` | None | Yes | `mediator` | Real content |
| `/mediator/case` | `src/pages/mediator/CasePage.tsx` | None | Yes | `mediator` | Real content (defaults to `DISPUTE_CASES[0]`) |
| `/mediator/case/:id` | `src/pages/mediator/CasePage.tsx` | None | Yes | `mediator` | Real content |
| `/mediator/log` | `src/pages/mediator/LogPage.tsx` | None | Yes | `mediator` | Real content (defaults to `DISPUTE_CASES[0]`) |
| `/mediator/log/:id` | `src/pages/mediator/LogPage.tsx` | None | Yes | `mediator` | Real content |
| `/admin` | `Navigate` → `/admin/dashboard` | `RequireAdmin` (`ADMIN_ENABLED = false`) | No when blocked | N/A (`admin` if enabled) | Guarded ("This area is not available." screen) |
| `/admin/dashboard` | `src/pages/admin/DashboardPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/products` | `src/pages/admin/ProductsPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/products/new` | `src/pages/admin/ProductFormPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/products/:id/edit` | `src/pages/admin/ProductFormPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/users` | `src/pages/admin/UsersPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/deals` | `src/pages/admin/DealsPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/settings` | `src/pages/admin/SettingsPage.tsx` | `RequireAdmin` (`ADMIN_ENABLED = false`) | Yes when enabled; No when blocked | `admin` | Real content behind `RequireAdmin`; blocked screen at runtime |
| `/admin/*` | `Navigate` → `/admin/dashboard` | `RequireAdmin` (`ADMIN_ENABLED = false`) | No when blocked | N/A | Guarded ("This area is not available.") |
| `*` | `Navigate` → `/` | None | No | N/A | Redirects to `/` |

### Route Details

- **`/` (`LandingPage`)**:
  - *At 390px*: Sticky glass `<header className="sv-glass">` with brand `<Link className="sv-tap-link">` (`Avatar` `"SV"` + `"ShapVault"`) left and `.sv-icon-btn` theme toggle right; centered `<main>` with `.sv-hero-ambient` glow behind `.sv-wordmark-enter` (`h1.sv-display` `"ShapVault"`, `"The quiet place for loud deals."`), supporting paragraph, and stacked full-width `Button` CTAs (`"Open User Portal"` → `/user/discover`, `"Open Mediator Portal"` → `/mediator/queue`).
  - *At 1440px*: Wider centered layout (`max-w-7xl` header, `max-w-3xl` hero), two CTAs sit side by side (`sm:flex-row`).
  - *Interactive*: Theme toggle (`toggle()`), brand link (`/`), `"Open User Portal"` link (`/user/discover`), `"Open Mediator Portal"` link (`/mediator/queue`).
- **`/user/discover` (`DiscoverPage`)**:
  - *At 390px*: Inside `AppShell` (`variant="user"`): `.sv-mobile-topbar.sv-glass` (`SV` + `ShapVault` left, search icon link + theme toggle right; dev `.sv-dev-select` only when `import.meta.env.DEV`), `h1.sv-h1` `"Discover"` + subtitle, sticky `.sv-discover-bar.sv-glass` (`.sv-location-pill` + search `Input`), 600ms `Skeleton` shimmer blocks (`Card` + `Skeleton`), then `.sv-content-crossfade`: featured hero `Card` (`.sv-hero-media`, `SourceBadge`, `.sv-save-fab` heart, availability `Chip`, `"See on [Platform]"` link, `sv-display` ₹ price, `"Buy Now"` `Button` + `"Order link"`), `"Active deals"` horizontal `.sv-snap-wrap`/`.sv-snap-track` of `.sv-product-snap-item` `ProductCard`s, `"All products"` interactive `Chip` filter bar + 2-column `.sv-product-grid` of `ProductCard`s, conditional `"Saved"` & `"Recently viewed"` `ProductCard` grids, `BottomSheet` location picker, `BuyNowSheet`, `Toast`, and 5-tab `.sv-bottom-bar.sv-glass`.
  - *At 1440px*: `.sv-sidebar` (`240px` dark) replaces mobile top/bottom bars; `.sv-product-grid` renders 5 columns inside `.sv-shop-container` (`1440px` max); `"See all"` ghost buttons appear on section headers; `BuyNowSheet` uses `variant="modal"`.
  - *Interactive*: Location pill opens `BottomSheet` and updates `location`; search `Input` filters `filteredProducts` (clear button clears `query`); `Chip interactive` filters by platform/price/availability; Hero/Card heart toggles `sv_saved_products`; `"Buy Now"` records recent view (`sv_recent_products`) and opens `BuyNowSheet`; `"See on ..."` / `"Order link"` open `product.sourceUrl` in new tab.
- **`/user/deal/:id` (`DealDetailPage`)**:
  - *At 390px*: `AppShell` (`variant="user"`), 600ms `Skeleton`, then `.sv-detail-content`: `"Back to Discover"` ghost link, `.sv-detail-hero` image with `--scroll-ratio` `-8%` parallax, status/urgency `Chip`s, `h1.sv-h1`, `.sv-trust-strip` (3 `Chip` items), counterparty `Card` (`Avatar` + `"View profile"` `Button`), 3 expandable `Card` accordions (`.sv-accordion-panel`), `.sv-floating-cta-bar.sv-glass` (`$780`, `"Message mediator"` link, `"Claim Deal"` pill `Button`), and `BottomSheet` profile dialog. Missing ID renders `EmptyState` (`"Deal not found"`).
  - *At 1440px*: `240px` sidebar, `21/9` hero aspect, floating bar aligns left of sidebar (`left: var(--sidebar-width)`).
  - *Interactive*: Accordion buttons toggle `openSections`; `"View profile"` opens `BottomSheet` (`"Message mediator"` navigates to `/user/thread/:id`); `"Claim Deal"` sets local `claimed = true` (no persistence) and swaps CTA to ghost `"View in My Deals"` → `/user/deals`.
- **`/user/deals` (`UserDealsPage`)**:
  - *At 390px*: `AppShell` (`variant="user"`), `h1.sv-h1` `"My Deals"`, `.sv-tablist--segmented` with 4 tabs (`Active`, `Pending`, `Completed`, `Disputed`) and `.sv-tab-slider`, `.sv-tab-panel` rendering `Card`s from `MY_DEALS` (Disputed cards get `.sv-card--disputed-edge`) or `EmptyState` on `Completed`.
  - *At 1440px*: `240px` sidebar; card action row aligns inline right (`md:flex-row`).
  - *Interactive*: Tabs switch `activeTab`; `"Open mediator chat"` → `/user/thread/:id`; `"View deal"` → `/user/deal/:id`; `"Browse deals"` on empty tab → `/user/discover`.
- **`/user/orders` (`OrdersPage`)**:
  - *At 390px*: `AppShell` (`variant="user"`), `h1.sv-h1` `"My Orders"`, list of `Card`s (`.sv-order-thumb`, status `Chip`, optional `"Deadline passed"` `Chip`, title, Order ID, live ticking `Clock` countdown, ₹ offer price, optional `"Reopen form"` ghost `Button`), `BuyNowSheet`, `Toast`, or `EmptyState`.
  - *At 1440px*: `240px` sidebar; card price & `"Reopen form"` align right inline (`md:flex-row`).
  - *Interactive*: `"Reopen form"` opens `BuyNowSheet` for that product; submitting reloads `loadOrders()` and displays `Toast`; `"Back to shop"` on empty state → `/user/discover`.
- **`/user/saved` (`SavedPage`)**:
  - *At 390px*: `AppShell` (`variant="user"`), `h1.sv-h1` `"Saved"`, 2-column `.sv-product-grid` of saved `ProductCard`s (or `EmptyState`), `BuyNowSheet`, `Toast`.
  - *At 1440px*: `240px` sidebar; 5-column `.sv-product-grid`.
  - *Interactive*: Heart un-saves (`toggleSavedProductId`); `"Buy Now"` opens `BuyNowSheet`; `"Browse shop"` on empty state → `/user/discover`.
- **`/user/profile` (`ProfilePage`)**:
  - *At 390px*: `AppShell` (`variant="user"`), `h1.sv-h1` `"Profile"`, member `Card` (`Avatar`, `Chip` `"Verified"`), 2 tappable summary `Card`s (`Submitted orders` count, `Saved products` count), and appearance `Card` with theme toggle `Button`.
  - *At 1440px*: `240px` sidebar; two summary cards sit 2-up (`sm:grid-cols-2`).
  - *Interactive*: Summary cards navigate to `/user/orders` and `/user/saved`; theme button calls `toggle()`.
- **`/user/thread` & `/user/thread/:id` (`ThreadPage`)**:
  - *At 390px*: `AppShell` (`variant="user"`), header (`ChevronLeft` back link to `/user/deals`, `Avatar`, `h1.sv-h2` `"Elena Vance"`, `Chip` with deal title), `ThreadView` (`.sv-thread-wrap` with `.sv-system-divider`, `.sv-bubble--user`, `.sv-bubble--mediator`, and `.sv-thread-composer.sv-glass`).
  - *At 1440px*: `240px` sidebar; `.sv-thread-composer` aligns from `left: var(--sidebar-width)` to `0`.
  - *Interactive*: Back link → `/user/deals`; disabled `Paperclip` attachment `Button` (no-op); text `Input` + `Send` `Button` appends message to in-memory `messages` state.
- **`/mediator/queue` (`QueuePage`)**:
  - *At 390px*: `AppShell` (`variant="mediator"`), `h1.sv-h1` `"Dispute Queue"`, 3 metric `Card`s (icon, `Chip` `"7d"`, value, 8-point SVG polyline), `.sv-mobile-cards` stacked `Card`s (`MoreVertical` button + `"Open case"` `Button`), `BottomSheet` case actions, 4-tab bottom bar (`Queue`, `Case`, `Log`, `Home`).
  - *At 1440px*: `240px` sidebar, 3 metric cards 3-up (`sm:grid-cols-3`), `.sv-table-wrap` desktop `Table` sorted oldest unresolved first (`ariaSort="ascending"` on `Age`) with hover-revealed `"Open case"` links.
  - *Interactive*: Table row / `"Open case"` → `/mediator/case/:id`; mobile `MoreVertical` opens `BottomSheet` linking to `/mediator/case/:id` or `/mediator/log/:id`.
- **`/mediator/case` & `/mediator/case/:id` (`CasePage`)**:
  - *At 390px*: `AppShell` (`variant="mediator"`), `"Back to Queue"` & `"Activity log"` links, case header + status `Chip`, summary `Card`, evidence `Card`s with `media` prop, `.sv-timeline-item` hairline timeline `Card`, sticky `.sv-mobile-action-rail.sv-glass` (`Resolve`, `Request info`, `Escalate`), confirmation `BottomSheet` (`.sv-textarea`), and evidence lightbox `BottomSheet`.
  - *At 1440px*: `240px` sidebar; 12-column `.sv-case-grid` (`lg:col-span-8` left content, `lg:col-span-4` sticky `.sv-action-rail.sv-glass` right at `top: 96px`); mobile bar hidden.
  - *Interactive*: Evidence cards open lightbox `BottomSheet`; `Resolve` / `Request info` / `Escalate` open confirmation `BottomSheet` (`Resolve` requires non-empty `.sv-textarea`), appending to in-memory `timeline` and updating in-memory `status`.
- **`/mediator/log` & `/mediator/log/:id` (`LogPage`)**:
  - *At 390px*: `AppShell` (`variant="mediator"`), `"Back to Case"` link, header (`h1.sv-h1` + `"Immutable"` `Chip`), chronological stack of `Card`s (`.sv-log-card--internal` with `.sv-mono-label` `"INTERNAL NOTE"` vs standard `Card`), and `.sv-thread-composer.sv-glass` with `"Public entry"` / `"Internal note"` buttons + `Input` + `Send`.
  - *At 1440px*: `240px` sidebar; full-width log cards and composer aligned to sidebar.
  - *Interactive*: Mode buttons toggle `internalMode`; submitting appends to in-memory `entries` state (no edit/delete, not persisted).
- **`/admin/*` (`RequireAdmin` + 6 admin pages)**:
  - *At runtime (`ADMIN_ENABLED = false`)*: Every `/admin` and `/admin/*` path renders `RequireAdmin`'s restricted view (`h1.sv-h1` `"This area is not available."` + `EmptyState` with ghost `"Return home"` → `/`) at both `390px` and `1440px`.
  - *When `ADMIN_ENABLED = true`*:
    - `/admin/dashboard` (`DashboardPage`): 4 KPI `Card`s, SVG 7-day GMV/disputes chart, side-by-side/stacked `"Mediator load"` & `"Recent signups"` `Card`s (static read-only).
    - `/admin/products` (`ProductsPage`): search `Input`, 6 `Chip interactive` filters, desktop `Table` / mobile `Card`s + `BottomSheet` menu, desktop `"Add product"` `Button` / mobile `.sv-fab-mobile`, `ConfirmSheet` delete (mutates `sv_products`), `Toast`.
    - `/admin/products/new` & `/admin/products/:id/edit` (`ProductFormPage`): upload/name/tiles/URL/stepper/MRP/offer form + live `ProductCard` preview; saves to `sv_products` + redirects with `Toast`.
    - `/admin/users` (`UsersPage`): filter `Button`s, desktop `Table` (hover glass `View`/`Edit`/`Suspend`) / mobile `Card`s + `BottomSheet`, view/edit `BottomSheet` (mutates in-memory `role`), `ConfirmSheet` suspend (mutates in-memory `status`).
    - `/admin/deals` (`AdminDealsPage`): status `tablist` + search `Input`, desktop `Table` / mobile `Card`s, read-only detail `BottomSheet` on row/card click.
    - `/admin/settings` (`SettingsPage`): dev `Admin view` / `Mediator view` toggle, `Mediator permissions` `role="switch"` toggles (in-memory), and `Delete role` / `Revoke access` `ConfirmSheet`s (log in-memory banner).

---

## 3. DATA MODELS

### `src/data/products.ts`
- **`SourcePlatform`**: `export type SourcePlatform = 'amazon' | 'flipkart';` (Imported by `src/components/shop/SourceBadge.tsx`, `src/pages/admin/ProductFormPage.tsx`)
- **`ProductStatus`**: `export type ProductStatus = 'active' | 'paused' | 'sold_out';` (Imported by `src/pages/admin/ProductFormPage.tsx`, `src/pages/admin/ProductsPage.tsx`)
- **`Product`**:
  ```ts
  export interface Product {
    id: string;
    name: string;
    imageUrl: string;
    sourcePlatform: SourcePlatform;
    sourceUrl: string;
    available: number;
    actualPrice: number;
    offerPrice: number;
    status: ProductStatus;
    createdAt: string;
    updatedAt: string;
  }
  ```
  Imported by `src/lib/shopStore.ts`, `src/components/shop/ProductCard.tsx`, `src/components/shop/BuyNowSheet.tsx`, `src/pages/admin/ProductsPage.tsx`, `src/pages/admin/ProductFormPage.tsx`, `src/pages/user/DiscoverPage.tsx`, `src/pages/user/OrdersPage.tsx`, `src/pages/user/SavedPage.tsx`.
- **`OrderStatus`**: `export type OrderStatus = 'pending' | 'approved' | 'rejected';` (Imported by `src/pages/user/OrdersPage.tsx`)
- **`OrderSubmission`**:
  ```ts
  export interface OrderSubmission {
    id: string;
    productId: string;
    userId: string;
    submittedAt: string;
    deadline: string;
    orderId: string;
    orderConfirmationUrl: string;
    status: OrderStatus;
  }
  ```
  Imported by `src/lib/shopStore.ts`, `src/components/shop/BuyNowSheet.tsx`, `src/pages/user/OrdersPage.tsx`.

### `src/data/deals.ts`
- **`DealStatus`**: `export type DealStatus = 'Active' | 'Pending' | 'Completed' | 'Disputed';` (Imported by `src/data/admin.ts`, `src/pages/admin/DealsPage.tsx`, `src/pages/user/DealsPage.tsx`)
- **`DealCounterparty`**:
  ```ts
  export interface DealCounterparty {
    name: string;
    role: 'Seller' | 'Buyer' | 'Verified Partner';
    rating: string;
  }
  ```
  Imported within `src/data/deals.ts`.
- **`DealTimelineEntry`**:
  ```ts
  export interface DealTimelineEntry {
    label: string;
    timestamp: string;
    detail: string;
  }
  ```
  Imported within `src/data/deals.ts`.
- **`Deal`**:
  ```ts
  export interface Deal {
    id: string;
    title: string;
    category: string;
    image: string;
    price: string;
    originalPrice: string;
    status: DealStatus;
    counterparty: DealCounterparty;
    urgencyLabel: string;
    location: string;
    description: string;
    terms: string[];
    timeline: DealTimelineEntry[];
  }
  ```
  Imported within `src/data/deals.ts`.
- **`ThreadMessage`**:
  ```ts
  export interface ThreadMessage {
    id: string;
    sender: 'user' | 'mediator' | 'system' | 'internal';
    author: string;
    body: string;
    timestamp: string;
  }
  ```
  Imported by `src/components/thread/ThreadView.tsx`, `src/data/mediator.ts`, `src/pages/mediator/LogPage.tsx`, `src/pages/user/ThreadPage.tsx`.

### `src/data/mediator.ts`
- **`CaseStatus`**: `export type CaseStatus = 'Open' | 'Awaiting response' | 'Escalated' | 'Resolved';` (Imported by `src/pages/mediator/CasePage.tsx`, `src/pages/mediator/QueuePage.tsx`)
- **`CaseTimelineEvent`**:
  ```ts
  export interface CaseTimelineEvent {
    id: string;
    label: string;
    actor: string;
    timestamp: string;
    detail: string;
    state: 'resolved' | 'open' | 'pending';
  }
  ```
  Imported by `src/pages/mediator/CasePage.tsx`.
- **`EvidenceItem`**:
  ```ts
  export interface EvidenceItem {
    id: string;
    title: string;
    image: string;
    caption: string;
  }
  ```
  Imported by `src/pages/mediator/CasePage.tsx`.
- **`DisputeCase`**:
  ```ts
  export interface DisputeCase {
    id: string;
    caseNumber: string;
    dealTitle: string;
    buyer: string;
    seller: string;
    amount: string;
    status: CaseStatus;
    ageHours: number;
    openedAt: string;
    summary: string;
    evidence: EvidenceItem[];
    timeline: CaseTimelineEvent[];
    log: ThreadMessage[];
  }
  ```
  Imported by `src/pages/mediator/QueuePage.tsx`.

### `src/data/admin.ts`
- **`AdminKpi`**: `export interface AdminKpi { label: string; value: string; trend: 'up' | 'down'; delta: string; tone: 'success' | 'warning' | 'danger' | 'info'; }` (Internal to `admin.ts`)
- **`VolumePoint`**: `export interface VolumePoint { day: string; gmvK: number; disputes: number; }` (Internal to `admin.ts`)
- **`MediatorLoadItem`**: `export interface MediatorLoadItem { id: string; name: string; openCases: number; resolvedWeek: number; slaRate: string; }` (Internal to `admin.ts`)
- **`RecentSignupItem`**: `export interface RecentSignupItem { id: string; name: string; role: 'User' | 'Mediator'; joined: string; status: 'Active' | 'Pending'; }` (Internal to `admin.ts`)
- **`UserStanding`**: `export type UserStanding = 'Active' | 'Suspended' | 'Pending';` (Imported by `src/pages/admin/UsersPage.tsx`)
- **`AdminUserRecord`**: `export interface AdminUserRecord { id: string; name: string; email: string; role: 'User' | 'Mediator'; status: UserStanding; dealsCount: number; volume: string; }` (Imported by `src/pages/admin/UsersPage.tsx`)
- **`AdminDealRecord`**: `export interface AdminDealRecord { id: string; reference: string; title: string; buyer: string; seller: string; amount: string; fee: string; status: DealStatus; updatedAt: string; }` (Imported by `src/pages/admin/DealsPage.tsx`)
- **`RolePermission`**: `export interface RolePermission { id: string; label: string; description: string; enabled: boolean; }` (Imported by `src/pages/admin/SettingsPage.tsx`)

### Seed Arrays

1. **`INITIAL_PRODUCTS`** (`src/data/products.ts`, **9 items**)
   ```ts
   {
     id: 'prod-sony-wh1000',
     name: 'Sony WH-1000XM5 Wireless Noise Cancelling Headphones',
     imageUrl: '/deals/deal-hero.svg',
     sourcePlatform: 'amazon',
     sourceUrl: 'https://www.amazon.in/dp/B09XS7JWHH',
     available: 12,
     actualPrice: 34990,
     offerPrice: 24990,
     status: 'active',
     createdAt: '2026-12-01T08:00:00.000Z',
     updatedAt: '2026-12-05T04:00:00.000Z',
   },
   {
     id: 'prod-keychron-k2',
     name: 'Keychron K2 Pro QMK/VIA Mechanical Keyboard',
     imageUrl: '/deals/deal-1.svg',
     sourcePlatform: 'amazon',
     sourceUrl: 'https://www.amazon.in/dp/B0B2DP321N',
     available: 3,
     actualPrice: 10999,
     offerPrice: 7899,
     status: 'active',
     createdAt: '2026-12-01T09:00:00.000Z',
     updatedAt: '2026-12-05T03:00:00.000Z',
   }
   ```
2. **`createSeedOrders()`** (`src/data/products.ts`, **3 items**)
   ```ts
   {
     id: 'ord-101',
     productId: 'prod-sony-wh1000',
     userId: DEMO_USER_ID,
     submittedAt: new Date(now - 2 * hour).toISOString(),
     deadline: new Date(now + 18 * hour).toISOString(),
     orderId: '402-9184752-3310482',
     orderConfirmationUrl: 'https://www.amazon.in/gp/css/summary/edit.html?orderID=402-9184752-3310482',
     status: 'pending',
   },
   {
     id: 'ord-102',
     productId: 'prod-anker-gan',
     userId: DEMO_USER_ID,
     submittedAt: new Date(now - 26 * hour).toISOString(),
     deadline: new Date(now - 6 * hour).toISOString(),
     orderId: 'OD43299817462019',
     orderConfirmationUrl: 'https://www.flipkart.com/order_details?order_id=OD43299817462019',
     status: 'pending',
   }
   ```
3. **`DISCOVER_LOCATIONS`** (`src/data/deals.ts`, **5 items**): `'Bengaluru, IN'`, `'Mumbai, IN'`, `'Delhi NCR, IN'`, `'San Francisco, US'`, `'London, UK'`.
4. **`ACTIVE_DEALS`** (`src/data/deals.ts`, **4 items**) — legacy deals; **`SAVED_DEALS`** (**2 items**), **`RECENT_DEALS`** (**3 items**), **`MY_DEALS`** (**3 items**):
   ```ts
   {
     id: 'deal-kbd-02',
     title: 'Keychron Q1 Pro CNC Aluminum Keyboard',
     category: 'Workstation',
     image: '/deals/deal-1.svg',
     price: '$135',
     originalPrice: '$210',
     status: 'Active',
     counterparty: { name: 'Nadia Patel', role: 'Seller', rating: '4.8' },
     urgencyLabel: 'Ends in 6h',
     location: 'Bengaluru, IN',
     description: 'QMK/VIA wireless mechanical keyboard with lubed tactile switches, PBT keycaps, and coiled aviator cable.',
     terms: ['48-hour switch and Bluetooth pairing test window.', 'Courier pickup insured via ShapVault standard shield.'],
     timeline: [{ label: 'Listed by verified seller', timestamp: 'Yesterday, 19:40', detail: 'Condition photos reviewed and approved.' }, { label: 'Price drop applied', timestamp: 'Today, 08:30', detail: 'Reduced by 15% for quick settlement.' }],
   },
   {
     id: 'deal-cam-03',
     title: 'Fujifilm X100V Weather-Sealed Kit',
     category: 'Imaging',
     image: '/deals/deal-2.svg',
     price: '$1,090',
     originalPrice: '$1,399',
     status: 'Active',
     counterparty: { name: 'Arjun Menon', role: 'Verified Partner', rating: '5.0' },
     urgencyLabel: '1 unit left',
     location: 'Mumbai, IN',
     description: 'Low shutter count (1,400 actuations) with AR-coated adapter ring, weather filter, and two genuine batteries.',
     terms: ['Shutter actuation log verified at handoff.', 'Escrow release requires buyer confirmation.'],
     timeline: [{ label: 'Inspection passed', timestamp: 'Today, 07:50', detail: 'Optics and sensor dust check cleared.' }],
   }
   ```
5. **`INITIAL_THREAD_MESSAGES['deal-disp-08']`** (`src/data/deals.ts`, **5 items**):
   ```ts
   { id: 'm-1', sender: 'system', author: 'System', body: 'Escrow paused · Dispute #SV-408 opened', timestamp: '10:04' },
   { id: 'm-2', sender: 'user', author: 'You', body: 'The weather-sealing adapter ring was missing from the box when the courier arrived.', timestamp: '10:06' }
   ```
6. **`MEDIATOR_METRICS`** (`src/data/mediator.ts`, **3 items**):
   ```ts
   { label: 'Open disputes', value: 14, tone: 'danger' as const, sparkline: [18, 17, 19, 16, 15, 16, 15, 14] },
   { label: 'Awaiting response', value: 6, tone: 'warning' as const, sparkline: [9, 8, 10, 7, 8, 7, 6, 6] }
   ```
7. **`DISPUTE_CASES`** (`src/data/mediator.ts`, **4 items**):
   ```ts
   {
     id: 'case-408',
     caseNumber: 'SV-408',
     dealTitle: 'Fujifilm X100V Weather-Sealed Kit',
     buyer: 'Maya Lin',
     seller: 'Arjun Menon',
     amount: '$1,090',
     status: 'Open',
     ageHours: 26,
     openedAt: '26h ago',
     summary: 'Buyer reported missing weather-sealing adapter ring upon courier unboxing.',
     evidence: [{ id: 'evd-1', title: 'Unboxing seal frame', image: '/deals/deal-2.svg', caption: 'Courier outer tamper tape intact; accessory tray missing adapter ring.' }, { id: 'evd-2', title: 'Dispatch manifest', image: '/deals/deal-1.svg', caption: 'Seller manifest lists secondary pouch weighing 60g.' }],
     timeline: [ ... ],
     log: [ ... ],
   },
   {
     id: 'case-412',
     caseNumber: 'SV-412',
     dealTitle: 'Focal Alpha Twin Studio Monitors',
     buyer: 'Dev Kapoor',
     seller: 'Kiran Audio Lab',
     amount: '$780',
     status: 'Awaiting response',
     ageHours: 14,
     openedAt: '14h ago',
     summary: 'Buyer noted minor cabinet scuff on left monitor rear corner.',
     evidence: [{ id: 'evd-21', title: 'Rear cabinet macro photo', image: '/deals/deal-hero.svg', caption: 'Cosmetic mark photographed under studio lighting.' }],
     timeline: [ ... ],
     log: [ ... ],
   }
   ```
8. **`ADMIN_KPIS`** (`src/data/admin.ts`, **4 items**):
   ```ts
   { label: 'Active users', value: '12,480', trend: 'up', delta: '+8.4%', tone: 'success' },
   { label: 'GMV (30d)', value: '$482,900', trend: 'up', delta: '+12.1%', tone: 'success' }
   ```
9. **`VOLUME_SERIES`** (`src/data/admin.ts`, **7 items**): `{ day: 'Mon', gmvK: 54, disputes: 4 }`, `{ day: 'Tue', gmvK: 62, disputes: 3 }`.
10. **`MEDIATOR_LOAD`** (`src/data/admin.ts`, **3 items**): `{ id: 'med-1', name: 'Elena Vance', openCases: 5, resolvedWeek: 12, slaRate: '98%' }`, `{ id: 'med-2', name: 'Rohan Iyer', openCases: 4, resolvedWeek: 9, slaRate: '96%' }`.
11. **`RECENT_SIGNUPS`** (`src/data/admin.ts`, **3 items**): `{ id: 'sig-1', name: 'Aarav Mehta', role: 'User', joined: '18m ago', status: 'Active' }`, `{ id: 'sig-2', name: 'Sana Qureshi', role: 'Mediator', joined: '1h ago', status: 'Pending' }`.
12. **`ADMIN_USERS`** (`src/data/admin.ts`, **4 items**):
    ```ts
    { id: 'usr-101', name: 'Elena Vance', email: 'elena.vance@shapvault.local', role: 'Mediator', status: 'Active', dealsCount: 84, volume: '$94,200' },
    { id: 'usr-102', name: 'Kiran Audio Lab', email: 'desk@kiranaudio.local', role: 'User', status: 'Active', dealsCount: 41, volume: '$38,450' }
    ```
13. **`ADMIN_DEALS_LEDGER`** (`src/data/admin.ts`, **4 items**):
    ```ts
    { id: 'ld-901', reference: 'SV-901', title: 'Focal Alpha Twin Studio Monitors', buyer: 'Maya Lin', seller: 'Kiran Audio Lab', amount: '$780.00', fee: '$23.40', status: 'Active', updatedAt: '10:20' },
    { id: 'ld-902', reference: 'SV-902', title: 'Fujifilm X100V Weather-Sealed Kit', buyer: 'Maya Lin', seller: 'Arjun Menon', amount: '$1,090.00', fee: '$32.70', status: 'Disputed', updatedAt: '09:45' }
    ```
14. **`INITIAL_MEDIATOR_PERMISSIONS`** (`src/data/admin.ts`, **3 items**):
    ```ts
    { id: 'perm-freeze', label: 'Freeze escrow payouts', description: 'Allow mediators to pause settlement immediately when evidence is contested.', enabled: true },
    { id: 'perm-partial', label: 'Issue partial credits up to $250', description: 'Permit single-mediator resolution for verified minor accessory discrepancies.', enabled: true }
    ```

---

## 4. FORMS INVENTORY

| Form name | File | Opened from | Fields (name, type, required?, validation rule) | Submit behavior | Persistence | Success state | Error states shown |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Buy Now Order Form** | `src/components/shop/BuyNowSheet.tsx` | `"Buy Now"` on `ProductCard` / Hero in `/user/discover`, `/user/saved`, `"Reopen form"` on `/user/orders` | 1. `orderId` (`text`, required, `trim().length >= 6`)<br>2. `orderUrl` (`url`, required, `trim().startsWith('https://')`) | Disables submit while either field is empty; validates both on submit, creates `OrderSubmission`, calls `appendOrder()`, triggers `onSubmitted` | `localStorage` key `sv_orders_demo-user` | Transitions modal/sheet (`240ms` fade) to `Order submitted.` view with 2nd 20h `DeadlineNotice`, deadline timestamp, `"View in My Orders"`, `"Back to shop"`, plus `Toast` | Inline `--danger` text below each invalid `Input` (`Enter a valid [Platform] order ID (minimum 6 characters).` / `Order confirmation URL must start with https://`) |
| **Admin Product Form** | `src/pages/admin/ProductFormPage.tsx` | `/admin/products` (`"Add product"` or `"Edit"`) — gated by `ADMIN_ENABLED = false` | 1. `imageUrl` (`file` `image/*`, optional — defaults `/deals/deal-hero.svg`, `<= 2MB`)<br>2. `name` (`text`, required, `1..80` chars)<br>3. `platform` (2 tiles: `amazon`/`flipkart`, required)<br>4. `sourceUrl` (`text`, required, `https://` + `amazon.` or `flipkart.`)<br>5. `available` (stepper, `0..9999`)<br>6. `actualPrice` (`number`, required, `> 0`)<br>7. `offerPrice` (`number`, required, `> 0` and `< actualPrice`) | Calls `upsertProduct()`, navigates to `/admin/products` with toast state | `localStorage` key `sv_products` | Navigates to `/admin/products` and displays `Toast` (`Product added to shop.` / `Product updated.`) | Inline error under image (`> 2MB`), name, URL (live when non-empty or submitted), MRP, and offer price (live when both prices set or submitted) |
| **User Thread Composer** | `src/components/thread/ThreadView.tsx` | `/user/thread`, `/user/thread/:id` | 1. `draft` (`text`, non-empty trimmed; no max-length rule)<br>2. Disabled attachment `Paperclip` button | Appends `'user'` `ThreadMessage` to component state | In-memory React state only | New `.sv-bubble--user` slides in; input clears | None (Send button disabled when empty) |
| **Mediator Log Composer** | `src/pages/mediator/LogPage.tsx` | `/mediator/log`, `/mediator/log/:id` | 1. `internalMode` toggle (`Public entry` / `Internal note`)<br>2. `draft` (`text`, non-empty trimmed; no max-length rule) | Appends `'mediator'` or `'internal'` entry to state | In-memory React state only | New `Card` (or `.sv-log-card--internal`) appears; input clears | None (Send button disabled when empty) |
| **Mediator Case Action Sheet** | `src/pages/mediator/CasePage.tsx` | `Resolve`, `Request info`, `Escalate` on `/mediator/case/:id` | 1. `note` (`textarea`: required non-empty for `Resolve`; optional for `Request info` / `Escalate`; no length limit) | Updates case `status` and appends `CaseTimelineEvent` | In-memory React state only | Sheet closes; status `Chip` & timeline update | None (Confirm button disabled for `Resolve` while `note` is blank) |
| **Admin User Edit Sheet** | `src/pages/admin/UsersPage.tsx` | Row `"Edit"` / mobile `"Edit role"` on `/admin/users` (gated by `ADMIN_ENABLED = false`) | 1. `Name`, `Email` (`readOnly`)<br>2. `editRole` (`User` / `Mediator` buttons, no validation needed) | Updates matching `AdminUserRecord.role` | In-memory React state only | Sheet closes; table/card role updates | None |
| **Admin ConfirmSheets (Products / Users / Settings)** | `src/components/ui/ConfirmSheet.tsx` | `Delete` on `/admin/products`; `Suspend` on `/admin/users`; `Delete role` / `Revoke access` on `/admin/settings` | Two-step confirmation buttons (`Cancel`/`Continue` → `Go back`/`Confirm ...`); no text fields | Calls `onConfirm` and closes | `ProductsPage` mutates `sv_products` in `localStorage`; `UsersPage` & `SettingsPage` mutate in-memory state only | `ProductsPage` removes row + shows `Toast`; `UsersPage` sets `Suspended`; `SettingsPage` shows `"Recorded"` banner | None |
| **Admin Deals Detail Sheet** | `src/pages/admin/DealsPage.tsx` | Row/card click on `/admin/deals` | 5 `readOnly` `Input`s (`Listing`, `Buyer`, `Seller`, `Escrow amount`, `Platform fee`) | Read-only inspection; no submit | None | N/A | N/A |

- **Reachability**: All User and Mediator forms are reachable in production; all Admin forms are reachable in code only when `ADMIN_ENABLED = true` in `RequireAdmin.tsx` (currently `false`). Zero orphaned form components exist.
- **Validation timing**:
  - `BuyNowSheet`: validates on blur (`touchedId` / `touchedUrl`) AND on submit.
  - `ProductFormPage`: `sourceUrl` and `offerPrice` validate live as typed when non-empty AND on submit; `name` and `actualPrice` validate on submit; `imageUrl` validates `> 2MB` on file change.
  - `ThreadView`, `LogPage`, `CasePage` (`Resolve`): prevent empty submit via disabled button; no format/max-length rules on `draft` or `note`.

---

## 5. ADMIN CAPABILITIES CURRENTLY IMPLEMENTED

- **Access Gate (`src/components/auth/RequireAdmin.tsx`)**:
  - `const ADMIN_ENABLED = false;` — gates all `/admin`, `/admin/dashboard`, `/admin/products`, `/admin/products/new`, `/admin/products/:id/edit`, `/admin/users`, `/admin/deals`, `/admin/settings`, and `/admin/*`.
  - When `false` (current state): renders `EmptyState` (`"This area is not available."` / `"Admin access is restricted."` + ghost `"Return home"` → `/`) and hides all admin navigation.
- **Pages & Actions when `ADMIN_ENABLED = true`**:
  - `/admin/dashboard` (`DashboardPage.tsx`): Read-only KPIs, 7-day SVG chart, Mediator load, Recent signups (static `src/data/admin.ts`).
  - `/admin/products` (`ProductsPage.tsx`): Search, filter by status/platform, navigate to add/edit, **Delete product** via `ConfirmSheet` (**real** `localStorage` mutation on `sv_products`). No inline Pause/Resume button exists on the list.
  - `/admin/products/new` & `/admin/products/:id/edit` (`ProductFormPage.tsx`): **Add** and **Edit** products with image upload (`<= 2MB` data URL), name, Amazon/Flipkart tiles, domain-checked URL, inventory stepper, ₹ MRP & offer price, and live `ProductCard` preview (**real** `localStorage` mutation on `sv_products`).
  - `/admin/users` (`UsersPage.tsx`): Filter by standing, view profile (`readOnly`), edit role (`User`/`Mediator`), suspend user via 2-step `ConfirmSheet` (**in-memory only**, resets on reload).
  - `/admin/deals` (`DealsPage.tsx`): Filter ledger by status/search, inspect read-only deal `BottomSheet` (**static**).
  - `/admin/settings` (`SettingsPage.tsx`): Dev role preview toggle (`Admin view` / `Mediator view`), toggle mediator permissions, trigger `Delete role` / `Revoke access` 2-step `ConfirmSheet`s (**in-memory only**).

---

## 6. USER CAPABILITIES CURRENTLY IMPLEMENTED

- **Discover (`/user/discover`)**: Browse featured top-discount hero product, horizontal snap-scroll active products, and responsive product grids (`1/2/3/4/5` cols); search by name/platform; filter via `All`, `Amazon`, `Flipkart`, `Under ₹2000`, `Under ₹5000`, `Available now` (`in-memory` UI state); change city via location `BottomSheet` (`in-memory`); toggle Save heart (**persisted** in `localStorage` `sv_saved_products`); open external Amazon/Flipkart links (`See on ...` and `Order link`); open `BuyNowSheet` and record recent views (**persisted** in `localStorage` `sv_recent_products`).
- **Buy Now Order Flow (`BuyNowSheet`)**: View 3-step instructions + live 20-hour countdown (`in-memory`, resets on close); open source URL; submit validated Order ID + confirmation URL (**persisted** in `localStorage` `sv_orders_demo-user`), view success screen with repeated 20-hour deadline note + toast. Does **not** decrement `product.available` in `sv_products`.
- **My Orders (`/user/orders`)**: View submitted orders from `sv_orders_demo-user` with live ticking countdowns, `"Deadline passed"` chips, and `"Reopen form"` (`BuyNowSheet`, appends a new order rather than replacing the expired one).
- **Saved (`/user/saved`)**: View saved shop products from `sv_saved_products`, unsave, and open `BuyNowSheet`.
- **Profile (`/user/profile`)**: View member summary, live counts from `sv_orders_demo-user` & `sv_saved_products`, navigate to Orders/Saved, and toggle theme (`localStorage` `shapvault-theme`).
- **Legacy Deals & Mediator Thread (`/user/deals`, `/user/deal/:id`, `/user/thread/:id`)**: Browse legacy `MY_DEALS` tabs and claim legacy `Deal` items (**in-memory only**); send messages in `ThreadPage` (**in-memory only**; `Paperclip` attach button is disabled/stubbed).

---

## 7. MEDIATOR CAPABILITIES CURRENTLY IMPLEMENTED

- **Queue (`/mediator/queue`)**: View 3 semantic KPI cards with 8-point SVG sparklines (`DISPUTE_CASES` / `MEDIATOR_METRICS`); view prioritized queue sorted oldest unresolved first (`aria-sort="ascending"` on `Age`); click row/card/overflow sheet to open `/mediator/case/:id` or `/mediator/log/:id`. Static seed data.
- **Case Detail (`/mediator/case/:id`)**: View dispute summary, open evidence lightbox `BottomSheet`s, view hairline timeline, trigger `Resolve` (requires non-empty note), `Request info`, or `Escalate` confirmation `BottomSheet`s (**in-memory only** — updates status and appends to `timeline` for the current mount, resets on navigation/reload).
- **Activity Log (`/mediator/log/:id`)**: View chronological public & `INTERNAL NOTE` cards, toggle `Public entry` / `Internal note`, and append entries (**in-memory only**, resets on navigation/reload).

---

## 8. UI PRIMITIVES INVENTORY

| Primitive | File | Props (TS Interface) | Variants / Sizes | Used on routes |
| --- | --- | --- | --- | --- |
| `Avatar` | `src/components/ui/Avatar.tsx` | `AvatarProps`: `name`, `src?`, `size?`, `className?` | `size`: `'sm' \| 'md' \| 'lg'` | `/`, `/user/*`, `/admin/dashboard`, `/admin/users` (`AppShell` + pages) |
| `BottomSheet` | `src/components/ui/BottomSheet.tsx` | `BottomSheetProps`: `open`, `onClose`, `title`, `children`, `triggerRef?`, `variant?` | `variant`: `'sheet' \| 'modal'` | `/user/discover`, `/user/saved`, `/user/orders`, `/user/deal/:id`, `/mediator/queue`, `/mediator/case/:id`, `/admin/*` |
| `Button` | `src/components/ui/Button.tsx` | `ButtonProps` (`ComponentPropsWithRef<'button'>`): `variant?`, `size?`, `fullWidth?`, `loading?`, `leadingDot?`, `leftIcon?`, `rightIcon?` | `variant`: `'primary' \| 'secondary' \| 'ghost' \| 'danger'`; `size`: `'sm' \| 'md' \| 'lg'` | All routes (including `RequireAdmin` screen) |
| `Card` | `src/components/ui/Card.tsx` | `CardProps` (`HTMLAttributes<HTMLDivElement>`): `tappable?`, `media?`, `elevated?` | Default `--surface`, `elevated` glass, `media` top slot, `tappable` | All routes |
| `Chip` | `src/components/ui/Chip.tsx` | `ChipProps` (`HTMLAttributes<HTMLSpanElement>`): `tone?`, `pulse?`, `interactive?`, `active?`, `onClick?` | `tone`: `'success' \| 'warning' \| 'danger' \| 'neutral' \| 'info'`; `interactive` button mode | `/user/*`, `/mediator/*`, `/admin/*` |
| `ConfirmSheet` | `src/components/ui/ConfirmSheet.tsx` | `ConfirmSheetProps`: `open`, `onClose`, `onConfirm`, `title`, `targetLabel`, `consequence`, `confirmLabel` | 2-step confirmation sheet | `/admin/products`, `/admin/users`, `/admin/settings` |
| `EmptyState` | `src/components/ui/EmptyState.tsx` | `EmptyStateProps`: `title`, `description`, `action?`, `secondarySlot?` | Standard card with `SV` watermark | `RequireAdmin`, `/user/discover`, `/user/orders`, `/user/saved`, `/user/deals`, `/user/deal/:id`, `/admin/products`, `/admin/users`, `/admin/deals`, `/admin/settings` |
| `Input` | `src/components/ui/Input.tsx` | `InputProps` (`InputHTMLAttributes`): `type?` (`text \| search \| email \| number \| tel \| url`), `size?`, `label?`, `leftIcon?`, `error?`, `onClear?` | `size`: `'md' \| 'lg'`; auto `Search` + clear button on `type="search"` | `/user/discover`, `/user/saved`, `/user/orders`, `/user/thread*`, `/mediator/log*`, `/admin/products*`, `/admin/users`, `/admin/deals` |
| `Skeleton` | `src/components/ui/Skeleton.tsx` | `SkeletonProps` (`HTMLAttributes<HTMLDivElement>`): `variant?` | `variant`: `'text' \| 'heading' \| 'pill' \| 'circle' \| 'card'` | `/user/discover`, `/user/deal/:id` |
| `Table` | `src/components/ui/Table.tsx` | `TableProps<T>`: `columns` (`key`, `header`, `headerNode?`, `ariaSort?`, `align?`, `render`), `rows`, `keyExtractor`, `onRowClick?`, `ariaLabel` | Desktop sticky-header table | `/mediator/queue`, `/admin/products`, `/admin/users`, `/admin/deals` |
| `Toast` | `src/components/ui/Toast.tsx` | `ToastProps`: `message`, `onDismiss`, `durationMs?` | Floating glass pill (`2400ms` default) | `/user/discover`, `/user/saved`, `/user/orders`, `/admin/products` |

- **Unused UI primitives**: None — all 11 primitives in `src/components/ui/` are actively used.
- **Unused layout component**: `src/components/layout/PortalPlaceholder.tsx` has **0** imports across `src/`.

---

## 9. STYLES INVENTORY

- **CSS Files**:
  1. `src/styles/tokens.css`: Locked light (`:root`) and dark (`[data-theme="dark"]`) color tokens, typography scale, spacing scale (`4..64px`), radii, elevations, layout dimensions, motion durations/easings, keyframes (`sv-fade-up`, `sv-sheet-up`, `sv-shimmer`, `sv-spin`), `.sv-page-enter`, `.sv-sheet-enter`, `.sv-skeleton`, and root `@media (prefers-reduced-motion: reduce)`.
  2. `src/styles/index.css`: Tailwind v4 `@import "tailwindcss"`, `@theme` CSS variable mapping, `@layer base` reset + `:focus-visible`, typography helper classes, `.sv-glass`, and primitive/shell classes (`Button`, `Input`, `Chip`, `Card`, `Avatar`, `Skeleton`, `EmptyState`, `AppShell`, `BottomSheet`).
  3. `src/styles/screens.css`: Screen-specific layout rules for `LandingPage` ambient glow/wordmark, `Discover` bar/hero/snap-scroll, `DealDetail` parallax/CTA bar/accordions, `DealsPage` sliding tabs/disputed edge, `ThreadView` bubbles/composer, `LogPage` internal notes, `CasePage` 12-col grid/timeline/mobile action rail, and `Table` desktop/mobile switch.
  4. `src/styles/shop.css`: Shop container (`1440px`), responsive `.sv-product-grid` (`1/2/3/4/5` cols), `ProductCard` media/scrim/float badges/compactness, interactive `Chip`, modal `BottomSheet` variant, `Toast`, 20-hour `DeadlineNotice` card, Admin platform tiles, and mobile FAB.

- **Raw Hex / Pixel Values Grep (`src/**/*.tsx`, `src/**/*.ts`)**:
  - `src\components\shop\SourceBadge.tsx:8`: `color: '#b85d00',` *(documented exception: `// brand colors — exception per phase_s2_plan`)*
  - `src\components\shop\SourceBadge.tsx:12`: `color: '#1e62d0',` *(documented exception: `// brand colors — exception per phase_s2_plan`)*
  - `src\components\shop\BuyNowSheet.tsx:76`: `? window.matchMedia('(min-width: 768px)').matches` *(JS breakpoint query)*
  - `src\components\shop\BuyNowSheet.tsx:91`: `const mq = window.matchMedia('(min-width: 768px)');` *(JS breakpoint query)*
  - `src\pages\mediator\CasePage.tsx:233`: `{/* Mobile Sticky Bottom Action Rail (< 1024px) */}` *(comment only)*
  - **CSS files**: Only `tokens.css` defines raw hex/px tokens; `index.css`, `screens.css`, and `shop.css` use only `@media (min-width: 360px | 768px | 1024px | 1440px)` breakpoint values and `var(--*)` tokens (plus 1px/2px `rgba` inset/shadow in `tokens.css` / `index.css`).

- **`.sv-*` Class Prefixes**:
  - Typography & Glass: `.sv-display`, `.sv-h1`, `.sv-h2`, `.sv-body`, `.sv-label`, `.sv-micro`, `.sv-glass`, `.sv-mono-label`
  - Primitives: `.sv-btn*`, `.sv-spinner`, `.sv-input*`, `.sv-chip*`, `.sv-card*`, `.sv-avatar*`, `.sv-skel-*`, `.sv-empty-watermark`, `.sv-sheet-*`, `.sv-table*`, `.sv-toast*`, `.sv-textarea`
  - Shell & Navigation: `.sv-shell`, `.sv-sidebar*`, `.sv-mobile-topbar`, `.sv-icon-btn*`, `.sv-main*`, `.sv-bottom-bar`, `.sv-bottom-tab*`, `.sv-dev-select*`, `.sv-tap-link`
  - Landing & Legacy Deals/Mediator: `.sv-page-enter`, `.sv-wordmark-enter`, `.sv-hero-ambient`, `.sv-detail-*`, `.sv-floating-cta-bar`, `.sv-price-enter`, `.sv-trust-*`, `.sv-accordion-*`, `.sv-tablist*`, `.sv-tab-*`, `.sv-status-dot*`, `.sv-thread-*`, `.sv-bubble*`, `.sv-system-divider`, `.sv-log-card--internal`, `.sv-timeline-*`, `.sv-case-grid`, `.sv-action-rail`, `.sv-mobile-action-rail`, `.sv-row-actions`
  - Shop & Admin Products: `.sv-shop-container`, `.sv-product-*`, `.sv-source-*`, `.sv-heart-float*`, `.sv-avail-dot*`, `.sv-snap-*`, `.sv-discover-bar`, `.sv-location-pill`, `.sv-hero-media`, `.sv-save-fab*`, `.sv-content-crossfade`, `.sv-mobile-see-link`, `.sv-deadline-*`, `.sv-platform-tile*`, `.sv-admin-thumb*`, `.sv-order-thumb`, `.sv-fab-mobile`, `.sv-success-icon`

---

## 10. GAP ANALYSIS AGAINST THE SHOP SPEC

| Spec Requirement | Current State | Details |
| --- | --- | --- |
| Admin can add a product with: image, name, source platform (Amazon/Flipkart), source URL, available count, actual price (MRP), offer price | **EXISTS and matches spec** *(gated off by `ADMIN_ENABLED = false`)* | Implemented in `ProductFormPage.tsx` with all 7 fields, validations, `localStorage` persistence (`sv_products`), and live `ProductCard` preview. Note: `ProductFormPage` has no UI control to set/toggle `status = "paused"`; and runtime access is blocked while `ADMIN_ENABLED = false`. |
| User sees the product card with those fields, plus "See on Amazon/Flipkart" and a separate "Order link" hyperlink | **EXISTS and matches spec** | Implemented in `ProductCard.tsx`: `1:1` image, name, floating `SourceBadge`, availability count + dot, offer price + MRP + discount %, `"See on [Platform]"` external link, `"Buy Now"`, and separate `"Order link"` external link. |
| "Buy Now" opens an order form with: order ID + order confirmation URL | **EXISTS and matches spec** | Implemented in `BuyNowSheet.tsx` using `BottomSheet` (`variant="modal"` desktop, `"sheet"` mobile) with `Order ID` (`>= 6` chars) and `Order confirmation URL` (`https://...`). |
| Prominent 20-hour submission rule shown both in the form and on the success screen | **EXISTS and matches spec** | `DeadlineNotice` card renders the exact 20-hour rule + pulsing dot + `Clock` icon in the order form (with live `XXh XXm` countdown) AND again on the `"Order submitted."` success screen. |
| `/user/orders` lists user's submitted orders with deadline countdown and status | **EXISTS and matches spec** | Implemented in `OrdersPage.tsx` reading `sv_orders_demo-user`, showing product thumbnail, name, order ID, live ticking countdown, `Pending`/`Approved`/`Rejected` chip, and `"Deadline passed"` + `"Reopen form"` for expired pending orders. |
| `/admin/products` and `/admin/products/new` exist and are functional | **EXISTS but incomplete** | Both routes (plus `/admin/products/:id/edit`) exist and mutate `sv_products` in `localStorage`, **but**: (1) `ADMIN_ENABLED = false` blocks them at runtime; (2) `/admin/products` has `Edit` & `Delete` only (no quick `Pause`/`Activate` action in list or form); (3) all data is client-local (`localStorage`), with no backend API. |

---

## 11. WHAT'S STUBBED vs. REAL

| Component / Surface | Real (persists / mutates state) | Stubbed (visual only / static / in-memory / TODO) |
| --- | --- | --- |
| `RequireAdmin.tsx` | Blocks `/admin/*` when `ADMIN_ENABLED = false` | Hardcoded `const ADMIN_ENABLED = false` instead of real session/auth |
| `AppShell.tsx` | Route navigation, tablet rail collapse state, dev portal switcher (`import.meta.env.DEV`), theme toggle (`shapvault-theme` in `localStorage`) | — |
| `LandingPage.tsx` | Navigation to `/user/discover` & `/mediator/queue`; theme toggle | — |
| `DiscoverPage.tsx` | Reads/filters `sv_products`; persists `sv_saved_products` & `sv_recent_products`; opens `BuyNowSheet` | Location picker & search/filter chips are in-memory UI state; 600ms load delay is simulated `setTimeout`; product images are static `/deals/*.svg`; `Buy Now` does not decrement `available` |
| `ProductCard.tsx` | Heart toggle (`onToggleSave`), `Buy Now` (`onBuyNow`), external `See on` / `Order link` tabs (`target="_blank"`) | `onInspect` only updates `recentIds` (no product detail page route exists for `Product`) |
| `BuyNowSheet.tsx` | Validates Order ID & URL; writes `OrderSubmission` to `localStorage` (`sv_orders_demo-user`); shows success state + `Toast` | Hardcoded `DEMO_USER_ID = 'demo-user'`; form countdown resets on close; no backend verification API |
| `OrdersPage.tsx` | Reads `sv_orders_demo-user`; live 1-minute countdown tick; `"Reopen form"` opens `BuyNowSheet` | `"Reopen form"` appends a duplicate `OrderSubmission` rather than updating an existing pending record; no backend status updates |
| `SavedPage.tsx` / `ProfilePage.tsx` | Reads `sv_products`, `sv_saved_products`, `sv_orders_demo-user`; unsave mutates `sv_saved_products`; theme toggle | Hardcoded `"ShapVault Member · Member since 2024"` profile details |
| `DealDetailPage.tsx` / `DealsPage.tsx` | Accordion toggles, tab switching, `"View profile"` `BottomSheet`, `"Claim Deal"` local state | Legacy `Deal` model (`src/data/deals.ts`) disconnected from shop `Product`s; `"Claim Deal"` is ephemeral; `"View profile"` says `"Profile coming soon"` |
| `ThreadPage.tsx` / `ThreadView.tsx` | Appends user messages to local state | No persistence; `Paperclip` attachment button is permanently `disabled` (`"Attach evidence (coming soon)"`) |
| `QueuePage.tsx` / `CasePage.tsx` / `LogPage.tsx` | Sort display, evidence lightbox sheet, `Resolve`/`Request info`/`Escalate` mutate in-memory `status` & `timeline`, log appends in-memory `entries` | Static `DISPUTE_CASES` seed; all case & log mutations reset on reload/navigation; disconnected from `sv_orders_demo-user` |
| `ProductsPage.tsx` / `ProductFormPage.tsx` | Full CRUD (`Add`, `Edit`, `Delete`) persisted in `localStorage` (`sv_products`); base64 image upload (`<= 2MB`); live preview | Blocked behind `ADMIN_ENABLED = false`; no `paused` toggle in UI; no cloud image storage or backend API |
| `DashboardPage.tsx` / `UsersPage.tsx` / `DealsPage.tsx` / `SettingsPage.tsx` | Filter tabs/chips, detail sheets, `UsersPage` edit/suspend & `SettingsPage` permission/confirm actions update in-memory state | Blocked behind `ADMIN_ENABLED = false`; static `src/data/admin.ts`; all mutations reset on reload; `SettingsPage` uses dev `Admin view`/`Mediator view` preview toggle |

---

## 12. VERDICT — WHAT TO BUILD NEXT

1. **Wire real image upload & backend persistence for products and orders** (`src/data/products.ts`, `src/lib/shopStore.ts`, `src/pages/admin/ProductFormPage.tsx`, `src/components/shop/BuyNowSheet.tsx`): Replace `localStorage` (`sv_products`, `sv_orders_demo-user`) and `2MB` base64 data URLs with backend API endpoints and atomic `available` stock decrements when orders are placed/approved.
2. **Replace hardcoded `ADMIN_ENABLED = false` with real authentication & RBAC** (`src/components/auth/RequireAdmin.tsx`, `src/pages/admin/SettingsPage.tsx`, `src/pages/user/ProfilePage.tsx`): Authenticate `userId` (removing `DEMO_USER_ID = 'demo-user'`), gate `/admin/*` on verified admin session claims, and remove the dev `Admin view`/`Mediator view` toggle in `SettingsPage.tsx`.
3. **Add product status (`active` / `paused`) controls to Admin Product Management** (`src/pages/admin/ProductsPage.tsx`, `src/pages/admin/ProductFormPage.tsx`): Add a status selector in `ProductFormPage.tsx` and a Pause/Activate row action in `ProductsPage.tsx` so admins can actually pause and unpause listings.
4. **Update expired orders cleanly & connect product detail / mediator dispute workflows** (`src/pages/user/OrdersPage.tsx`, `src/pages/user/DealDetailPage.tsx`, `src/pages/user/DealsPage.tsx`, `src/data/mediator.ts`): Make `"Reopen form"` on `/user/orders` update the existing order submission instead of creating a duplicate, and reconcile or remove the legacy `$`-denominated `Deal` pages (`/user/deal/:id`, `/user/deals`) and placeholder `PortalPlaceholder.tsx` (`src/components/layout/PortalPlaceholder.tsx`).
5. **Replace placeholder geometric SVGs with real product imagery** (`public/deals/*.svg`, `src/data/products.ts`): Swap the 5 wireframe vector SVGs for real product photos so `ProductCard` media and `BuyNowSheet` thumbnails match production e-commerce quality.
6. **Persist Mediator case actions, activity logs, and thread attachments** (`src/pages/user/ThreadPage.tsx`, `src/components/thread/ThreadView.tsx`, `src/pages/mediator/CasePage.tsx`, `src/pages/mediator/LogPage.tsx`): Persist chat/log entries and resolution decisions to a store/API and enable the currently disabled `Paperclip` attachment control.
