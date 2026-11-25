# ITF is the catch-up path; per-item sync handles everyday work

## Status

Accepted.

## Context

Offline work reaches the cloud in two ways. Desktop sends an **ITF**: one zip of the records changed and the takes recorded since the last snapshot, which the server imports and answers with a report of changes made online. Web (ADR 0016) replays Orbit's saved remote queue one operation at a time and drains **Upload Pending** takes one at a time. Run as two separate systems, they map ids twice (client-side `linkLocalOnlyMediafile` repeats the server's `offline-id` matching, for mediafiles only), a retried take POST can create a duplicate, web shows no change report, and a large backlog costs about 3 round trips per take plus 1 per edit, all in sequence. The analysis is in [compare-itf-indexedDbSync.md](../compare-itf-indexedDbSync.md).

## Decision

We keep both paths, each for what it does best. The **per-item path** (queue replay plus the Upload Pending drain) handles normal online work and small backlogs: it starts as soon as the connection returns and keeps progress item by item. The ITF is the **catch-up path** on both platforms: when queued edits plus Upload Pending takes reach **N**, the app sends an ITF instead. N is one shared constant for web and desktop, chosen from measured backlogs of 5, 50 and 500 takes plus edits, recorded in the compare doc. ITF runs automatically when the connection comes back, not only at the next start, with progress, a cancel option and the same gate before leaving a project that Upload Pending has (ADR 0017).

**Offline-id** is the one way a local record is matched to its server record. The client's local id goes into the server row's `offline-id`: ITF import already does this, and the drain's mediafile POST sends `offlineId` set to the blob key. Mediafile create returns the existing row when that offline-id is already there, the same check ITF import makes. When the data-changes pull brings the row down, `DeleteLocalCopy` removes the local record. This replaces `linkLocalOnlyMediafile` and its second-copy cleanup, and makes a retried POST, or a take sent by the drain and again inside an ITF, safe.

ITF import covers only 10 tables; the queue covers every table. So web catch-up replays the queue in three steps. First, operations on tables outside the ITF that don't point at a local-only record. Second, the ITF, through `processImportFile`; queued operations on the ITF's tables travel inside it. Third, the **held-back operations** (those that do point at a local-only record), after `forceDataChanges` and the data-changes pull have brought down the new ids. An operation still unresolved after that stays queued and is logged; it is never dropped. Upload Pending takes go inside the ITF, and their blobs are marked **Cloud-backed** only after the import succeeds. A web ITF covers only projects with local changes, is built with jszip behind the same `ipc.zip*` interface `electronExport` uses, and ends with the ImportTab change report.

Any ITF of 5 MB or more goes up as a resumable multipart upload: 8 MB parts, with the upload id, key and finished parts saved in IndexedDB for that ITF. A failed upload is resumed, not aborted. It is aborted only when it is 7 days old or a newer ITF replaces it. This removes the 100 MB single-PUT cutoff, which was the main thing the per-item path did better on a flaky link.

## Considered Options

- **Hybrid, with ITF for a backlog of N or more** (chosen): per-item keeps its quick start and item-by-item progress for everyday work; ITF's few round trips and change report cover the large backlog
- **ITF for all offline work on web** (the compare doc's first recommendation): rejected. ITF carries only 10 tables, and for a few items the per-item path sends sooner and keeps its progress item by item
- **Per-item only, moving desktop onto the queue**: rejected. It would need server conflict reporting for every create and update, a batch endpoint, parallel uploads and client id mapping for every record type
- **Extending `linkLocalOnlyMediafile` to other record types**: rejected. It is a second copy of the server's offline-id mechanism, and it would grow with every record type created offline

## Consequences

- **Desktop fix (TT-7905):** an online Electron start no longer skips the remote queue. Orbit's `skip()` dropped the oldest queued edit on every start, and when an ITF was due the rest replayed on top of it. Now a dropped network with a non-empty queue sets `needItfSync`, as a manual switch to offline does. At startup the whole queue is cleared only when the ITF being sent already holds those edits; otherwise it is kept and replayed. Clearing it avoids duplicates on top of the ITF, at a cost: queued edits to tables outside the ITF are dropped in that case, until desktop uses the same three-step replay as web
- The server's offline-id check on mediafile create must be deployed before the client stops linking with `linkLocalOnlyMediafile`
- Both paths let the offline edit overwrite a newer cloud change. Only ITF reports it, so a small web backlog still has no change report
- ITF gives new vernacular takes the next version number on the server; the per-item POST does not, so two people recording the same passage offline can still clash on that path
- Web catch-up waits on the N measurements. The offline-id change, the desktop fix, resumable multipart and ITF on reconnect do not
- A web ITF covers fewer projects than a desktop one, which covers every Offline Available project
