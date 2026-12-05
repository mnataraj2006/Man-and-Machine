# GymOS — Registration Accessibility Results (WCAG 2.2 AA Target)

## Implemented Accessibility Controls
- **Semantic Landmarks**: `<header>`, `<main>`, `<aside>`, `<footer>`, `<nav aria-label="Registration progress">`, `<ol>` stepper with `aria-current="step"`.
- **Form Labels & Autocomplete**: Every input has an explicit `<label htmlFor="...">` and appropriate `autocomplete` (`organization`, `email`, `tel-national`, `postal-code`, `name`, `username`, `new-password`).
- **Error & State Announcements**: Validation and server errors use `role="alert"` and non-color-only text messages directly beneath the relevant field; completed stepper stages use checkmark icons, not color alone.
- **Password Visibility Controls**: Show/hide buttons include dynamic `aria-label` (`Show password` / `Hide password`).
- **Button & Badge Contrast**: Fixed dark-theme CSS bleed on primary `#D92D20` and `#101828` buttons to guarantee `#FFFFFF` text (`> 4.5:1` contrast ratio).
- **Keyboard Focus**: Visible `focus-visible:ring-2 focus-visible:ring-[#D92D20]` across links, stepper buttons, segmented controls, and CTAs.
