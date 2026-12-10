# Sync path measurements (TT-7909)

Measurements against the revised design in [ADR 0018](adr/0018-itf-catch-up-hybrid-sync.md) (ITF built from the queued Orbit operations, server import `ItfFullSync` on `api-dev`), taken on 2026-12-03 on TT-7913 `f8a31cf3`, to choose N (`CATCH_UP_THRESHOLD` in [catchUpThreshold.ts](../web/src/utils/catchUpThreshold.ts)). **Decided: N stays 20** (see [Recommended N](#recommended-n)).

## What was measured

**Scenario.** A fresh scripture project with 10 sections of one passage each. During an online session the network drops; the backlog is made while it is down; the harness waits until the app has noticed the drop (`connected` goes false, as in any real offline session); the network comes back. The clock starts when the network is restored and stops when the device has nothing left to send (empty remote queue, no Upload Pending or Pending Uploads takes, no ITF running) **and** the server confirms it: every take is there exactly once and every edit has its final value.

**Backlog.** 5, 50 and 500 takes, each with 2 queued edits: 15, 150 and 1,500 items in N's units (queued edits + pending takes).

- **Takes.** 1 s, 16 kHz, 16-bit mono WAV of white noise, **32,044 bytes**, fresh noise for every take, so the ITF zip can't shrink it (real takes are compressed audio, which zip can't shrink either). Small, so 500 takes stay feasible; audio crosses the link once on either path. Spread round robin over the 10 passages.
- **Edits.** Per take, two renames made the way the app makes them (`UpdateAttribute` through `memory.update`, so they land in Orbit's remote queue): a passage title and a section name, alternating, round robin over the plan.

**How the backlog is made.** By the app's own code. The renderer is served by the web Vite dev server (desktop too, through `VITE_DEV_SERVER_URL`, which the unpackaged build honours), so `import('/src/…')` in the page returns the running app's own module instances. Each take goes through the real `nextUpload` thunk with the network down. On web that saves an Upload Pending Local Media Blob, and the harness adds the local-only mediafile record exactly as `useOfflnMediafileCreate.createMedia` does. On desktop `nextUpload` adds a Pending Uploads row and, like the app, nothing goes into Orbit.

**The paths.** After the network is back the app does everything itself; the harness only decides which path the reconnect takes.

|         | Per-item                                                                                                  | Queue-built ITF                                                                                                                                                                                                                                            |
| ------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web     | The reconnect runner's `checkDue` says no: the queue replays and the Upload Pending drain sends the takes | `checkDue` says yes: the runner builds the ITF from the queue plus the local-only takes (`buildQueueItf`), uploads it (`processImportFile`, multipart ≥ 5 MB), and after the import is confirmed clears the queue, pulls, and marks the takes Cloud-backed |
| Desktop | `needItfSync` cleared: the reconnect replays the queue                                                    | `needItfSync` set (TT-7905 sets it at the drop): the TT-7911 runner sends the queue-built ITF                                                                                                                                                              |

On desktop the takes are in the Pending Uploads list, not in Orbit, so on both desktop paths they are sent the way desktop sends them: the Pending Uploads dialog's **Retry all**, pressed when the network is back (again after the drop). The desktop ITF therefore carries only the edits.

**Forcing a path, test-only.** So both paths can be timed at every size, the harness rewrites the dev server's copy of `catchUpThreshold.ts` on its way to the page (Playwright `route`), so that `isCatchUpBacklog` answers what `globalThis.__tt7909ForcePath` says. Nothing in `web/src` changes; with the global unset, the app's own N applies. Every result records the reconnect runner's status changes, which confirms the forced path ran.

**Network conditions** (Chrome DevTools Protocol, `Network.emulateNetworkConditions`, on the app page only):

- **normal:** no throttling (this machine's ordinary connection to `api-dev`).
- **highRtt:** 300 ms added latency per request, 1.6 Mbps down, 750 kbps up (between DevTools' "Fast 3G" and "Slow 4G").
- **drop:** unthrottled, and the connection goes offline once for 15 s partway through: per-item when half the takes are sent, ITF when it reaches `uploading` or `applying`. What happens after that is the app's own doing (on web the next reconnect edge runs the runner again).

**Confirmed on the server.** After each run the harness lists the plan's mediafiles (`filter[plan-id]`) and counts each take's `original-file` (0 = lost, 2+ = duplicated, with each copy's id, offline-id and creation time), reads back every renamed passage and section, and downloads the audio of the first three takes from S3 to check the bytes arrived, not only the rows.

**Machine.** 13th Gen Intel Core i7-1355U (12 threads), 32 GB, Windows 11; app from the Vite dev server (unminified) on localhost:5183; Chrome 158 (headless) for web, Electron 43 from `npm run build` for desktop; server `api-dev.audioprojectmanager.org`.

## Results

One run per cell, on TT-7913 at `f8a31cf3`, 2026-12-03 (raw rows: [sync-measurements.jsonl](../tests/perf/results/sync-measurements.jsonl)). **Total** is network restored → nothing left on the device and the server confirms every take and edit. **Edits on server** is network restored → the last replayed edit answered (per-item) or the import confirmed (ITF). Every run below lost nothing, every rename arrived, and the three takes downloaded back from S3 in each run were whole (32,044 bytes).

| Platform | Backlog (takes + edits) | Network | Per-item total s | ITF total s | Per-item edits on server s | ITF confirmed s | Duplicates       |
| -------- | ----------------------- | ------- | ---------------- | ----------- | -------------------------- | --------------- | ---------------- |
| web      | 5 + 10                  | normal  | 9.3              | 14.6        | 4.2                        | 9.4             | –                |
| web      | 5 + 10                  | highRtt | 16.8             | 10.0        | 6.7                        | 9.0             | –                |
| web      | 5 + 10                  | drop    | 23.4             | 20.8        | 3.5                        | 20.2            | –                |
| web      | 50 + 100                | normal  | 71.2             | 71.8        | 27.9                       | 33.5            | –                |
| web      | 50 + 100                | highRtt | 179.1            | 94.3        | 44.4                       | 93.0            | –                |
| web      | 50 + 100                | drop    | 164.4            | 178.1       | 35.0                       | 115.3           | –                |
| desktop  | 5 + 10                  | normal  | 38.9             | 34.4        | 25.9                       | 17.4            | –                |
| desktop  | 5 + 10                  | highRtt | 53.5             | 61.0        | 33.6                       | 17.2            | –                |
| desktop  | 5 + 10                  | drop    | 58.6             | 59.8        | 31.4                       | 17.9            | per-item: 1 take |
| desktop  | 50 + 100                | normal  | 187.6            | 125.9       | 82.7                       | 17.0            | –                |
| desktop  | 50 + 100                | highRtt | 213.3            | 169.1       | 80.6                       | 17.3            | –                |
| desktop  | 50 + 100                | drop    | 218.9            | 168.9       | 96.2                       | 38.2            | per-item: 1 take |

How to read it:

- **Web ITF totals include the drain race** (finding 1): in most web ITF runs the Upload Pending drain also sent the takes one by one, before, during and after the ITF, and the run ended when the drain did. "ITF confirmed" is when the import that already held every take and edit was confirmed, which is what the ITF path would take without the race.
- **Desktop totals are mostly the takes**, which both desktop paths send the same way (Retry all, one at a time; the harness presses it again if nothing moves for 30 s, which adds up to 30 s in some cells). The edits are where the paths differ: the queue-built ITF had them on the server 17 s after reconnect whatever the backlog, of which 9–11 s is the wait for the app's reconnect edge; per-item took 26–34 s for 10 edits and 81–96 s for 100.
- **500 takes** (1,500 items) was run once, web, normal network, on the earlier base `4ff6515a` and not repeated on `f8a31cf3`: per-item 1,972 s (33 min); the ITF failed in its multipart upload and fell back to per-item, 1,397 s (finding 2). The 170-take ITF on `f8a31cf3` (5.4 MB) failed the same way, so 500 wasn't repeated: it would measure the fallback, not the ITF.
- **Run counts.** Each cell ran once on `f8a31cf3`. The same matrix ran once on `4ff6515a` the day before with the same per-item ordering (web per-item 5/normal 8.7 s, 50/normal 75.3 s; web ITF confirmed 4.5 s and 15.7 s), which gives a feel for the run-to-run spread: a few seconds at 15 items, ±20% at 150.

## Recommended N

**Decision: N = 20** (`CATCH_UP_THRESHOLD`, queued edits + local-only takes ≥ 20 sends the queue-built ITF), for web and desktop alike, on reconnect and at an online start (a web app reopened in town included). The catch-up path relies on findings 1 and 2 being fixed.

- **Around 15 items the paths are even.** Web, normal network, 5 takes + 10 edits: per-item finished in 9.3 s, the ITF was confirmed at 9.4 s. The ITF's fixed cost is about 9 s on web (build, upload, server import, pull) and, on desktop, about 7 s plus the reconnect edge.
- **Per item, the ITF is cheaper.** From 15 to 150 items on web, per-item cost about 0.46 s per item on a normal network and 1.2 s at high RTT; the ITF about 0.18 s and 0.62 s (at 750 kbps the audio upload is most of it). The lines cross at roughly 15 items on a normal network and below 15 at high RTT. Desktop edits show the same thing more sharply: the ITF was flat at about 17 s, per-item 26 s at 15 items and 83 s at 150.
- **At 150 items the ITF is clearly ahead**: web 33.5 s against 71.2 s (normal) and 93 s against 179 s (high RTT); desktop edits 17 s against 81–96 s.
- **20 rather than 15** leaves a session of a few takes, where the two are even within the noise, on the path that starts at once, shows progress take by take, raises no change-report dialog, and doesn't depend on the multipart upload. Above 20 every extra item costs per-item about 0.3 s more on a normal link and 0.6 s more at high RTT. I don't recommend going higher: by 50 items the per-item path is already about twice as slow.

Conditions:

1. **Fix the drain race (finding 1) first.** Done (`5d11225a`).
2. **Fix multipart on dev/prod (finding 2) before relying on catch-up for large backlogs.** Done: the bucket's CORS rule now exposes `ETag`.
3. **Measure again after those fixes** (`PERF_SIZES=10,20,30` to place N more exactly, `PERF_RUNS=3` for spread).

## Found while measuring

Status as of 2026-12-09 is in each finding's first line. Numbers refer to the table above unless marked as from the earlier run on `4ff6515a`.

1. **Web: the Upload Pending drain races the catch-up ITF, so takes are sent twice.** _Fixed in `5d11225a`: the drain waits while a reconnect run is deciding or sending, and checks again before each take._ The browser's `online` event starts the drain at once; the runner's `checkDue` only runs at useCheckOnline's reconnect edge, 0.5–10 s later. The drain checks `isItfRunning` only at the start of a pass, and `drainUploadPending` loops over its list without checking again, so once it has started it sends every take, including the ones the ITF carries and, after the import, the ones `settleUploadPendingFromItf` already marked Cloud-backed. Example (web, 50 takes, normal): the ITF was confirmed at 33.5 s, then the drain went on POSTing all 50 takes and uploading their audio a second time, so the run ended at 71.8 s. The server's offline-id check kept the rows single (no duplicates), but the audio crosses the link twice and the ITF path loses most of its lead. The drain should wait for the catch-up decision on reconnect, and stop between takes while an ITF runs.
2. **Web: every ITF of 5 MB or more failed in its multipart upload and fell back to per-item.** _Fixed: the S3 bucket's CORS rule now exposes `ETag`._ 500 takes (16 MB, on `4ff6515a`): the multipart upload started (`POST /api/s3Files`, two part PUTs to S3) and the ITF failed 13.8 s after reconnect; the runner replayed the 1,000 edits one by one and the drain sent the 500 takes, 1,397 s in all against 1,972 s for per-item. Reproduced on `f8a31cf3` with 170 takes (5.4 MB): `uploading` at 10.9 s, `failed` at 12.8 s, after one part PUT, then per-item, 421 s in all. No HTTP request failed (no 4xx/5xx in either run), which fits `multipartApi` failing on purpose when it can't read a part's `ETag` header: the dev bucket's CORS rule allows `GET, PUT, DELETE` from any origin, but a preflight shows no `Expose-Headers`, so the browser likely hides `ETag`. Not confirmed in the client; worth checking the bucket's CORS `ExposeHeaders` first. Every web ITF of 5 MB or more fails this way: about 160 of these tiny takes, and only a handful of real takes. The ITF runs in the table are all under 5 MB.
3. **Desktop: a dropped connection during Retry all makes a duplicate take.** _Fixed in `c18a18b1`: desktop Pending Uploads rows now send an offline-id._ Every desktop per-item run with the drop made one: 5 and 50 takes, on `f8a31cf3` and again on `4ff6515a` (4 of 4 runs). Each time one take is there twice, two rows 15–60 s apart (e.g. 48464 and 48465), neither with an `offline-id`. The first POST succeeded, the S3 PUT failed with the network, the failed-upload cleanup couldn't delete the row while offline, and the next attempt made a second row. Desktop's Pending Uploads POST doesn't send an offline-id, so the server can't catch it. This is on both desktop paths, since the ITF doesn't carry desktop takes.
4. **Each ITF logs one unhandled rejection per sent task.** _Fixed in `33e10726`: removed tasks' promises are handled first._ `clearQueuedEditsSentByItf` calls `queue.clear()`, which rejects the promise of every task it removes ("Processing cancelled via `TaskQueue#clear`"), and nothing catches them: about 100 per 50-take ITF. Bugsnag stops after 10 events per session, so a catch-up also hides any real error after it.
5. **The change report shows after most ITFs** _(open, server side)_, listing passages the client never touched ("State: Ready to Transcribe → undefined"): the known server-side conflict-report issue, ignored here. It is a modal dialog, so it stays over the app until closed.

## Caveats

- **One run per cell** (see Results for the spread seen between bases). The 15-item cells differ by a few seconds, which is within that spread.
- **The clock includes the app noticing the reconnect** (useCheckOnline's AmIOnline poll, every 5 s while the queue is not empty), which starts the replay on both web paths and the ITF on desktop. On web the drain starts at once from the browser's `online` event. That is real behaviour, a fixed few seconds per reconnect, not a cost per item.
- **Desktop takes are sent by pressing Retry all**, as a user would; the harness presses it again when nothing moves for 30 s. That makes desktop totals noisy by up to 30 s; compare desktop paths on "edits on server".
- **Audio is small**: 32 KB per take. Real takes are hundreds of KB, which adds the same transfer to both paths but makes multipart (≥ 5 MB) start at far fewer takes.
- **Throttling is on the app page only** (CDP), so the server-side import runs at datacenter speed in every condition, as it would in real use.
- **Dev server and dev build**: `api-dev` is shared, the client is unminified; compare paths, not absolute times.
- **The path is forced**, so cells below N show what the ITF would cost there, and cells above N what per-item would cost; the product picks one by N.
- **Not measured:** sizes between 15 and 150, other edit types (comments, discussions, deletes, records created offline), several projects at once, desktop offline mode (snapshot ITF), and production builds. 500 takes was measured only on the earlier base and only on web, normal network.

## Rerunning

The harness is in [tests/perf](../tests/perf), outside the default `npm run test:e2e` (whose `testDir` is `tests/e2e`). Each run makes its own team, named `TT-7909 web <stamp>` or `TT-7909 desktop <stamp>`, with a fresh project per measurement, and deletes the team in `afterAll`, also after a failure.

```powershell
# 1. The web dev server (both specs load the app from it)
cd web; npx vite --port 5183 --strictPort
# 2. Desktop only: build dist-electron/main.js
npm run build
# 3. Run (defaults: PERF_SIZES=5,50  PERF_CONDITIONS=normal,highRtt,drop  PERF_RUNS=1)
$env:PERF_SIZES='5,50'; npm run test:perf -- web-sync
$env:PERF_SIZES='5,50'; npm run test:perf -- desktop-sync
# Optional: PERF_PATHS=perItem,itf  PERF_RUNS=3  PERF_EDITS_PER_TAKE=2  PERF_TIMEOUT_MIN=30  PERF_WEB_URL=http://localhost:5183
# Each measurement forces its path (tests/perf/syncHarness.ts installPathOverride); N in web/src is not used.
# 4. Results: one JSON line per measurement in tests/perf/results/sync-measurements.jsonl
npx tsx tests/perf/summarize.ts
# If a run was killed before its cleanup: delete every "TT-7909 " team
npm run test:perf -- cleanup
```

Credentials come from `VITE_TEST_EMAIL1` / `VITE_TEST_PW1` in `web/.env*.local`, loaded with dotenv inside the test process, as in `tests/e2e`. Desktop needs `npm run build` only when `electron/` changed.
