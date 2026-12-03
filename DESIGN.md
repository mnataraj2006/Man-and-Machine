# Design

> **Single Authoritative Design System**: See [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) for the complete semantic token catalog, component specifications, typography scale, accessibility targets, responsive layout standards, and portal guidelines.

## Impeccable Context Summary

- **Mode Segmentation**:
  - **Persuade** (`LandingPage`, `Pricing`, `RegisterGym`, `Signup`, Auth screens): High-contrast architectural obsidian (`#090909`) & precision steel surfaces (`#141414`), `Oswald` display headings paired with `Barlow` editorial body, authoritative `/api/billing/plans` pricing, genuine product capability previews.
  - **Operate** (`PlatformControlCenter`, `Admin`, `Trainer`, `Client` portals): Restrained precision SaaS (`Barlow` sans UI + `JetBrains Mono` / tabular numerals), persistent chrome-stable sidebars without route-transition flashes, dark/light theme parity via CSS custom properties in `frontend/src/styles/variables.css` and `frontend/src/styles/theme.css`.
- **Banned Anti-Patterns**: Generic equal-grid KPI icon cards on every dashboard, eyebrow kickers above headings, nested cards inside cards, gradient text, decorative glassmorphism/glows, purple/blue AI gradients, single-sided colored borders, uppercase `Oswald` inside dense tables/buttons, and `Arial` in printable receipts.
