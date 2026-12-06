# ShapVault — Workspace Rules

Always active. Every session must follow this file. ShapVault is a multi-role deals marketplace with three portals — User, Admin, Mediator. Design language: Apple-restrained + Blinkit mobile ergonomics. No ShopVault assets, CSS, templates, or page structures. Ever.

Tagline direction: "The quiet place for loud deals."

## Tokens (locked)

Light mode:
--canvas: #f5f5f7
--surface: #ffffff
--surface-elevated: rgba(255,255,255,0.72) + backdrop-filter: blur(20px) saturate(180%)
--ink: #1d1d1f
--ink-secondary: #6e6e73
--ink-tertiary: #86868b
--line: rgba(0,0,0,0.08)
--accent: #1a7f4b
--accent-soft: #e8f3ec
--danger: #d93a3a
--warning: #b86e00
--success: #1a7f4b

Dark mode:
--canvas: #0a0a0f
--surface: #15151a
--surface-elevated: rgba(21,21,26,0.72) + same blur
--ink: #f5f5f7
--ink-secondary: #98989d
--line: rgba(255,255,255,0.1)
(accent + semantic colors unchanged)

No hard-coded hex or pixel values inside components. Consume tokens only.

## Typography

Inter variable for all UI. Display headings: Inter Display Semibold, tracking -0.03em.

Display: clamp(2.2rem, 5vw, 3.5rem) / 600 / -0.03em
H1: 1.75rem / 600 / -0.02em
H2: 1.25rem / 600 / -0.01em
Body: 0.9375rem / 400 / 0
Label: 0.8125rem / 500 / 0.01em
Micro: 0.6875rem / 500 / 0.04em uppercase

Line-height: 1.15 display, 1.25 headings, 1.5 body, 1.4 labels.

## Spacing / Radius / Elevation

Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48, 64. Nothing outside this scale. Mobile page padding 24, desktop 32–48.

Radius: --r-sm 8px (inputs, chips), --r-md 14px (cards, buttons), --r-lg 20px (sheets, modals), --r-full 999px (pills, avatars).

Elevation:
Level 0: flat + --line border only
Level 1: 0 1px 2px rgba(0,0,0,0.04) + --line
Level 2 (floating): 0 8px 30px rgba(0,0,0,0.08) + glass
Level 3 (modal): 0 16px 48px rgba(0,0,0,0.16) + dimmed blur overlay

No text shadows. No heavy borders. Hairlines + surface contrast do the work.

## Layout

Breakpoints: sm 640, md 768, lg 1024, xl 1280.

Mobile (<768): bottom tab bar (4–5 items, glass, safe-area inset). Sticky glass top bar with logo/page title left, search + avatar right.
Tablet (768–1023): collapsible left rail. Two-column card grids.
Desktop (≥1024): fixed 240px left sidebar (dark surface even in light mode). User portal content max-width 1280px centered. Admin/Mediator full-width for data density.

Critical mobile rule: every primary action in the User portal must be thumb-reachable in the bottom 40% of the viewport. Never top-right-only.

Admin/Mediator on mobile: tables become stacked card rows with inline status chips. No horizontal-scroll tables below md. Sidebar becomes bottom sheet via hamburger in glass top bar.

## Portal requirements

USER PORTAL
- Discover: glass top bar with location pill + search; one full-bleed featured hero card; horizontal snap-scroll "Active deals"; vertical "Saved" and "Recent" lists; skeleton shimmer on load.
- Deal detail: full-width image with subtle parallax; floating glass bottom price bar (price left, Claim/Buy pill right); expandable description/terms/timeline; sticky CTA respects env(safe-area-inset-bottom).
- My Deals: tabs Active / Pending / Completed / Disputed; each row a card with status chip, counterparty avatar, context action; Disputed rows surface "Open mediator chat."
- Mediator thread: restrained iMessage-like bubbles; user right (accent-tinted glass), mediator left (surface); system events as centered micro-text with hairline divider, not chat bubbles.

MEDIATOR PORTAL
- Queue/Overview: 3 metric cards (Open disputes, Awaiting response, Resolved this week); prioritized queue as table on desktop, stacked cards on mobile; default sort oldest unresolved first.
- Case detail: two-column desktop (timeline/evidence left, action rail right); mobile action rail = sticky bottom bar; primary resolution action never below fold.
- Communication log: same thread component, but internal notes styled distinctly (monospace micro-label, muted surface); every action writes to immutable activity log.

ADMIN PORTAL
- Dashboard: KPI row (Active users, GMV, Open disputes, Mediator SLA); one volume trend chart; two lists ("Mediator load", "Recent signups"); max 4 chart colors, all semantic.
- Users/Mediators: full-width table desktop with sticky header; identity left, numeric right; row hover reveals quiet glass action menu; mobile = identity + status chip + overflow per card.
- Deals/Transactions: filterable ledger; stable status chips; left-align identity/amounts, right-align numeric.
- Settings/Roles: role-gated visibility; destructive actions require two-step confirmation sheet, never confirm().

## Motion

Page/portal transition: content fades up 8px, opacity 0→1, 280ms cubic-bezier(0.2,0.8,0.2,1)
Card press: scale 0.98→1, shadow lifts one level, 160ms ease-out
Bottom sheet/modal: glass surface slides up + backdrop dim 0→0.4, 320ms spring-like cubic-bezier
Tab switch: underline/pill moves, content cross-fades 120ms, 200ms total
Status chip change: background cross-fades, no flash, 200ms
Skeleton→content: shimmer opacity 0.4→0.8 loop then cross-fade, shimmer 1.4s loop

Respect prefers-reduced-motion: disable parallax, scale, slide; keep opacity fades only.

Glass is for floating/elevated surfaces only: top bars, floating action bars, modals, mediator action rail. Do not glass every card.

## Component contracts

Button: primary (accent fill, white text), secondary (surface + hairline), ghost (text only), danger (destructive confirmation only). Min height 44px mobile, 40px desktop. Full-width in sticky bottom bars.
Input/Search: --surface fill, --line border, --r-sm. Focus ring 2px accent at 40% opacity, offset 2px. No inner shadows.
Status chip: pill, --r-full, Label size. Semantic background at 12–16% opacity, text at full semantic color. Never saturated fill behind long text.
Card: --surface, --r-md, --line, Level-1. Entire card tappable on mobile.
Bottom sheet: glass --surface-elevated, --r-lg top corners, drag handle centered, backdrop rgba(0,0,0,0.4) + blur(4px). Focus trap + aria-modal="true".
Table (desktop only): sticky header, Micro uppercase labels, row height 56px, hairline separators. No vertical borders. Identity left, numeric right. Hover uses --accent-soft, never full-color highlight.
Empty state: quiet illustration or monogram watermark, one sentence explaining what will appear, one primary action. Never bare "No data."

## Accessibility

Visible focus (2px accent offset 2px) on every interactive element.
Text contrast WCAG AA 4.5:1 on canvas and surface.
Icon-only buttons require aria-label.
Sheets/modals trap focus and return focus to trigger on close.
Tables use <th scope="col">; no fake tabular divs.
Tap targets ≥ 44×44px mobile.
No horizontal scroll at 320px width — test explicitly.
Dark mode checked on every component, not added at the end. --line at rgba(255,255,255,0.1) minimum on charcoal.

## Anti-patterns

Do not use Blinkit's yellow-green palette. Borrow mobile ergonomics, not colors.
Do not copy ShopVault CSS, templates, or page structure.
No centered text in tables, forms, or list rows. Left-align content; right-align numeric.
No gradients behind body text. No neon glows. No decorative mesh backgrounds.
No full-glass cards everywhere.
No transition longer than 400ms for standard UI. No bouncing loops.
No hamburger-only navigation on desktop. No bottom tab bar on desktop.

## Build sequence

1. Tokens + theme (CSS variables or Tailwind @theme), light + dark.
2. Primitives: Button, Input, Chip, Card, Sheet, Table shell, Empty state, Avatar, Skeleton.
3. Global shell: responsive sidebar / bottom tab bar + glass top bar.
4. User portal screens.
5. Mediator portal screens.
6. Admin portal screens.
7. Motion pass + accessibility audit + 320px test.

## Validation before marking any task complete

- [ ] Tokens consumed, no raw hex/pixel inside components
- [ ] Light + dark mode render on every changed screen
- [ ] No horizontal overflow at 320 / 390 / 768 / 1024 / 1440
- [ ] Tap targets ≥ 44×44px mobile
- [ ] Focus visible on every interactive element
- [ ] Sheets/modals trap focus, close on Esc
- [ ] prefers-reduced-motion disables non-essential motion
- [ ] Admin/Mediator tables degrade to cards below md
- [ ] User primary actions thumb-reachable on mobile
- [ ] Run existing lint/typecheck/test commands; do not invent scripts

If a user request conflicts with this file, flag the conflict and ask before deviating.
