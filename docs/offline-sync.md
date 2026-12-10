# Offline sync

How work done without a connection reaches the cloud, on web and desktop. Read this before reviewing or changing anything in `remoteQueueHold`, `itfReconnectRun`, `webCatchUp`, `buildQueueItf`, `queueChanges`, `startupItf`, the Upload Pending modules or `localOnlyMedia`.

The decisions and their reasons are in the ADRs; this page describes how the code carries them out and which rules it depends on:

- [ADR 0016](adr/0016-local-media-blobs-retained-after-cloud.md): Local Media Blobs, Upload Pending and Cloud-backed, durability.
- [ADR 0017](adr/0017-web-local-media-project-switch-and-download.md): leaving a project with Upload Pending, eviction, Offline Available download.
- [ADR 0018](adr/0018-itf-catch-up-hybrid-sync.md): per-item path for everyday work, ITF catch-up path for a backlog of N or more, offline-id.
- [sync-measurements.md](sync-measurements.md): the TT-7909 measurements behind N = 20.

Terms (**ITF**, **Catch-up path**, **Offline-id**, **Local Media Blob**, **Upload Pending**, **Cloud-backed**, **Offline Available**) are defined in [CONTEXT.md](../CONTEXT.md).

## Three kinds of offline session

|                           | Web, connection lost                                                                                        | Desktop, connection lost                                                               | Desktop offline mode (manual switch)                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Edits                     | Orbit memory and backup, plus one task each in the remote queue                                             | Same                                                                                   | Memory and backup only: no remote, so no queue                 |
| Queue saved in            | IndexedDB bucket `transcriber-<user>-bucket`, key `remote-requests`                                         | Same                                                                                   | n/a                                                            |
| New takes                 | Upload Pending blob, plus a **local-only** mediafile record (id = blob key, `audioUrl = local-media:<key>`) | Pending Uploads row (localStorage plus the file in the media folder); nothing in Orbit | Media folder, picked up by the snapshot ITF                    |
| Flag                      | None: every reconnect and online start asks                                                                 | `needItfSync`, set at the disconnect when the queue is not empty                       | `needItfSync` + `needSnapshotItf`                              |
| Reaches the cloud through | Per-item, or the queue-built ITF for a backlog of N or more                                                 | Same, for the edits; takes go through Pending Uploads retry                            | Snapshot ITF of records changed since `snapshotDate`, any size |

A web app closed while offline and reopened online is the same case as a reconnect: the saved queue and the Upload Pending blobs are the backlog.

## Choosing the path

**Backlog** = queued remote tasks + local-only takes whose blob is on the device (`catchUpBacklog`, `localTakeCount`). A backlog of **N** (`CATCH_UP_THRESHOLD` = 20) or more takes the catch-up path; below N, the per-item path.

The choice is made:

- **On reconnect**: useCheckOnline's offline→online edge calls `startItfOnReconnect`. Web asks the registered runner every time (`webCatchUp.checkDue`). Desktop starts a run only when `needItfSync` is set; `desktopItfDue` then sends the snapshot ITF when the queue is empty, the queue-built ITF for N or more, and otherwise clears the flag and replays per item.
- **At an online start** (Sources): before the remote sends anything, `mayRunStartupItf` holds the queue and `sendStartupItfs` decides (`webStartupItfSteps` / `startupItfSteps`). Desktop can send both a queue ITF and a snapshot ITF; the queue goes first, since its edits were made first.

There is only ever one run (`itfReconnectRun`, `trackItfRun` for the startup ITFs). It shows in one status panel with a Cancel button that works until the server starts applying. Leaving a project waits for it (`guardLeave`).

## Per-item path

**Queue replay.** Orbit's remote queue sends one task at a time. A failure goes to the strategy error handlers (`orbitStrategyErrors`), which wait for a reconnect or set a retry timer; neither retries while the queue is held.

**Local-only records stay out of the queue.** Sources' `remote-update` strategy passes each transform through `splitLocalOnlyOps`. A change to a local-only take, or a link to one from another record, is not sent: it is held on the take's Upload Pending row (`uploadPendingHeldOps`) and replayed once the take is on the server. A record created with such a link (a prompt's section resource) waits as a whole, so the server never gets it without its take.

**Upload Pending drain.** It is started by the browser `online` event, opening a project, the end of each DataChanges sync, the service worker's Background Sync, the leave gate's "Upload all" and the Pending Uploads dialog's Retry. It sends the current project's takes oldest first (`drainUploadPending`) and:

- gets a result per take (`UploadPendingResult`: `done`, `notReady`, `transient`, `permanent`; `nextUpload` hands the HTTP status to `cb` as a field) and goes on past `notReady` and `permanent` takes;
- stops at a `transient` failure (no response, 401, 408, 429, 5xx, or any status not listed as permanent), on the assumption that the network is down again;
- parks a `permanent` refusal (400, 403, 404, 409, 410, 413, 415, 422) as `parkedStatus` on the blob's request. The background drain skips parked takes; the Pending Uploads dialog shows the refusal, and its Retry (or the leave gate's Upload all) sends the take again, which re-saves the blob and clears the park;
- stops before the next take while a reconnect run is deciding or sending (`isItfReconnectBusy`), so no take goes both per item and in an ITF;
- skips a take already in flight in this tab (in-memory claims);
- takes this project's Web Lock: the background drain gives up if another tab holds it (`withProjectDrainLock`), while Upload all and dialog Retry wait for it (`waitForProjectDrainLock`).

The background drain answers the service worker `drained` when only parked or not-ready takes are left, so Background Sync stops retrying: a parked take needs the user, and a not-ready one waits on the remote queue, whose sync ends by requesting a drain.

For each take: POST the mediafile with `offlineId` = blob key (the server returns the row it already has for that offline-id), PUT the audio to S3 and note the row it reached (`audioSentTo`), pull, replay the held changes, then replace the local-only record with the server one and mark the blob Cloud-backed (`completePendingUploadRetry`). If a step after the PUT fails, the take stays Upload Pending (`notReady`) and the next attempt, getting the same row back, skips the PUT. A take whose passage or source media is not on the server yet (`resolvePendingRecordForServer` returns undefined) is `notReady`: the drain goes on and a later pass retries it.

## Catch-up path (ITF)

1. **Hold.** `runOnce` holds the remote queue before its first await (`holdRemoteQueue`). Desktop also holds from the disconnect until the reconnect edge once an ITF is due (`holdRemoteQueueUntilReconnect`); the online start holds until it has decided. A hold sets `autoProcess = false`, and every retry path checks `isRemoteQueueHeld` before calling `retry()`. Several holders can hold at once; the queue resumes when the last one releases.
2. **Build** (`buildQueueItf`, `queueChanges`). Each queued operation becomes ITF rows: an add is a new row under its local id, an update or replace sends only the attributes and relationships it changed, a remove becomes `archived: true`. Web adds its local-only takes and their audio. The ITF lists the ids of the tasks it carried **in full** (`taskIds`). A task it can only carry in part (for example an update that replaces a hasMany link on an existing record, or `replaceRelatedRecords`) is left off that list.
3. **Upload.** The archive is kept in IndexedDB, so a retry of an unchanged backlog sends the same file. A file of 5 MB or more goes up as a resumable multipart upload (8 MB parts, progress kept in IndexedDB, aborted after 7 days or when a newer ITF replaces it). `processImportFile` sends it; the server (`ItfFullSync`) applies it. After `applying` starts, Cancel is ignored.
4. **Confirmed.** `markItfImported` removes the carried tasks from the queue and keeps every other task in order (`clearQueuedEditsSentByItf`). Orbit can't remove a task from the middle of its queue, so the queue is rewritten. A `remote-requests-itf-rewrite` record is saved first, and `recoverItfQueueRewrite` finishes the rewrite at the next start if the app closes part-way. On web, `settleImport` then pulls, marks the ITF's takes Cloud-backed (under the server ids the pulled rows carry) and shows the change report. Then the hold is released, the remaining tasks replay per item, and the app pulls again.
5. **Cancelled or failed.** `needItfSync` stays set (desktop), the hold is released and the queue replays per item now, so later edits are not stuck behind it. An edit replayed here may also be in the next ITF; the server's handling of it as a second update is the accepted trade-off.

## Matching local records to cloud records: offline-id

Every record made offline keeps its local id until the cloud row is pulled in. The ITF sends that id as the row's `offline-id`, for every table. The drain's mediafile POST and desktop's Pending Uploads POST send it too, and mediafile create returns the existing row for an offline-id it already has. When the pull brings the row down, `DeleteLocalCopy` removes the local copy, or the local record takes over the pulled copy (`adoptServerCopy`, schema v14).

Creates of other record types sent **per item** through the remote queue (sections, passages, comments …) carry no offline-id, so the server can't spot a second copy of them. That is why each queued task must reach the server exactly once: either per item or in an ITF, never both.

## Leaving a project and logging out (web)

`UploadPendingLeaveProvider` is the one gate. It asks the user to upload the project's Upload Pending takes before switching or logging out, and on a confirmed discard it deletes them (ADR 0017). It also waits for a running ITF. It remembers the last opened project in localStorage, because going home clears `project` before the next card is clicked.

| Exit                                                    | Gated          |
| ------------------------------------------------------- | -------------- |
| Project card (`TeamContext.loadProject`)                | Yes            |
| User menu Logout / Clear and logout, Paratext "log out" | Yes (web only) |
| Deep link or reload into another project                | After the fact |
| Session expired, error page, delete account, Access     | No             |

## The rules the code depends on, and where they don't hold yet

These are the guarantees a change must keep. The gaps are known and tracked for TT-7904; check this list before reporting one as new.

| Rule                                                                 | How it is kept                                                                                                                                                                                            | Known gaps                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A queued task reaches the server once                                | Hold before any await; retry paths check the hold; carried tasks leave the queue only after the import is confirmed                                                                                       | A hold doesn't stop a replay already running (Orbit's `_settleEach` ignores `autoProcess`), and web takes no hold at the disconnect, so a retry timer that fires before the reconnect edge can be mid-replay when the ITF is built                                                         |
| A later edit is never overwritten by an earlier one                  | Tasks are kept in order                                                                                                                                                                                   | A task carried only in part stays in the queue and replays after the ITF has applied a later edit to the same record                                                                                                                                                                       |
| One take, one server mediafile                                       | Offline-id on every POST; in-memory claims (a second attempt at a take in flight shares its key); per-project Web Lock, waited for by Upload all and dialog Retry; `audioSentTo` skips the PUT on a retry | A second attempt that joins an in-flight take (a re-Save of the same recording identity) PUTs its own bytes to the same row while the device keeps the first attempt's blob; `audioSentTo` is a relaxed write, so a crash right after the PUT can still repeat it once                     |
| Upload Pending is never silently dropped                             | Strict-durability writes; the leave gate                                                                                                                                                                  | Starting a new recording clears the previous offline take's blob before the new one is saved; the discard paths leave a kept server row                                                                                                                                                    |
| The drain gets past a take that can't go yet                         | Per-take result; `notReady` and `permanent` takes are passed; permanent refusals are parked until the user retries                                                                                        | A failure that repeats but isn't classed permanent (a status outside the list, a server error on one take, a follow-up that always throws for one take) still stops or recurs on every drain; a `notReady` take is retried only when a drain runs again (sync end, `online`, project open) |
| One tab owns a user's queue                                          | —                                                                                                                                                                                                         | Not enforced: all tabs of a user share `remote-requests` and the rewrite record                                                                                                                                                                                                            |
| Desktop offline mode sends every edit                                | Snapshot ITF                                                                                                                                                                                              | A hard delete (sheet `removeRecord`) isn't in the snapshot                                                                                                                                                                                                                                 |
| The previous project's Cloud-backed blobs are evicted after a switch | `useEvictLocalMediaOnProjectSwitch`                                                                                                                                                                       | Misses a switch made through the home screen (`project` passes through `''`)                                                                                                                                                                                                               |

## Where the code is

| Concern                        | Files (under `web/src`)                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Remote queue, hold, rewrite    | `Sources.tsx`, `utils/remoteQueueHold.ts`, `utils/orbitStrategyErrors.ts`, `crud/orbitReset.ts`                                                                                                                                                                                                                                |
| Path choice and runs           | `utils/catchUpThreshold.ts`, `utils/needItfSync.ts`, `utils/itfReconnectRun.ts`, `utils/webCatchUp.ts`, `context/ItfReconnectContext.tsx`, `store/importexport/startupItf.ts`                                                                                                                                                  |
| Building and sending the ITF   | `store/importexport/exportReconnectItf.ts`, `buildQueueItf.ts`, `queueChanges.ts`, `electronExport.tsx` (snapshot), `multipartUpload.ts`                                                                                                                                                                                       |
| Local-only takes, offline-id   | `crud/localOnlyMedia.ts`, `crud/offlineIdCopy.ts`, `store/upload/uploadPendingHeldOps.ts`, `hoc/processDataChanges.ts`                                                                                                                                                                                                         |
| Upload Pending                 | `store/upload/` (`webUploadPending`, `uploadPendingBlobs`, `uploadPendingClaims`, `uploadPendingResult`, `drainUploadPending`, `completePendingUploadRetry`), `crud/useUploadPendingRetry.ts`, `crud/useUploadPendingBlobUpload.ts`, `utils/localMediaBlobStore.ts`; the service worker is `web/public/upload-pending-sync.js` |
| Leave gate, eviction, download | `context/UploadPendingLeaveContext.tsx`, `utils/evictLocalMediaBlobs.ts`, `utils/useEvictLocalMediaOnProjectSwitch.ts`, `components/WebOfflinePrepAlert.tsx`, `ProjectDownloadAlert.tsx`                                                                                                                                       |
