# ITF is the catch-up path; per-item sync handles everyday work

## Status

Accepted. Revised 2026-12-01 for the server import that applies every writable table (lambda `ItfFullSync`). N set to 20 from the TT-7909 measurements of 2026-12-03. Revised 2026-12-18: the ITF carries the whole queue or nothing, and the app is blocked during a catch-up run.

## Context

Offline work reaches the cloud in two ways. Desktop sends an **ITF**: one zip of offline changes and new takes, which the server imports and answers with a report of changes made online. Web (ADR 0016) replays Orbit's saved remote queue one operation at a time and drains **Upload Pending** takes one at a time. Run as two separate systems, they map ids twice (client-side `linkLocalOnlyMediafile` repeats the server's `offline-id` matching, for mediafiles only), a retried take POST can create a duplicate, web shows no change report, and a large backlog costs about 3 round trips per take plus 1 per edit, all in sequence. The analysis is in the git history of `docs/compare-itf-indexedDbSync.md` (removed once this decision superseded it).

The ITF import used to cover only 10 tables, so the first version of this decision split the queue around it. The server import now applies every writable table the way saving it online would: a numeric id is a server row, any other id is a row made offline and is kept in `OfflineId`; relationships may use either, and a second pass fills in links to rows later in the file. Only attributes in the file are written, `archived: true` deletes, the client's change wins and a newer online change is reported, side effects (invitation email, publishing, recording create rules) run as online, and users take only profile fields.

## Decision

We keep both paths, each for what it does best. The **per-item path** (queue replay plus the Upload Pending drain) handles normal online work and backlogs below **N**: it starts as soon as the connection returns and keeps progress item by item. The ITF is the **catch-up path** on both platforms: when queued edits plus Upload Pending takes reach N, the app sends an ITF instead. N is one shared constant for web and desktop: **20** (`CATCH_UP_THRESHOLD`), chosen from the backlogs TT-7909 measured on both paths, recorded in [sync-measurements.md](../sync-measurements.md). The catch-up decision is made both when the connection comes back and when the app starts online, so a web app reopened in town with a backlog of N or more sends the ITF too. It runs automatically, with progress, a cancel option and the same gate before leaving a project that Upload Pending has (ADR 0017).

When an online session loses its connection, on web or desktop, the ITF is built from the **queued Orbit operations**, so it holds exactly what changed: an add becomes a new row under its offline id, an update or replace sends only the changed attributes and relationships, and a remove becomes `archived: true`. Local-only records the queue doesn't hold, such as Upload Pending takes and their audio, are added to it. Desktop offline mode has no queue and keeps the snapshot export of records changed since the last snapshot. On web the zip is built with jszip behind the same `ipc.zip*` interface `electronExport` uses, sent through `processImportFile`, and ends with the ImportTab change report.

The server resolves offline ids itself, so the client does not split the queue by table or hold back operations that point at records made offline. While an ITF is being decided, built and sent, the remote queue is **held** so nothing in it is also sent per item. The ITF carries the **whole queue or nothing**: if any queued update can't be carried in full, no ITF is built and the whole backlog replays per item. The app is **blocked** from the build until the pull after the import ends, so nothing is edited while the ITF runs. After the import is confirmed, the queued tasks the ITF carried leave the queue, and the Upload Pending takes in the ITF are marked **Cloud-backed**. Until the import is confirmed, the queue and the takes stay as they are. How the hold, the queue rewrite and its crash recovery work is in [offline-sync.md](../offline-sync.md).

**Offline-id** is the one way a local record is matched to its server record. The client's local id goes into the server row's `offline-id`: ITF import does this for every table, and the drain's mediafile POST sends `offlineId` set to the blob key. Mediafile create returns the existing row when that offline-id is already there (TT-7906/TT-7907), the same check ITF import makes. When the data-changes pull brings the row down, `DeleteLocalCopy` removes the local record. This replaces `linkLocalOnlyMediafile` and its second-copy cleanup, and makes a retried POST, or a take sent by the drain and again inside an ITF, safe.

Any ITF of 5 MB or more goes up as a resumable multipart upload: 8 MB parts, with the upload id, key and finished parts saved in IndexedDB for that ITF. A failed upload is resumed, not aborted. It is aborted only when it is 7 days old or a newer ITF replaces it. This removes the 100 MB single-PUT cutoff, which was the main thing the per-item path did better on a flaky link. The client reads each part's `ETag` response header, so the S3 bucket's CORS rule must expose `ETag` (done for the buckets in use).

## Considered Options

- **Hybrid, with a queue-built ITF for a backlog of N or more** (chosen): per-item keeps its quick start and item-by-item progress for everyday work; ITF's few round trips and change report cover the large backlog, and the queue says exactly what changed
- **ITF for all offline work on web** (the compare doc's first recommendation): rejected. For a few items the per-item path sends sooner and keeps its progress item by item
- **ITF from records changed since the snapshot, widened to all tables**: rejected. A snapshot diff can't send deletes, and it sends whole records, so unchanged fields would overwrite newer online changes now that the client wins
- **Client-side queue split with held-back operations** (this ADR's first version): superseded. It replayed operations on tables outside the ITF first, then the ITF, then the operations that pointed at a record made offline, once the pull had brought down its id. Not needed once the server resolves offline ids in every table
- **Per-item only, moving desktop onto the queue**: rejected. It would need server conflict reporting for every create and update, a batch endpoint, parallel uploads and client id mapping for every record type
- **Extending `linkLocalOnlyMediafile` to other record types**: rejected. It is a second copy of the server's offline-id mechanism, and it would grow with every record type created offline

## Consequences

- **Desktop fix (TT-7905):** an online Electron start no longer drops queued edits. Orbit's `skip()` dropped the oldest queued edit on every start, and when an ITF was due the rest replayed on top of it. Now a dropped network with a non-empty queue sets `needItfSync`, as a manual switch to offline does, and the queue is held from the disconnect. At the reconnect or the next online start a backlog of N or more goes in an ITF, and the tasks it carried leave the queue once it is confirmed; a smaller backlog clears the flag and replays per item
- The client depends on the server import from `ItfFullSync` (deployed on dev and QA). It must reach production before a client that builds the ITF from the queue
- The server's offline-id check on mediafile create must be deployed before the client stops linking with `linkLocalOnlyMediafile`
- Conflicts are always settled client-wins. ITF reports each newer online change it overwrote; the per-item path does not, so a small backlog still has no change report
- Both paths now apply the same create rules to a new take, so each gets the next version number on the server
- The client sends its own passage state changes; the server no longer adds an "Imported" one
- N is settled at 20: the TT-7909 measurements found the paths even around 15 items and the ITF ahead above that ([Recommended N](../compare-itf-indexedDbSync.md#recommended-n))
- 2026-12-18 revision: the earlier design carried part of the queue and let the user keep editing, which needed held-back tasks, deferred tasks and a pull barrier. Each review round found another interleaving in them. A blocked app and an all-or-nothing ITF remove them; the cost is a wait during the run, and a backlog with one task the ITF can't carry goes per item however large
- Still open: end-to-end testing of the queue-built ITF follows once the client changes are in. The offline-id change, the desktop fix, resumable multipart and ITF on reconnect do not wait
