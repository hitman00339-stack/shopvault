# Final Audit v3 (Phase S4 — Shop Model)

**Auditor**: `qa-auditor` (headless Chromium Playwright)  
**Production Target**: `vite preview` (`http://localhost:4173`, `ADMIN_ENABLED=false`)  
**Admin Dev Target**: `vite` (`http://localhost:5173`, temporary `ADMIN_ENABLED=true` sweep, then restored to `false`)  
**Viewports**: `320`, `390`, `768`, `1024`, `1440`  
**Themes**: `light` and `dark`

## Sweep Totals
- **Production build checks (`11` routes × `5` widths × `2` themes)**: **110 / 110 PASS**
- **Temporary dev `ADMIN_ENABLED=true` admin product checks (`3` routes × `5` widths × `2` themes)**: **30 / 30 PASS**
- **Combined checks**: **140 / 140 PASS**
- **Horizontal overflows**: **0 / 140**
- **Mobile tap-target violations (`< 44×44px`)**: **0 / 140**
- **Console / uncaught page errors**: **0 / 140**
- **Icon-only buttons missing `aria-label`**: **0**
- **Table `<th>` missing `scope="col"`**: **0**
- **Production Admin Isolation**: `ADMIN_BLOCKED_IN_PROD = true` (`/admin` & `/admin/products` render `"This area is not available."`)

## Edge Cases Verified (S4.2)
- Sold-out product (`Logitech MX Master 3S`): `Buy Now` disabled (`Sold out` chip + `--canvas` scrim); order sheet unopenable.
- Low stock (`< 5` units) & zero stock (`0` units): warning (`--warning`) and danger (`--danger`) availability dots verified.
- Admin form validation: `offerPrice >= actualPrice` blocked; wrong source domain (`amazon.` vs `flipkart.`) blocked with inline error.
- Order form validation: 1 field filled keeps `"Submit order form"` disabled; 2 fields with invalid URL (`http://...`) shows inline error on submit without submitting.
- `/user/orders` deadline passed: renders `"Deadline passed"` warning chip, `"DEADLINE PASSED"` countdown, and `"Reopen form"` ghost button without crash.
- `prefers-reduced-motion`: `REDUCED_MOTION_DOT = "none"` (pulsing deadline dot disabled).

## WCAG AA Contrast (Measured in Production Chromium)
| Pair | Light Mode | Dark Mode | Requirement |
| --- | --- | --- | --- |
| `--ink` on `--canvas` | `15.46 : 1` | `18.14 : 1` | `>= 4.5 : 1` (**PASS**) |
| `--ink` on `--surface` | `16.83 : 1` | `16.71 : 1` | `>= 4.5 : 1` (**PASS**) |
| `--ink-secondary` on `--canvas` | `4.66 : 1` | `6.88 : 1` | `>= 4.5 : 1` (**PASS**) |
| `--on-accent` on `--accent` | `5.02 : 1` | `5.02 : 1` | `>= 4.5 : 1` (**PASS**) |
