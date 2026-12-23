# remain.md analysis: PR grouping, dependencies, and user impact

Source: `remain.md` (generated 2026-12-23, 32 issues). Evidence scripts referenced below live in
`../wt/evidence/TT-xxxx/`. Open PRs taken into account: #956 (TT-7843), #957 (TT-6936 cleanup),
#959 (WavTo16PCM), #921 (plan slug).

**Likelihood** = how likely a real user is to hit the problem (the field reality: desktop use,
flaky networks, BOLD/storying teams).
**Confidence** = how sure we are of that assessment: High = reproduced and/or cause traced in
code; Medium = QA-reproduced only, or a thorough failed attempt; Low = no repro and no diagnosis.

## Proposed PRs, in priority order

Each PR is one lane of related issues. Within a tree, fix in the arrow order: an issue earlier in
the tree changes the code the later ones must be fixed in.

### PR-1 — Recording file overwrite (data loss) — TT-8015

```
lambda PR (GetNewFileNameAsync: unique name even with source media)   ← needed
   └─► apm client PR (passageDefaultFilename: fallback for blank "" reference)
          └─ coordinate with PR #921 (same file flagged in its review: slug ?? '' fallback)
```

Highest priority: recordings silently replace each other and the original is lost; already
happened with real data on dev. The server fix is the real one; the client fix alone cannot close
it. Before the server change, check why shared resources reuse file names (the issue says so).

### PR-2 — Burrito notes: export collision + import drops note audio — TT-7191

Standalone. Two fixes, one PR: (a) export: a movement note and its first section's note get the
same file name, one overwrites the other; (b) import: only the audioTranslation burrito is read,
never x-notes, so every note recording is lost on import. Verified 2026-12-10 with cause.
Evidence: 32 scripts.

### PR-3 — Desktop Go Offline cancel hangs — TT-6727 → TT-6912

```
PR #956 (open: moves downDone handlers into useGoOfflineStages, fixes a cancel race)
   └─► TT-6727 (doingDone guard set on outside-click close, never reset → flow stuck, cloud button gone)
          └─► TT-6912 (second cancel ignored, "Canceling..." modal locks the app until restart)
```

Both verified with cause identified; both are in the handlers PR #956 relocates, so land this
after #956 (or rebase it onto #956's branch) to avoid fixing the same code twice.
Evidence: TT-6727 (19 scripts), TT-6912 (7 scripts).

### PR-4 — Record step: save/record button state — TT-7665 → TT-7915, TT-7991 + TT-7989

```
PR #959 (open: touches WSAudioPlayer/useWaveSurfer — rebase after it merges)
   └─► TT-7665 (save w/o network: desktop Save stays enabled → duplicate files; web error flashes)
          └─► TT-7915 (record during playback → Play button stuck on Pause, audio unplayable)
   TT-7991 (disable Undo while recording)  ┐ same mechanism, do together
   TT-7989 (disable Back while recording)  ┘ (Greg has already chosen "disable" for both)
```

One PR (or two: 7665+7915 state machine; 7991+7989 disable-while-recording). Recording is the
app's core activity, and the duplicate-file half of TT-7665 was just re-verified by QA on 4.7.4.

### PR-5 — General Resource chunking (Internalize) — after PR #957

```
PR #957 (open: rewrites buildSelectSectionRows + ProjectResourceConfigure)
   └─► TT-6935 (verify first: #957's PASSAGE-type filter should already drop Book/AltBook/Movement
        rows — confirmed in code that those refs map to non-PASSAGE types. If #957 lands, retest
        before writing any code.)
          └─► TT-8001 reopen = TT-8031 (edit + add/unselect passages → saved Start/Stop shown
               against the wrong rows; same segment→row mapping the TT-8001 fix touched)
                 └─► TT-8022 (Create button enabled with unused segments — decide warn vs block
                      before coding; it changes the same grid's enable logic)
```

Do not start this lane until #957 is resolved: every issue in it lives in the files #957 rewrites,
and my #957 review flags filter changes that interact directly with TT-6935/TT-8001.
Evidence: TT-6935 (11 scripts), TT-8001 (7 scripts); TT-8031/TT-8022 none yet (new).

### PR-6 — Getting Started: Work Offline button missing — TT-7738

Standalone, small, verified with cause (Welcome.tsx computes hasOfflineProjects once on mount,
before the local DB restore finishes). High visibility: users think their data is gone.
Evidence: 6 scripts.

### PR-7 — Storying: Compare/Peer Review show no resources — TT-7893

Standalone, small, verified with cause (SelectMyResource lists only Scripture/Bible Story
categories; passage/section resources default to no category). Decide: include uncategorized, or
default-categorize on create. Evidence: 7 scripts.

### PR-8 — Mark Verses: missing "playing" toast — TT-7969

Standalone, small. The original bug is fixed; the reopen is only the missing toast when clicking
the waveform during playback. Needs a localized string (XLIFF → updater). Evidence: 5 scripts.

### PR-9 — BOLD Transcriptions tab state — TT-7526

Standalone. Remaining from the verified check: State column says "Ready to Transcribe" (and
"0 of 2 passages") when careful transcription is complete, and ELAN export only considers the
vernacular transcription. Evidence: 13 scripts.

### PR-10 — Careful Speech: playback past boundary after Split+Undo — TT-7436

Standalone; segment/region playback logic, adjacent to the files #959 touches → sequence after
#959. Verified (overshoot ~0.16 s, smaller than reported but real). Evidence: 9 scripts.

### PR-11 — PBT merged verse labels: shorthand refs — TT-7997

Standalone, small, cause known (mergeVerseLabels parser vs Mark Verses parser; reuse the latter).
Evidence: 7 scripts.

### PR-12 — Publishing without/after Bible ID — TT-8018 + TT-8002 (decision first)

Same policy question from two sides: TT-8018 (Propagate All doesn't publish passages when the team
has no Bible ID/Name) and TT-8002 (deleting the Bible Name keeps passages marked published). Ask
the PO what the intended rule is (block publishing without Bible ID? revoke on delete? just
display?), then one PR. Evidence: TT-8002 (10 scripts); TT-8018 none.

### PR-13 — S3 upload error UX — TT-7507 (partial)

The VPN workaround itself needs a product/server decision (an API-relay fallback for blocked S3
PUTs). What is actionable now and cheap: stop showing the raw S3 XML error (it includes the AWS
access key id) and show a localized message. Evidence: 4 scripts.

### PR-14 — Login via Back button → Auth0 403 — TT-6334

Verified, but the root cause is re-submitting a stale Auth0 page; likely the best we can do
client-side is catch the callback failure and restart the login cleanly. Low priority.
Evidence: 2 scripts.

## Diagnose first (no PR until understood)

- **TT-8032** (web, Bold, Offline Available round-trip → error page; afterwards: repeated download
  dialog, missing prompt recording, missing discussion, duplicated speaker) — new QA report with
  video, no repro attempt yet. Potential offline data loss → diagnose right after PR-1/PR-2 work
  starts; its "download dialog appears repeatedly" after-effect may overlap PR-3's area.
- **TT-8012** (Bugsnag AxiosError at /access/null, offline-only user, 1 user / 2 events) — likely
  a missing guard on a network call for offline-only users; diagnose with low effort, maybe fold
  into TT-8032's investigation.

## Blocked on information / not reproducible (park, don't staff)

Per our process these get a comment of tests performed and move to Ready for Testing, or wait for
the named prerequisite:

| Issue | Blocked on |
|---|---|
| TT-7894 | Reporters' actual workflow config (transcribe-step artifact type, PBT languages, newer vernacular version). Thorough attempt failed. |
| TT-7740 | The actual Psalm Book 4 PTF (121 MB; Drive link needs sign-in). A different PTF imports fine. |
| TT-7670 | Data of the legacy team "My September" (another user's). New teams don't reproduce. |
| TT-7682 | Not reproduced (24-section flat sheet navigates fine). Maybe window-size/data specific — ask QA for exact conditions. |
| TT-6600 | Not reproduced on develop; may already be fixed. |
| TT-6335 | Main problem not reproduced. Side find worth its own ticket: raw "Syncing changes" JSON (Status 301) instead of the friendly deleted-project message. |
| TT-7399 | Not reproduced up to 160 rows; the reopen was a 504 on a 323-passage sheet → server timeout. Needs the QA spreadsheet and/or a server-side look. |

## Needs a decision, not code (yet)

- **TT-8010** — Greg: intended behaviour for BOLD; propose closing (or hide the Team-settings
  toggles for BOLD teams).
- **TT-8011** — Greg: undecided, user very unlikely to do this. Decide or close.
- **TT-8002** — part of PR-12's policy question.
- **TT-8022** — warn vs block before it enters PR-5.

## Full table

Status = repro status from the latest check. Ev = Playwright evidence folder in `../wt/evidence/`.

| Issue | Summary | Group | Depends on | Status | Ev | Likelihood (real user) | Confidence |
|---|---|---|---|---|---|---|---|
| TT-8015 | Blank-ref recordings overwrite one file; audio lost | PR-1 | lambda PR; coord. #921 | cause traced; seen on dev data | — | **High** — blank refs are normal in BOLD/storying; already hit real dev data; silent | High |
| TT-7191 | Burrito: note export name collision; import drops all note audio | PR-2 | — | verified + cause | ✓ | **Med** — burrito users only, but every notes round-trip loses audio | High |
| TT-6727 | Outside-click on download dialog → Go Offline stuck, restart needed | PR-3 | PR #956 | verified + cause | ✓ | **High** — outside-click is an easy mistake; desktop Go Offline is routine | High |
| TT-6912 | Second download cancel ignored; modal locks app | PR-3 | TT-6727 | verified | ✓ | **Med** — needs cancel twice; likelier on slow networks | High |
| TT-7665 | Offline Save: desktop duplicates files; web error flashes | PR-4 | PR #959 (rebase) | re-verified by QA 4.7.4 | ✓ | **High** — field users save on flaky networks constantly; repeated Save is natural | High |
| TT-7915 | Record during playback → Play stuck on Pause | PR-4 | TT-7665 (same state) | verified | ✓ | **Med** — record-while-playing is a normal flow | High |
| TT-7991 | Undo active while recording; click = vanish, no-op | PR-4 | — (fix: disable) | agreed fix | ✓ | **Low-Med** — minor confusion, no loss | High |
| TT-7989 | Back during recording silently loses take | PR-4 | — (fix: disable) | agreed fix | ✓ | **Med** — silent loss of a take | High |
| TT-6935 | Book/AltBook/Movement rows in chunk dialog → empty rows | PR-5 | PR #957 (may fix it) | verified | ✓ | **Med-High** — any project with publishing rows + general resource | High |
| TT-8001 | (Reopened) edit-chunk grid: remainder = TT-8031/TT-8025 | PR-5 | PR #957 | QA re-test found offshoots | ✓ | **Med** — edit of chunked resource | High |
| TT-8031 | Edit + add passages → Start/Stop on wrong passages | PR-5 | TT-8001 lane | QA video, no attempt yet | — | **Med** — same edit flow; wrong-audio-to-passage risk | Med |
| TT-8022 | Create enabled with unused segments | PR-5 | decision; after TT-8031 | behaviour confirmed | — | **Med** — easy user state; prevention request | High |
| TT-7738 | Work Offline button missing on Getting Started after upgrade | PR-6 | — | verified + cause | ✓ | **High** — every desktop upgrade with offline projects; looks like data loss | High |
| TT-7893 | Storying: Compare/Peer Review list no resources | PR-7 | — | verified + cause | ✓ | **High** for storying teams — feature looks empty | High |
| TT-7969 | Mark Verses: no "playing" toast on waveform click | PR-8 | — (string + updater) | reopened for toast only | ✓ | **Med** — common click; cosmetic feedback gap | High |
| TT-7526 | BOLD Transcriptions tab: wrong State, ELAN disabled | PR-9 | — | partly verified | ✓ | **Med** — visible to every BOLD team on that tab; confusion only | High |
| TT-7436 | Split+Undo → playback overshoots boundary | PR-10 | PR #959 (files) | verified (~0.16 s overshoot) | ✓ | **Low-Med** — specific flow, brief overshoot | High |
| TT-7997 | mergeVerseLabels drops shorthand refs (7:4a-b) | PR-11 | — | cause known | ✓ | **Low-Med** — PBT merge with partial verses; label only | High |
| TT-8018 | Propagate All skips passages w/o Bible ID | PR-12 | PO decision | QA video, no diagnosis | — | **Med** — teams without Bible ID; silent partial publish | Med |
| TT-8002 | Published status survives Bible Name delete | PR-12 | PO decision | behaviour confirmed | ✓ | **Low** — unusual admin action; policy question | Med |
| TT-7507 | VPN blocks S3 PUT; raw XML (AWS key id) shown | PR-13 | product/server decision | not reproducible w/o VPN; simulated | ✓ | **Low** overall, **High** for VPN users; retries already cover blips | Med |
| TT-6334 | Back to stale Auth0 page → 403 error page | PR-14 | — (Auth0 behaviour) | verified | ✓ | **Low** — unusual nav; reload recovers | High |
| TT-8032 | Web Bold offline→online: error page, missing data after | Diagnose | — | QA video, unchecked | — | **Med** (unknown) — full offline session is realistic; data after-effects worrying | Med |
| TT-8012 | AxiosError /access/null (offline-only user) | Diagnose | — | Bugsnag only (1 user) | — | **Low** — 2 events, 1 user in production | Low |
| TT-7894 | PBT recordings not in Consultant Check (field report) | Blocked | reporter config | attempt failed | ✓ | **Unknown** — real field report, config-dependent | Low |
| TT-7740 | Psalm Book 4 PTF import "File not found" | Blocked | the PTF file | attempt failed (other PTF OK) | ✓ | **Unknown** — maybe size-related (121 MB) | Low |
| TT-7670 | Error deleting members of legacy team | Blocked | "My September" data | attempt failed on new team | ✓ | **Low** — data-specific legacy team | Med |
| TT-7682 | Flat layout: Arrow Down stuck, blank areas | Blocked | QA exact conditions | attempt failed | ✓ | **Low** — not reproduced at 24 sections | Med |
| TT-6600 | White screen after offline→online in Internalize | Blocked | — | attempt failed | ✓ | **Low** — likely already fixed | Med |
| TT-6335 | Can't go offline after deleted-team dance | Blocked | — (new ticket for raw 301 error) | attempt failed | ✓ | **Low** — convoluted scenario | Med |
| TT-7399 | Save after deleting all rows (504 at 323 passages) | Blocked | QA sheet / server | attempt failed at ≤160 rows | ✓ | **Low-Med** — only very large sheets; server timeout | Med |
| TT-8010 | Experimental audio features absent in BOLD Record | Decision | — | intended per Greg | — | n/a — close or hide toggles | High |
| TT-8011 | Clause Play enabled while recording LWC | Decision | — | undecided | — | **Low** — per Greg, very unlikely | Med |

## Suggested execution order (one lane per worktree, 5181–5184)

1. **Now:** PR-1 (lambda first), PR-2, PR-6, PR-7 — independent of the open PRs, start in parallel lanes.
2. **After #956 merges:** PR-3. **After #957 resolves:** PR-5 (retest TT-6935 first). **After #959 merges:** PR-4, then PR-10.
3. **Anytime, small:** PR-8, PR-11, PR-13 (error-message half), PR-14.
4. **Meanwhile:** diagnose TT-8032 (+TT-8012); get PO decisions for PR-12, TT-8022, TT-8011, TT-8010; post comments/transition the seven blocked issues.
