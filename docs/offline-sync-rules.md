# Offline sync rules: correctness and optimization

A companion to [offline-sync.md](offline-sync.md). It sorts the rules that page lists, and the mechanisms behind them, into two kinds:

- **Correctness.** If the rule is broken, user data is lost, duplicated or overwritten by an older value.
- **Optimization.** If the rule is broken, the cost is time, bandwidth, storage or a click. Another rule already keeps the data safe.

For reviewers: a finding against a Correctness rule is a blocker. A finding against an Optimization rule is not, unless it shows lost or duplicated data; then it belongs under a Correctness rule and this page is wrong.

## Conflict policy

Every rule below assumes this policy (Greg, 2026-12-19).

- **The team keeps users apart.** It gives each section and passage to one user. While a user edits a section or passage offline, nobody online changes it.
- **The last edit to reach the server wins.** If two edits to the same field still meet, the server keeps the one it receives last. An offline edit becomes the last edit when it syncs, even if it was made before the online one.
- **The app sends; it does not settle conflicts.** It sends every edit in the order it was made, and never compares dates, merges or drops an edit to settle a conflict.
- **The server copy is never newer.** Because of the first point, the server has no change newer than the device's for a record the user edited offline. So the app doesn't guard offline edits against the server's copy of those records, whether it comes in a reply to the app's own request or in a pull.

A finding that depends on someone online editing what an offline user is editing breaks the policy, not a rule below. Don't report it.

## Correctness

| #   | Rule                                                                         | Mechanism                                                                                                                                                                                                                                                                                                                                                                           | If broken                                                              |
| --- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |

## Optimization

| #   | Rule                                                  | Mechanism                                                                          | If broken                                   |
| --- | ----------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------- |

## Known gaps, by rule

| Rule | Gap                                                                                                                                                                                                                                                | Status                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
