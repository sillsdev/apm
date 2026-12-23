# Handoff: working the remain.md plan

State as of 2026-12-23. Plan: [remain-analysis.md](remain-analysis.md). Issue list: [../remain.md](../remain.md).

## The task

For each issue in the plan, in its priority order:

1. Write a Playwright script that shows the user-facing problem, unless `../wt/evidence/TT-xxxx/` already has one.
2. Fix the issue as `CLAUDE.local.md` describes.

Leave any issue that is assigned to someone other than greg_trihus alone for now.

**Not approved yet:** pushing, opening PRs, moving issues to Code Review, and posting Jira comments. Lanes commit only to their local `TT-xxxx` branches.

## Skipped: assigned to someone else

| Issue | Assignee | Note |
|---|---|---|
| TT-8015 | joseph | PR-1. Also needs a server-side change in the lambda repo. |
| TT-7915 | joseph | Part of PR-4. |
| TT-6935, TT-8001 | noel_chou | PR-5 lane, gated on Noel's open PR #957. |
| TT-8031, TT-8022 | (none) | Left alone: they come from the TT-8001 retest and live in #957's files. |
| TT-8018, TT-8002 | sara_hentzel | PR-12, which needs a decision first. |

## Waiting on PR #959 (WavTo16PCM, still open)

TT-7665, TT-7991, TT-7989 (PR-4) and TT-7436 (PR-10) touch `WSAudioPlayer.tsx` / `useWaveSurfer.tsx`. Start them after #959 merges. PR-3's prerequisite, #956, has merged, and #921 has too.

## Lane status

Four lanes ran in parallel, one worktree each. All four stopped part-way when the session ended. **Nothing is committed.** No dev servers or Electron processes are still running.

| Lane | Port / CDP / account | Issue | Jira now | Worktree | Where it stopped |
|---|---|---|---|---|---|
| A | 5181 / 9223 / user 1 | TT-6727 → TT-6912 (one PR, branch TT-6727) | both In Progress, greg | `../wt/TT-6727`, clean | Was porting the Electron repro to Linux: `evidence/TT-6727/launch.sh`, `elogout.cjs`, `electron-develop.log`. The develop baseline hasn't been confirmed on Linux yet. The 2026-12-10 Windows repro is in `repro-log-2026-12-10-win.txt`. |
| B | 5182 / 9224 / user 2 | TT-7191 | In Progress, greg | `../wt/TT-7191`, **uncommitted** | Export half: unit test plus fix in `web/src/burrito/useBurritoAudio.ts`, where `refCount` moved from per-section to per-book so a movement note and its first section's note no longer share a file name. The jest run and the Playwright run haven't been checked yet. The import half (reading x-notes) hasn't been started. Linux repro work is in `evidence/TT-7191/lnx-develop/`. |
| C | 5183 / 9225 / user 3 | TT-7738, then TT-7893, TT-7969 | TT-7738 In Progress; 7893 untouched; 7969 already greg's (Reopened) | `../wt/TT-7738`, **uncommitted** `web/src/routes/Welcome.test.tsx` (new, red test, no fix yet) | The Electron repro setup timed out waiting for `#teamonline`, and `r48-TT-7738` doesn't exist yet (`evidence/TT-7738/run.log`). |
| D | 5184 / – / user 2 | TT-8032 (diagnose, with TT-8012), then TT-7997, TT-7507 (error message only), TT-6334 | TT-8032 In Progress; the rest untouched | `../wt/TT-8032`, clean | New repro at `evidence/TT-8032/repro.cjs`. Run 2 (`run2/`) captured an exception screenshot after turning on Offline Available (`02-exception.png`), then timed out at step 4 (record the prompt). The cause hasn't been diagnosed yet. |

## How to resume

- **Restart a lane:** give a fresh agent `../wt/evidence/pw/linux/lane-brief.md`, the lane's row above, and its plan section, and tell it to continue from "Where it stopped". The brief has the per-issue steps (Jira check/start, repro on develop, TDD fix, verify, commit, no push) and the Linux equivalents of the Windows tooling.
- **Before restarting Lane B or C:** run `git status` and `git diff` in its worktree.
- **When a lane finishes:** review its commits, then ask Greg before pushing or opening a PR. On a PR, move the issue to Code Review and mark the PR as a draft, per `CLAUDE.local.md`.

## Linux notes (this machine)

- **Tooling:** `wt-add.bat` and `wt-remove.bat` don't run here. Use `../wt/evidence/pw/linux/wt-add.sh <branch>` and `wt-remove.sh <branch> [force]`. They symlink `node_modules` to the main repo; `rm -r` on a symlink removes only the link. Never run `npm install` in a worktree that has symlinked `node_modules`, because it would rewrite the main repo's install. `.git/info/exclude` ignores the links, `web/vite.wt.config.ts` and `web/.vite-wt/`.
- **Node:** the mise shim works only inside the repo or a worktree. Run `node` and `npx` from there.
- **Playwright and Electron:** `../wt/evidence/pw/apm.cjs` now runs on Linux and Windows; set `PORT` and `WT` before using it. Linux Chromium is in the default Playwright cache. Electron runs on `DISPLAY=:0` with `env -u ELECTRON_RUN_AS_NODE` (see `evidence/TT-6912/launch.sh`). The older evidence scripts still have Windows paths.
- **Localization:** the updater can't run here (Windows .exe; no XSLT 2.0 processor). Reuse existing strings: `playingInProgress` for TT-7969, `uploadFailed`/`uploadFailStatus` for TT-7507. A new string means finishing that issue on Windows.
- **`gh`** isn't installed. Read public PR data with `curl https://api.github.com/repos/sillsdev/apm/pulls/<n>`.

## Code reviews from the same session

`code-review-pr959-wav16pcm.md`, `code-review-pr957-TT-6936.md`, `code-review-pr956-TT-7843.md` and `code-review-pr921-plan-slug.md` are in the repo root, uncommitted. #956 and #921 have since merged. The worktrees `../wt/review-pr*` are detached checkouts with no `node_modules` links, so a plain `git worktree remove` is safe for them.
