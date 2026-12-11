# Team Detail redesign

## Group A — Parts 1–3
- Compact 120dp cover, actual team crest with fallback, side-by-side identity, verified summary, role-sensitive CTAs, removed redundant quick links.
- Sticky main navigation and default Overview; existing deep links and independent subtabs preserved. Overview uses existing public highlights, verified results, active competitions and published news only.
- Compact squad rows grouped by existing positions, leadership remains separate, all privacy rules and search filters preserved.
- No backend, schema, dependency or native runtime changes. No sample data is shown as real data.

Group B: matches, competitions, stats and media. Group C: about, performance and final integration.

## Group B — Parts 4–7
- Compact match cards retain actual score, opponent logo, local dates and result colors; five existing match selectors now open in one bottom sheet with inline options.
- Competition cards include bounded verified match record and standings navigation when applicable; no fabricated points/rank. Existing public endpoint does not include complete team-specific standings aggregates.
- Stats use existing verified all-time totals, three-column metrics, win/draw/loss distribution, goals comparison and goals per game. No SVG/native dependency added.
- Media uses crest header, compact action row, post detail/comments/share and existing gallery. Likes/bookmarks/counts are not invented; public highlight response does not provide them.
