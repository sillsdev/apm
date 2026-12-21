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

| #   | Rule                                                                     | Mechanism                                                                                                                                                                                                                                                                                                               | If broken                                                  |
| --- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| C4  | One take, one server mediafile                                           | `offlineId` on every mediafile POST (the drain, desktop Pending Uploads); the server returns the row it already has                                                                                                                                                                                                     | Duplicate takes                                            |
| C5  | A retried Save reuses its take                                           | `findUploadPendingKeyForIdentity` (identity and size); each Save has its own version in the file name (`usePassageAudioSave`). This is a heuristic: it is the one place two recordings could be taken for one                                                                                                           | A duplicate take, or a new recording sent under an old key |
| C6  | Upload Pending is dropped only when proven sent or discarded by the user | Strict-durability writes; the leave gate; a new recording drops the passage's earlier takes only once it is stored; `settleUploadPending` drops only blobs of the same identity and size, and none on a Retry; a drop re-reads the blob in the delete's transaction                                                     | A recording lost                                           |
| C7  | A local-only take's edits and links reach the server after the take      | `splitLocalOnlyOps` keeps them out of the queue; `holdUploadPendingOps` stores them on the take's row; `replayUploadPendingHeldOps` sends them once the take is on the server                                                                                                                                           | A link to a record the server lacks; a lost rename         |
| C8  | Held edits are replayed by one path at a time                            | The per-project Web Lock (`withProjectDrainLock`, `waitForProjectDrainLock`) keeps a second tab out; in one tab, `replayUploadPendingHeldOps` runs one replay per take at a time, since the data-changes pull and the drain both call it. The replay reads, sends, then clears, so two at once send a held create twice | Duplicate section resources                                |
| C9  | Project resources are never Upload Pending                               | `listUploadPendingEntries` leaves them out; the wizard reports the failure                                                                                                                                                                                                                                              | A mediafile nothing points to                              |
| C10 | Desktop offline-mode sheet deletes are sent                              | `offlineDeletes`, carried by the snapshot ITF as `archived: true` rows                                                                                                                                                                                                                                                  | A deleted row comes back                                   |

## Optimization

| #   | Rule                                                  | Mechanism                                                                        | If broken                                   |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| O2  | A take in flight in this tab is not started again     | `uploadPendingClaims`                                                            | Audio sent twice to the same row (C4 holds) |
| O3  | A finished PUT is not repeated                        | `audioSentTo`, a relaxed write                                                   | Audio sent twice                            |
| O4  | The drain gets past a take that can't go yet          | `UploadPendingResult`; `parkedStatus`; transient or permanent by HTTP status     | Retries wasted, or a Retry click needed     |
| O5  | The drain starts by itself                            | `online` event, project open, sync end, Background Sync and its `drained` answer | Takes wait for the next trigger             |
| O7  | Cloud-backed blobs are evicted after a project switch | `useEvictLocalMediaOnProjectSwitch`                                              | Storage used                                |

The audio half of the Web Lock and of the drain's stop during a run is also an optimization: C4 keeps the rows single if a take is sent twice. Both stay under Correctness because of C8.

## Known gaps, by rule

From the table in [offline-sync.md](offline-sync.md).

| Rule | Gap                                                                                                                                          | Status |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| C5   | A second attempt that joins an in-flight take PUTs its own bytes to the same row, while the device keeps the first attempt's blob            | Known  |
| C6   | The leave gate's discard leaves a kept server row; a dropped take's local-only mediafile stays in Orbit                                      | Known  |
| C8   | Where Web Locks is missing (Safari before 15.4) nothing keeps a second tab out                                                               | Known  |
| C10  | Only the sheet records its deletes; other `removeRecord` callers in desktop offline mode delete only locally                                 | Known  |
| O3   | `audioSentTo` is a relaxed write, so a crash right after the PUT can repeat it once                                                          | Known  |
| O4   | A failure that repeats but isn't classed permanent stops or recurs on every drain; a `notReady` take is retried only when a drain runs again | Known  |
| O7   | Eviction misses a switch made through the home screen                                                                                        | Known  |
