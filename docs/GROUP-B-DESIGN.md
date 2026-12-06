# Group B — Design system and structure

## Phase 14 — Design foundations
Preserve approved blue/white identity, logo and semantic booking colors. Improve shared caption/body readability, muted contrast, form control contrast, restrained elevation, button wrapping and reusable spacing/layout metrics. Existing screens using Button/Card/TextField/AppText inherit the changes. Custom layouts are progressively migrated, not globally rewritten. Dark mode remains future work. Verify with `pnpm verify:design-system` and full regression; device QA at 320/360/400/720dp and font scaling still required.

## Phase 15 — Shared components
FeedbackPanel unifies error, empty, filter-no-match and informational presentation with a typed icon, localized supplied content and real actions. Adopted in ReservationsPanel; SectionHeader adopted in Support. Existing booking cancellation modal, filters, status colors and API calls remain. Additional bespoke screens should migrate progressively rather than duplicate new components. Corrected the form border to meet 3:1 contrast after token check.

## Phase 16 — Responsive layout
Shared Screen owns all four safe edges; embedded owner screens inherit the owner shell's single safe-area boundary. Adaptive horizontal gutters (12/16/24dp) keep small and large devices readable; scrollable content retains a 720dp max width. Drawer height accounts for both insets. Booking cancellation and time picker content scroll within bounded modal surfaces, with date/time modal bottom clearance. Calendar loading skeleton columns avoid overflowing the narrow viewport. No native configuration changes. Test rotation, keyboard, 320dp, navigation gestures and three-button Android mode physically before acceptance.

## Phase 17 — Global navigation
Preserve five public destinations and hidden bottom tabs, physical-left hamburger, physical-right profile and role gates. Fix incorrect Home highlight on My Reserves and settings; active nested public tabs can return to their root. Public navigation scrolls and keeps selected destination visible, allows two-line text without forced shrink, and scopes unread badges by token. Close hamburger on route or account changes; preserve all menu routes and role dashboards. Owner tabs use shared touch size; dashboard shows existing skeleton instead of a plain loading message. No regrouping of approved role destinations without further device/UX review.

## Phase 18 — Accessibility and localization
Localized screen reader labels for date controls and time steppers, language-aware text and input fonts, RTL button content, secure password hiding on blur, and touch-target improvements. Reduce Motion stops animated skeleton pulsing; progress remains announced. Preserve approved Gregorian MVP date/time fields and 12-hour AM/PM internal contract; date picker now uses locale week-start order. Existing timetable Solar Hijri behavior remains. Locale hydration is race-safe and storage failures do not crash navigation. Validate Android TalkBack, large font settings and all three languages on actual hardware; source checks are not accessibility certification.

## Group B acceptance checklist
Run `pnpm verify`, EAS preview update only after group CI passes, then test Home/venues, My Reserves including cancel, profile/password, owner calendar, team/referee dashboards, English/Dari/Pashto switching, 320–400dp and tablet layouts, landscape, gesture/three-button navigation, large text and TalkBack. No backend schema or native dependency changes. Remaining UI-specific styling migration and dark mode are separate work; no complete pixel audit claimed.
