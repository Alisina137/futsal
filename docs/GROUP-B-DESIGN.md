# Group B — Design system and structure

## Phase 14 — Design foundations
Preserve approved blue/white identity, logo and semantic booking colors. Improve shared caption/body readability, muted contrast, form control contrast, restrained elevation, button wrapping and reusable spacing/layout metrics. Existing screens using Button/Card/TextField/AppText inherit the changes. Custom layouts are progressively migrated, not globally rewritten. Dark mode remains future work. Verify with `pnpm verify:design-system` and full regression; device QA at 320/360/400/720dp and font scaling still required.

## Phase 15 — Shared components
FeedbackPanel unifies error, empty, filter-no-match and informational presentation with a typed icon, localized supplied content and real actions. Adopted in ReservationsPanel; SectionHeader adopted in Support. Existing booking cancellation modal, filters, status colors and API calls remain. Additional bespoke screens should migrate progressively rather than duplicate new components. Corrected the form border to meet 3:1 contrast after token check.
