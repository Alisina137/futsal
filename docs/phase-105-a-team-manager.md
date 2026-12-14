# Phase 105 A — Team Manager stable rendering
- Preserve the same-session selected team's verified display on route blur/focus and routine refresh. Live ownership verification, fresh roster and overview still gate writes; revocation/failure clears the affected content. Exact token and team identity key the workspace.
- Prefetch operations and growth data and keep their component state mounted across Overview, About Team (Players, Competitions, Matches, Program), Media, Statistics and Settings. Hidden workspaces render no interactive descendants or modals; back handlers are active only when visible. Parent mutation version propagates to siblings.
- Preserve same-team roster filters and draft handling, attention rows and operational summaries; restore Android scroll per tab. Independent live access checks continue. Never persist private workspace results. 
- Group A scope is Team Manager dashboard. Separate routed details and other roles are later groups. Native Android validation remains separate.

- Distinct component identity keys prevent React from remounting either nested workspace. The permission gate uses exact ownership proof, selected resource and refresh version; the overview does not show false subscription warnings while a valid license is being rechecked. Discovery retains confirmed empty results, not only nonempty lists.

- Media retains up to four exact filter/sort/subtab windows in component memory, including empty results. Tab switches reuse the confirmed current version without another request; refresh and mutations revalidate the displayed window, with pagination requesting only new pages on the current version. No private data is persisted to disk. 
