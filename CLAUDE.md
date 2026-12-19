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
Then read [docs/offline-sync-rules.md](docs/offline-sync-rules.md) and tag
each finding with the rule it breaks (C1–C11, O1–O8). A Correctness finding
is a blocker. An Optimization finding is not, unless it shows lost or
duplicated data; then tag it with the Correctness rule it breaks instead.
