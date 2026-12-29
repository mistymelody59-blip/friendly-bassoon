# DiffLens conventions
- One tool per file (`lowercase.js`), wrapped in an IIFE with `'use strict'`.
- Register tabs with `DiffLensTools.register(id, title, element)` and add the id to `MODES` in `tools.js`.
- Use color tokens from `theme.css` (`--accent`, `--panel`, ...), not new hex values in UI styles.
- Prefix CSS classes per tool (`ide-`, `d-`, `ad-`).
- Storage keys start with `difflens-`; wrap storage access in try/catch.
- Escape user text before using `innerHTML`.
