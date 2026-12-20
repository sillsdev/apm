# Offline sync

How work done without a connection reaches the cloud, on web and desktop. Read this before reviewing or changing anything in the Upload Pending modules.

The decisions and their reasons are in the ADRs; this page describes how the code carries them out and which rules it depends on:

- [ADR 0016](adr/0016-local-media-blobs-retained-after-cloud.md): Local Media Blobs, Upload Pending and Cloud-backed, durability.
- [ADR 0017](adr/0017-web-local-media-project-switch-and-download.md): leaving a project with Upload Pending, eviction, Offline Available download.

_Filled in by the offline-sync PRs that follow (TT-7904)._

Terms (**Local Media Blob**, **Upload Pending**, **Cloud-backed**, **Offline Available**) are defined in [CONTEXT.md](../CONTEXT.md).

## Three kinds of offline session

|     | Web, connection lost | Desktop, connection lost | Desktop offline mode (manual switch) |
| --- | -------------------- | ------------------------ | ------------------------------------ |

## Choosing the path

## Per-item path

## Catch-up path (ITF)

## Matching local records to cloud records: offline-id

## Leaving a project and logging out (web)

| Exit | Gated |
| ---- | ----- |

## The rules the code depends on, and where they don't hold yet

These are the guarantees a change must keep. The gaps are known and tracked for TT-7904; check this list before reporting one as new. [offline-sync-rules.md](offline-sync-rules.md) sorts the rules into correctness and optimization.

| Rule                                                                 | How it is kept                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Known gaps                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The previous project's Cloud-backed blobs are evicted after a switch | `useEvictLocalMediaOnProjectSwitch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Misses a switch made through the home screen (`project` passes through `''`)                                                                                                                                                                                                               |

## Where the code is

| Concern                        | Files (under `web/src`)                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload Pending                 | `utils/localMediaBlobStore.ts`                                                                                                                                                                                                                                                                                                                                         |
| Leave gate, eviction, download | `utils/evictLocalMediaBlobs.ts`, `utils/useEvictLocalMediaOnProjectSwitch.ts`, `components/WebOfflinePrepAlert.tsx`, `ProjectDownloadAlert.tsx`                                                                                                                                                                                                                        |
