# CLAUDE.md

Project-wide guidance for AI assistants (Claude Code, Cursor, etc.).

---

## Localization

@docs/ai/localization.md

## Code review

When reviewing changes to `web/` or `electron/`, read CODING_STANDARDS.md first,
apply every rule to every hunk, and cite the rule's heading for each finding.

When a change touches offline sync (the remote queue, the ITF, Upload Pending,
Local Media Blobs or offline-id), read [docs/offline-sync.md](docs/offline-sync.md)
first. It says how the per-item and catch-up paths work, the rules the code
depends on, and the gaps already known; don't report a known gap as new.
