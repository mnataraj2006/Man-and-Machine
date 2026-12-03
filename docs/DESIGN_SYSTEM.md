# MAN & MACHINE — AUTHORITATIVE DESIGN SYSTEM

> **Scope**: Single authoritative UI/UX specification for the entire Man & Machine React frontend (`frontend/src`). Follow Impeccable v4.13.1 rules (`PRODUCT.md` + `.agent/skills/impeccable`) alongside this document.

---

## 1. Brand Identity & Design Philosophy

- **Identity**: **Man & Machine** — commercial multi-tenant gym management, billing, and biometric access SaaS.
- **Brand Personality**: Industrial strength, mechanical precision, operational calm, trustworthiness.
- **Two Surface Modes**:
  1. **Persuade (Public Website, Pricing, Registration & Authentication)**: Dark architectural obsidian (`#090909`), high-impact `Oswald` condensed display titles paired with crisp `Barlow` body copy, sharp metallic hairline borders (`#262626` / `#303030`), kinetic crimson primary actions (`#D62E1F` / `#EB3E2E`), zero fabricated stats or testimonials.
  2. **Operate (Platform Control Center, Gym Admin, Client & Trainer Portals)**: Precision SaaS clarity supporting both Dark (`#0D0D0F` / `#141417`) and Light (`#F5F6F8` / `#FFFFFF`) themes cleanly via semantic CSS variables (`variables.css` + `theme.css`). Operational interfaces use `Barlow` for headings, labels, buttons, and tables — never shouted all-caps display lettering in dense data views.

---

## 2. Semantic Color Tokens (`frontend/src/styles/variables.css` & `theme.css`)

All contrast pairings meet **WCAG 2.2 AA** (`>= 4.5:1` small text, `>= 3:1` large text and borders):

| Token | Dark Value | Light Value | Role |
|---|---|---|---|
| `--bg-primary` | `#09090B` | `#F4F6F8` | Page canvas |
| `--bg-secondary` | `#111114` | `#FFFFFF` | Sidebar, top bar, filter strips |
| `--bg-card` | `#16161A` | `#FFFFFF` | Primary operational surface / table container |
| `--bg-elevated` | `#1E1E24` | `#F8FAFC` | Modals, dropdowns, hover rows |
| `--text-primary` | `#F5F5F7` | `#0F172A` | Primary headings, body, currency totals |
| `--text-secondary` | `#C2C5CC` | `#475569` | Labels, descriptions, table subtitles (`7.8:1` / `7.2:1`) |
| `--text-muted` | `#9CA0A8` | `#596270` | Helper copy, timestamps, metadata (`>= 5.1:1`) |
| `--border-primary` | `#2A2A32` | `#DCE1E8` | Structural dividers & input borders |
| `--border-secondary` | `#202027` | `#E9EDF2` | Hairline table rows & subtle splits |
| `--accent-primary` | `#F24B3D` | `#C8281D` | Accessible brand text & icon links on surfaces (`>= 4.6:1`) |
| `--accent-solid` | `#D62E1F` | `#D62E1F` | Solid primary button fill with `#FFFFFF` text (`4.88:1` AA) |
| `--accent-solid-hover` | `#BD2417` | `#B52115` | Solid button hover |
| `--accent-soft` | `rgba(214, 46, 31, 0.14)` | `rgba(214, 46, 31, 0.10)` | Active sidebar item, subtle state tint |
| `--success` | `#34D399` | `#047857` | Paid, Active, Online |
| `--warning` | `#FBBF24` | `#B45309` | Expiring, Pending Approval, Stale |
| `--danger` | `#F87171` | `#B91C1C` | Suspended, Overdue, Failed |
| `--info` | `#60A5FA` | `#1D4ED8` | Trialing, Queued, Neutral telemetry |
| `--focus-ring` | `0 0 0 3px rgba(242, 75, 61, 0.45)` | `0 0 0 3px rgba(214, 46, 31, 0.35)` | Visible `:focus-visible` ring |

---

## 3. Typography & Numeric Discipline (`typography.css`)

- **Display Font (`--mm-font-display`)**: `'Oswald', sans-serif` — reserved strictly for public hero headlines, pricing tier headers, and brand wordmark.
- **UI & Body Font (`--mm-font-body`)**: `'Barlow', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` — clean, athletic industrial sans across every operational portal, form, button, modal, and print sheet (replacing generic `Inter` / `Arial`).
- **Monospace / Identifiers (`--mm-font-mono`)**: `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` — device serial numbers, client IDs (`MM000001`), GST invoice codes, audit IDs.
- **Numeric Precision**:
  - `.mm-tabular` (`font-variant-numeric: tabular-nums`): mandatory on all currency figures (`₹`), counts, percentages, dates, and table columns.
  - Financial amounts use right-aligned table cells (`text-right mm-tabular`) formatted via shared locale helpers (`₹2,000` / `₹2,000.50`).

---

## 4. Layout, Navigation & Stability Standards

- **Shell Chrome Stability**: `AdminLayout`, `PlatformLayout`, `ClientLayout`, and `TrainerLayout` stay permanently mounted across intra-portal route transitions; only inner `<main>` content swaps with localized `<LoadingSkeleton />` placeholders (`<AdminContentFallback />`), eliminating full-screen flashes.
- **Single Navigation Pattern per Portal**:
  - **Desktop (`>= 1024px`)**: Fixed persistent left sidebar (`248px`–`260px`) with grouped operational sections, branch switcher in header, sticky primary actions.
  - **Tablet (`768px`–`1023px`) & Mobile (`320px`–`767px`)**: Single compact header with accessible menu toggle opening a slide-over drawer (`DashboardMobileDrawer`) + minimum `44px × 44px` touch targets (`--mm-touch-min`).
- **Breakpoints Covered**: `320px`, `360px`, `375px`, `390px`, `430px`, `768px`, `1024px`, `1280px`, `1366px`, `1440px`, `1920px`, `2560px` with zero horizontal page overflow (`overflow-x: clip`; tables scroll horizontally inside dedicated `.mm-table-wrap` containers).

---

## 5. Icons (`lucide-react`)

- Unified **1 icon library** (`lucide-react`) at `strokeWidth={1.75}` (`14px`–`18px` inline/nav/buttons, `20px`–`24px` empty states/headers). Unused Material Symbols external stylesheet removed from `index.html`.
- No icons inside every KPI box or heading by default; icon-only controls MUST specify `aria-label` (and `title` where helpful).

---

## 6. Shared UI Component Catalog (`frontend/src/components/UI/DesignSystem.jsx`)

Authoritative reusable primitives exported from `DesignSystem.jsx`:
- **Actions**: `Button` (`primary`, `secondary`, `danger`, `ghost`, `sm|md|lg`, loading spinner state), `IconButton` (enforces `aria-label` + 44px touch area on mobile), `DropdownMenu`
- **Forms**: `Input`, `Textarea`, `SearchInput`, `Select`, `DateInput`, `Checkbox`, `RadioGroup`, `ToggleSwitch`, `FormSection`, `FileUploadControl`
- **Data Display & Navigation**: `PageHeader`, `SectionHeader`, `MetricStrip` / `StatItem` (replaces repetitive equal-card grids), `DataTable`, `FilterBar`, `StatusBadge`, `Tabs`, `Breadcrumbs`, `Pagination`, `ChartContainer`, `Tooltip`
- **Feedback & Overlays**: `Alert`, `ToastBanner`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `Modal` (`role="dialog"`, `aria-modal="true"`, Escape-to-close), `ConfirmDialog` (consequence summary + explicit destructive action label), `Drawer`

---

## 7. Operational Rules & Anti-Patterns to Avoid

1. **No nested cards** (`Card` inside `Card`). Use subtle dividers (`border-t border-[var(--border-secondary)]`) or flat surface strips.
2. **No eyebrow kickers above operational headings** (`<span>CATEGORY</span>` above `<h1>`). Keep headings direct and scannable.
3. **No equal-weight 12-card icon grids** on dashboards. Lead with a clean high-signal KPI strip + primary operational queue/table + contextual trend/alerts.
4. **No color-only status**: Pair dot/tint with explicit readable text (`ACTIVE`, `EXPIRING`, `PENDING`, `SUSPENDED`, `ONLINE`, `OFFLINE`).
5. **No fake zeroes while loading**: Show localized skeletons until backend telemetry resolves; show actionable error/retry banners if network requests fail.
6. **Respect `prefers-reduced-motion: reduce`**: Disable non-essential transform/slide transitions globally.

---

## 8. Instructions for Future Developers & AI Agents

1. **Always check `tokens` & `DesignSystem.jsx` before introducing new CSS or components.** Reuse existing components (`ConfirmDialog`, `DataTable`, `FilterBar`, `EmptyState`, `StatusBadge`) instead of creating one-off inline buttons or hardcoded `#181818`/`#858585` styles.
2. **Verify against Impeccable before finishing UI edits**:
   ```bash
   npx impeccable detect --changed
   ```
3. **Never alter backend endpoint contracts, tenant/branch filters, financial integer arithmetic, or biometric safety controls during UI updates.**
