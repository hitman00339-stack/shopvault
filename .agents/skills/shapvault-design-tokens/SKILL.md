---
name: shapvault-design-tokens
description: Use when creating or editing any ShapVault component, screen, or style. Enforces the locked token set in /AGENTS.md.
---

# ShapVault Design Tokens

Always enforce the locked design system in `/AGENTS.md`. Never introduce new colors, fonts, spacing values, or radii outside this token set. No hard-coded hex or pixel values inside components — consume CSS custom properties / theme tokens only.

## Locked Color Tokens

### Light Mode (`:root`)
- `--canvas: #f5f5f7`
- `--surface: #ffffff`
- `--surface-elevated: rgba(255, 255, 255, 0.72)` with `backdrop-filter: blur(20px) saturate(180%)`
- `--ink: #1d1d1f`
- `--ink-secondary: #6e6e73`
- `--ink-tertiary: #86868b`
- `--line: rgba(0, 0, 0, 0.08)`
- `--accent: #1a7f4b`
- `--accent-soft: #e8f3ec`
- `--danger: #d93a3a`
- `--warning: #b86e00`
- `--success: #1a7f4b`

### Dark Mode (`[data-theme="dark"]`)
- `--canvas: #0a0a0f`
- `--surface: #15151a`
- `--surface-elevated: rgba(21, 21, 26, 0.72)` with `backdrop-filter: blur(20px) saturate(180%)`
- `--ink: #f5f5f7`
- `--ink-secondary: #98989d`
- `--ink-tertiary: #86868b`
- `--line: rgba(255, 255, 255, 0.1)` (minimum on charcoal)
- Accent + semantic colors (`--accent`, `--accent-soft`, `--danger`, `--warning`, `--success`) remain unchanged.

## Typography Scale

Inter variable for all UI. Display headings: Inter Display Semibold, tracking `-0.03em`.

| Role | Size | Weight | Letter-Spacing | Line-Height |
| --- | --- | --- | --- | --- |
| Display | `clamp(2.2rem, 5vw, 3.5rem)` | `600` | `-0.03em` | `1.15` |
| H1 | `1.75rem` | `600` | `-0.02em` | `1.25` |
| H2 | `1.25rem` | `600` | `-0.01em` | `1.25` |
| Body | `0.9375rem` | `400` | `0` | `1.5` |
| Label | `0.8125rem` | `500` | `0.01em` | `1.4` |
| Micro | `0.6875rem` | `500` | `0.04em` (uppercase) | `1.4` |

## Spacing Scale

Allowed values only (px): `4`, `8`, `12`, `16`, `20`, `24`, `32`, `48`, `64`.
- Mobile page padding: `24px` (`--space-24`)
- Desktop page padding: `32px`–`48px` (`--space-32` / `--space-48`)

## Radius

- `--r-sm: 8px` (inputs, chips)
- `--r-md: 14px` (cards, buttons)
- `--r-lg: 20px` (sheets, modals)
- `--r-full: 999px` (pills, avatars)

## Elevation

- Level 0: flat + `--line` border only
- Level 1 (`--elev-1`): `0 1px 2px rgba(0,0,0,0.04)` + `--line`
- Level 2 (`--elev-2`, floating): `0 8px 30px rgba(0,0,0,0.08)` + glass
- Level 3 (`--elev-3`, modal): `0 16px 48px rgba(0,0,0,0.16)` + dimmed blur overlay (`rgba(0,0,0,0.4)` + `blur(4px)`)

No text shadows. No heavy borders. Hairlines + surface contrast do the work.

## Motion Table

| Interaction | Behavior | Duration & Easing |
| --- | --- | --- |
| Page / portal transition | Content fades up `8px`, opacity `0→1` | `280ms cubic-bezier(0.2, 0.8, 0.2, 1)` |
| Card press | Scale `0.98→1`, shadow lifts one level | `160ms ease-out` |
| Bottom sheet / modal | Glass surface slides up + backdrop dim `0→0.4` | `320ms cubic-bezier(0.22, 1, 0.36, 1)` |
| Tab switch | Underline/pill moves, content cross-fades `120ms` | `200ms` total |
| Status chip change | Background cross-fades, no flash | `200ms` |
| Skeleton → content | Shimmer opacity `0.4→0.8` loop then cross-fade | `1.4s` loop |

Respect `prefers-reduced-motion`: disable parallax, scale, and slide; keep opacity fades only.
Glass (`--surface-elevated`) is for floating/elevated surfaces only: top bars, floating action bars, modals, mediator action rail. Do not glass every card.

## Anti-Patterns (Forbidden)

- Do not use Blinkit's yellow-green palette. Borrow mobile ergonomics, not colors.
- Do not copy ShopVault CSS, templates, or page structure.
- No centered text in tables, forms, or list rows. Left-align content; right-align numeric.
- No gradients behind body text. No neon glows. No decorative mesh backgrounds.
- No full-glass cards everywhere.
- No transition longer than `400ms` for standard UI. No bouncing loops.
- No hamburger-only navigation on desktop. No bottom tab bar on desktop.

## Pre-Completion Checklist

- [ ] Before finishing, grep the changed files for raw hex values and raw px values; every value must come from a token.
- [ ] Verify light mode (`:root`) and dark mode (`[data-theme="dark"]`) both render cleanly.
- [ ] Confirm focus ring (`2px` accent at `40%` opacity, offset `2px`) is present on interactive controls.
