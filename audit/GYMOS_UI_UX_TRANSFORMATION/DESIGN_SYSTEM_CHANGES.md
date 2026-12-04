# Design System Changes

- Updated `frontend/src/styles/variables.css` and `frontend/src/styles/theme.css` with `::selection`, `.mm-tabular` (`font-variant-numeric: tabular-nums`), and `:focus-visible` ring rules.
- Updated `StatItem` in `frontend/src/components/UI/DesignSystem.jsx` to use `var(--text-primary)`, `var(--accent-primary)`, `var(--success)`, `var(--warning)`, and `var(--danger)` for WCAG AA contrast in both Light (`rgb(244, 246, 248)`) and Dark (`rgb(9, 9, 11)`) modes.
