# Jira Todo List

_Generated: 2026-12-23 12:44_

- [ ] **[TT-7894](https://jira.sil.org/browse/TT-7894)** - PBT not in consultant check [Open]

  **Description:**
  *(I haven’t tried to duplicate this yet) The Nigerian guys have a transcribe step between Phrase BT and Consultant check, and it makes the Phrase BT recordings not appear in Consultant Check.*

  **Latest Comment:**
  **greg_trihus** (2026-12-11): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a throwaway team/project with workflow Internalize > Record > Phrase Back Translate (English) > Transcribe (artifact type Phrase Back Translation, English) > Consultant Check > ... Uploaded a single vernacular version on passage 1.1, recorded PBT audio for both segments, and opened Consultant Check (PBT shown, baseline). Then transcribed and submitted both PBT segments in the Transcribe step (status Ready to Sync), marked Internalize/Record/PBT/Transcribe complete, and opened the passage from the plan so it landed on Consultant Check. Result: the Phrase Back Translation tab still listed both PBT recordings (2/2 segments complete) with their transcriptions and play buttons; nothing disappeared after the Transcribe step. Conclusion: not reproduced with a Transcribe-of-PBT step between Phrase BT and Consultant Check and a single vernacular version. If the reporters' transcribe step is configured differently (e.g. vernacular artifact type, multiple PBT languages, or a newer vernacular version uploaded after the PBT), that setup may still need checking. Label applied: attempt-failed.

---

- [ ] **[TT-7191](https://jira.sil.org/browse/TT-7191)** - Burrito Export: Missing Note Recordings and Incorrect Folder Placement [Next]

  **Description:**
  In the James project, note recordings are available for the following rows:
  
  Book
  Alt Book
  Movement 1
  Section 1
  Chapter 1
  Passage Note S1
  Movement 2
  Section 2
  Chapter 2
  Passage Note S2
  
  Total note recordings: 10
   !image-2026-04-01-18-16-45-582.png|thumbnail! 
  
  After exporting the project, the note folders are structured as follows:
  Section 1 Folder: Contains recordings for:
  Alt Book
  Section 1
  Chapter 1
  Passage Note S1
  Section 2
  Chapter 2
  Movement 2
   !image-2026-04-01-18-20-07-383.png|thumbnail! 
  
  Section 2 Folder: Contains:
  Passage Note S2
   !image-2026-04-01-18-21-22-175.png|thumbnail! 
  
  *Problems:*
  *1) Missing Recordings:*
  Only 8 recordings are exported instead of 10.
  Missing Note recordings:
  Book
  Movement 1
  
  *2) Incorrect Folder Placement:*
  Recordings for Section 2, Chapter 2, Movement 2 are incorrectly placed inside the Section 1 folder instead of their respective Section 2 folder.

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (electron, dev backend). Steps: created a Luke project with a Book, Alt Book, two Movements, two Sections (each with a section note, CHNUM row + chapter note, a scripture passage and a passage note) - 10 note recordings total. In Desktop, set the team's Scripture Burrito contents to Audio, Text, Notes and APM Data (USX), ran Create Burrito, then imported that burrito folder (Import Audio Project > Scripture Burrito) into the same team. Export: the notes burrito now has Book and Alt Book notes at the book root and the Section 2 / Chapter 2 / Movement 2 notes in the 002 folder, but it holds only 9 of the 10 recordings - the Movement 1 note and the Section 1 note both get the name ...LUK-1_1-4f1v1.wav in 001, so one overwrites the other. Import: the new project rebuilds all note rows (Book, Alt Book, Movements, Sections, Chapters, Passage notes) from the APM Data burrito, but none of the 10 note rows has a recording. Only the 2 scripture passage recordings were imported (the import reads only the audioTranslation burrito, not x-notes). Conclusion: the reopened problem (note audio missing after Burrito import) still reproduces, and export still drops one note when a movement and its first section share a reference. Label: verified.

---

- [ ] **[TT-8032](https://jira.sil.org/browse/TT-8032)** - Web, Error occurs when switching project from Offline to Online. [Open]

  **Description:**
  *Steps to reproduce:*
  1) Web: Add a Bold Team and create a project with the required setup.
  
  2) Select the Offline Available option for the project. Also, switch the Chrome browser to offline mode.
  
  3) Perform the following activities while offline:
  Record and save the prompt.
  Record vernacular and Careful speech.
  Record careful speech and LWC translation.
  Type transcriptions for careful speech and LWC.
  
  4) Unselect the Offline Available option for the project and switch the Chrome browser back to online mode.
  *Problem:*
  After completing the above steps, the following error page is displayed.
   !image-2026-12-23-18-44-19-373.png|thumbnail! 
  
  
  *Video:*
   [^23.12.2026_ErrorPageofflineAvailable.mp4] 
  
  
  *Note:*
  I also observed the following issues after the error page appeared:
  The download dialog appears repeatedly.
  The prompt record is missing.
  The discussion is missing.
  The speaker name is duplicated

---

- [ ] **[TT-6600](https://jira.sil.org/browse/TT-6600)** - Workflow step navigation fails after Internet Re-connection. [Open]

  **Description:**
  *Steps to reproduce:*
  1) Goto the Internalize workflow step.
  
  ***Make Offline in the Network tab.***
  
  2) Open the Find Resource dialog.
  3) Close the Find Resource dialog.
  4) Goto the Sections & Passages tab.
  
  ***Make Online in the Network tab.***
  
  5) Goto the Internalize workflow step.
  *Problem:*
  The white screen displays.
  The workflow steps does not appear.
  I am unable to navigate other pages.
   !image-2025-06-30-19-04-00-473.png|thumbnail! 
  
  *Workaround:*
  To fix this, the user needs to reload the page
  
  *Video:*
   [^30.06.2025_FlakyInternetwithFindResourceDialog.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps performed: created a throwaway project with one section and passages, opened the Internalize workflow step, set the browser offline, opened the Research (Find Resource) dialog, closed it, went back to the Sections and Passages (plan) view, set the browser back online, then opened the Internalize step again. While offline the dialog showed loading placeholders and the console logged failed dynamic module imports, but nothing crashed. After reconnecting, the Internalize step loaded normally with the full workflow step bar and Research/Add buttons; clicking another step (Record) worked and showed the usual step-not-complete prompt. No white screen and no reload was needed. Conclusion: the reported white screen / broken navigation did not reproduce. Label applied: attempt-failed.

---

- [ ] **[TT-7507](https://jira.sil.org/browse/TT-7507)** - When using a VPN the s3 puts fail [Open]

  **Description:**
  Can we work around this somehow?

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). No real VPN was used (none available, and system network settings were not changed); instead the browser's S3 PUT was intercepted with Playwright to simulate what a VPN/proxy can do. In a throwaway project I uploaded a short WAV from the Audio tab: (1) unmodified, (2) every S3 PUT reset at the connection, (3) the Content-Type header stripped before it reached S3, (4) the first two PUTs reset and the third allowed through. Results: (1) upload succeeded. (4) the app retried and succeeded on the 3rd attempt with "1 of 1 files uploaded successfully". (2) and (3) the app made 5 PUT attempts with backoff, then deleted the orphaned mediafile row and showed an error, so nothing was silently lost, but the upload did fail and there is no fallback route (e.g. uploading through the API) when the direct S3 PUT is blocked. Side note: in case (3) the error shown to the user is the raw S3 XML (SignatureDoesNotMatch, including the AWS access key id) rather than a localized message. Conclusion: the reported VPN failure could not be reproduced because the prerequisite (a VPN that breaks S3 PUTs) was not available; the simulated failures are handled with retries and a visible error, but the workaround the issue asks for does not exist yet. Label: attempt-failed.

---

- [ ] **[TT-7740](https://jira.sil.org/browse/TT-7740)** - Error importing Psalm Book 4 ptf file [Open]

  **Description:**
  * Download the Psalm Book 4 test file (below)
   * Import Audio Project, upload it
  
  ->  Get error message
  h5. "If this error occurred while syncing offline changes, please close the app immediately and reopen. If the error persists, contact support. If you continue to use the app, you will lose offline changes. Error: File not found"
  
  [https://drive.google.com/file/d/1wB-PBRuT8t6W9C7pN6oKT_wVW0Da-Ncc/view?usp=drive_link]
  !image-2026-10-01-17-03-19-546.png!

  **Latest Comment:**
  **greg_trihus** (2026-12-11): Automated reproduction check against develop @98f6390d (web, dev backend). The Psalm Book 4 PTF could not be obtained: the Google Drive link requires a signed-in Google account, and no copy is attached to this issue, so the exact steps could not be completed with that file. As a substitute, on web I logged in, created a throwaway team, clicked Import Audio Project, chose "Create a new project in APM from an external source (.ptf)", selected the team, and uploaded a different PTF (James, ~10 MB, 105 files). The import completed with no error message; the James project appeared in the team with 7 sections. The "File not found" sync-error message did not appear. Conclusion: not reproduced, but the issue may be specific to the Psalm Book 4 file (121 MB). Label applied: attempt-failed. Please attach the PTF (or share it publicly) to allow a retest with the actual file.

---

- [ ] **[TT-7670](https://jira.sil.org/browse/TT-7670)** - Error page appears when deleting existing Team Members [Open]

  **Description:**
  *Note:*
  The error is reproducible only with the existing team "My September".
  I created a new team today and followed the same steps and scenario. However, the error page did not appear in the newly created team.
  ------------------------------------------------------
  
  *Steps to Reproduce*
  For a newly created team:
  1) Create a new team and complete the project setup.
  2) Add more than three users to the team.
  3) Open the Members dialog.
  4) Delete the other members.
  No error message appears.
  
  For the existing team "My September":
  5) Open the Members dialog.
  6) Delete the other members.
  *Problem*
  When deleting members from the existing "My September" team, the following error page appears.
  
  *Video:*
   [^02.09.2026_MemberDeleteErrorPage.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps performed: as a test admin, created a new team (r48-TT-7670), invited two other test accounts (team role Member), had both log in so the invitations were accepted (Members showed 3), and created an audio project in the team. Then opened the Members dialog and deleted both other members one at a time (Delete, then Yes on the confirmation). Result: both deletions succeeded with no error page; the app deleted the organization membership, invitation and group membership records for each user, with no HTTP errors and no console errors beyond unrelated avatar 404s. After a reload the team showed Members (1). The report says the error only occurs with the existing team "My September". That team belongs to another user, so the check did not touch it and could not test its data. Conclusion: not reproduced on a newly created team (this matches the note in the issue). Label applied: attempt-failed.

---

- [ ] **[TT-7682](https://jira.sil.org/browse/TT-7682)** - Flat Layout, unable to navigate to the End of the Section using Arrow down key [Open]

  **Description:**
  Today, I manually set up the Luke Flat Layout spreadsheet in the Sections & Passages tab. The project contains 24 sections.
  
  I tested navigation using both mouse scrolling and the Arrow Down key on the keyboard. However, I am unable to navigate through all the sections.
  
  *Arrow Down key scenario:*
  When using the Arrow Down key, the focus gets stuck in the middle of a section.
  I am unable to navigate to the end of the section or continue to the subsequent sections.
  
  *Mouse scrolling scenario:*
  Sometimes, scrolling down with the mouse does not display some sections, and large amount of white space .
  
  
  *Note:*
  I can see all Sections & Passages correctly in the Hierarchy Layout project.
  
  
  *Video:*
   [^07.09.2026_arrowdownkey.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a new Flat layout project for Luke and added 24 sections (title and reference on each), saved and reloaded; at a 1366x700 window the sheet scrolls (about half the rows fit). Clicked the Reference cell of section 1 and pressed Arrow Down 30 times: the selection moved one row per press through sections 2 to 24, the sheet scrolled to keep the selected row in view, and it stopped on section 24 (the last row) as expected. Focus never got stuck mid-sheet. Also scrolled with the mouse wheel down and up twice and with one large fast scroll: all sections were shown with no persistent blank area; after the large fast scroll the lower rows filled in within about a second. Conclusion: the reported stuck Arrow Down navigation and missing sections / white space did not reproduce on current develop. Label applied: attempt-failed.

---

- [ ] **[TT-7665](https://jira.sil.org/browse/TT-7665)** - Network error not displayed after clicking ‘Yes’ in Unsaved Data Dialog” [Reopened]

  **Description:**
  *Steps to Reproduce*
  1) Open Desktop Online and record a vernacular segment.
  2) Disconnect the internet connection.
  3) Click Save.
  4) A Network Error message appears.
  5) Navigate to the Home page.
  6) The Unsaved Data dialog appears with Yes and No buttons.
  7) Click Yes.
  *Problem:*
  The “Saving…” message appears even though there is no network connection.
  
  *Video:*
   [^01.09.2026_UnsavedYes.mp4]

  **Latest Comment:**
  **Dharmaraj Mani** (2026-12-23): Greg, I have retested both Web and Desktop Online in the APM QA version 4.7.4 – Tue, Dec 22, 2026, and observed different behaviors between the two platforms. Hence, I am reopening this issue.  *Issues observed:* 1) File duplication when clicking the Save button multiple times in Desktop Online. 2) Network error message flashes and disappears on Web.  Observations: When the application is offline (no internet connection), the following behavior is observed after recording and clicking the Save button:  *Desktop Online:* A network error message is displayed. {color:#DE350B}The Save button remains enabled, allowing users to click it multiple times, which can lead to file duplication in the Pending Media dialog.{color}  !screenshot-1.png|thumbnail!   *Web:* {color:#DE350B}A network error message briefly appears and then disappears.{color} The Save button becomes disabled. The associated file appears in the Pending Media dialog.

---

- [ ] **[TT-7526](https://jira.sil.org/browse/TT-7526)** - Transcriptions tab displays non functional features in BOLD Team [Open]

  **Description:**
  In a BOLD Team project containing Careful Speech and LWC Transcription steps, the Transcriptions tab displays several features that appear to be non-functional.
  
  If these features are not intended to be supported in BOLD projects, they should be hidden to avoid user confusion.
  
  *Observations:* 
  * The Task State displays "Ready to Transcribe" in the Transcriptions tab. Is the Task State feature applicable to BOLD projects?
  * The Transcriptions dialog does not display any existing transcriptions. Is this expected?
  * The eLAN button is disabled.
  * The Copy Transcription does not work.
  
  
   !image-2026-07-13-13-11-20-966.png|thumbnail!

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a new BOLD team and project (r48-TT-7526) with one story and two passages, recorded passage 1 (Record step), recorded careful speech for both clauses, and typed a careful transcription for each clause in the Careful transcription step. Then opened Project > Transcriptions. Result: partly improved. The artifact dropdown now offers only Careful transcription / LWC transcription; with Careful selected, Copy Transcriptions put both clauses on the clipboard and the passage's view (eye) dialog showed them. Still present: the State column shows "Ready to Transcribe" for the passage even though its careful transcription is complete (and the tab header still reads "0 of 2 passages"); the ELAN Export button is disabled for that passage, because it only looks at the vernacular recording's transcription. Conclusion: the reported issue still partly reproduces (Task State and the ELAN button); the transcription dialog and Copy Transcriptions now work. Label applied: verified.

---

- [ ] **[TT-7436](https://jira.sil.org/browse/TT-7436)** - Careful Speech step, Playback continues beyond segment boundary after Split and Undo [Open]

  **Description:**
  *Steps to Reproduce:*
  1) Navigate to the Careful Speech step in Mobile View.
  2 segment clauses are displayed.
  3) Click Start Recording.
  Playback starts automatically.
  4) Click Split Clause.
  Segment splitted, and Playback starts and stops at the segment boundary as expected.
  5) Click Undo.
  *Problem:*
  Playback starts but does not stop at the segment boundary and continues beyond the selected segment.
  
   [^18.06.2026_playbacknotstopsintheboundary.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a BOLD-workflow team and project, recorded an ~8.8 s source recording on the Record step, then opened Careful Speech in mobile emulation (Pixel 7) and used Fewer Clauses to get 2 clauses (boundary at ~4.37 s). Clicked Start Recording: clause 1 auto-played and stopped at the boundary, playhead parked back at clause 1 start (correct). Clicked Split Clause: sub-clause 0:00-0:02 auto-played and stopped at its boundary (correct). Then clicked Undo (tried both after playback stopped and while it was still playing). Result (2 of 2 runs): after Undo, playback ran past the clause-1 boundary to ~4.53 s, inside clause 2, and the current clause jumped to clause 2 (Clause: 0:04 - 0:08) instead of stopping at the boundary on clause 1. The overshoot is shorter than in the attached video (it does not play to the end), but playback still does not stop at the segment boundary after Split + Undo. Conclusion: still reproduces; label 'verified' applied.

---

- [ ] **[TT-7738](https://jira.sil.org/browse/TT-7738)** - Migration, Work Offline button not visible on Getting Started page after Desktop Application Launch [Next]

  **Description:**
  After upgrading to the new build, I opened the Desktop application and noticed that the Work Offline button not visible.
  
  Initially, I misunderstood all existing data was removed.
  
  Later, I clicked Work Online and navigated to the Getting Started page. The Work Offline button then became visible, and the existing Team Project was displayed as available offline.
  
  *Video:*
   [^01.10.2026_AfterUpgradingNewBuild.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (electron, dev backend). Steps: launched the desktop app with a fresh profile, chose Work Online for a team project, logged in with a test account and marked one of its projects Offline Available (confirmed stored in the local database alongside the online user). Then set the app to show Getting Started on next start, closed it and relaunched. Result: on relaunch the Getting Started page showed only Work Online and Import Audio Project under "Work in a team audio project"; the team Work Offline button stayed missing for 30+ seconds. After clicking Work Online and then Back, Getting Started showed the Work Offline button - same as the video. Likely cause: Welcome.tsx computes hasOfflineProjects/hasOnlineUsers once on mount, while the local database is loaded into memory afterwards (RestoreBackupOnMount, which waits for the schema migration check), so the page never re-evaluates. Conclusion: reproduces. Label applied: verified.

---

- [ ] **[TT-8018](https://jira.sil.org/browse/TT-8018)** - Passages not published with Propagate All when Bible ID and Name Are Not Configured [Open]

  **Description:**
  *Steps to Reproduce:*
  1) My Team does not have a Bible ID or Bible Name.
  2) Navigate to the Project Overview page.
  3) MY project contains a Book, Alternate Book, Movement, Notes, Section, and associated passages.
  4) Publish the Movement using the Propagate All option.
  *Problem:*
  Its associated passages are not automatically published when the Movement is published.
  
  
  *Video:*
   [^18.12.2026_propogate all.mp4]

---

- [ ] **[TT-8022](https://jira.sil.org/browse/TT-8022)** - Prevent General Resource creation when Unused Segments are detected [Open]

  **Description:**
  When adding a General Resource in the Internalize step, unused segments are displayed in the Add Audio Resource dialog. 
  
  However, the Create Resource button remains enabled, allowing users to create a resource despite the presence of unused segments.
  
   !image-2026-12-21-14-54-59-323.png|thumbnail!

---

- [ ] **[TT-8031](https://jira.sil.org/browse/TT-8031)** - General Resource, Saved chunk boundaries are displayed against the wrong passages after adding new passages during editing [Open]

  **Description:**
  *Steps to reproduce:*
  1) Upload General Resource, and select 3 passages, add segments and create chunk resources.
  2) Edit the same General Resource.
  4) Select new section or passage.
  5) Navigate Add Audio Resource dialog.
  6) Check the Start/Stop values and their associated passage references.
  *Problem:*
  The saved Start/Stop time values are correct, but they appear against the wrong passage references in the Configure grid.
  The waveform segments remain unchanged.
  
  *Video:*
   [^22.12.2026_GeneralResourceEditAddPassage.mp4]

---

- [ ] **[TT-7893](https://jira.sil.org/browse/TT-7893)** - Compare step doesn't show any resources on a storying project  [Open]

  **Description:**
  or maybe he doesn't have the categories set to scripture?  They also don't show up in the peer review step.

  **Latest Comment:**
  **greg_trihus** (2026-12-11): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a new team with the Storying process and a new project in it, added a section with a passage, then in Internalize added two Current Passage audio resources: one left with no category (the passage-resource default) and one with category Scripture. Then opened the Compare step and the Peer Review step and opened the Resource dropdown. Result: in both steps the dropdown lists only the Scripture-category resource; the uncategorized resource is missing. The helper text under the field reads "Scripture or Bible Story Resource". Cause (code): SelectMyResource only lists resources whose category is Scripture or Bible Story. Only General Resources default to Scripture (TT-7735); section and passage resources get no category by default, so a storying team that leaves the category blank or uses other categories sees no resources at all in Compare / Peer Review. Conclusion: reproduced as reported (matches the reporter's guess about categories). Label applied: verified.

---

- [ ] **[TT-8015](https://jira.sil.org/browse/TT-8015)** - Careful Speech and other recordings made from a source recording overwrite each other when passages have no reference [Open]

  **Description:**
  When two passages in the same plan have blank references, recording the same clause number in both can store both recordings in one file. The later upload replaces the earlier one. The first passage then plays the second passage's audio, and the original is lost from the server. No error is shown.
  h3. Seen on dev
  In "Frog Crossing the Road" (plan 4775), passages 43651, 43655, 43660 and 43661 each have their own Careful Speech clip 3 record, but all four point to one file: {{carefulspeech3_v1_4775_Frogc.wav}}. These recordings were made offline and then uploaded one by one.
  The main passage recordings aren't affected; each has a unique file. Passage 43663, uploaded by a catch-up (ITF) sync, also got a unique file.
  h3. To reproduce
  (Not yet run in exactly this form.)
  # In one plan, create two passages with blank references and record or upload audio for each.
  # In passage 1, record Careful Speech clause 1.
  # In passage 2, record different audio for Careful Speech clause 1.
  # Open passage 1 in a different browser, because the original one may play its own saved copy.
  *Expected:* passage 1 plays its own recording.
  *Actual:* passage 1 plays passage 2's recording.
  h3. Cause
  # *Client:* a blank reference adds nothing to the file name. {{passageDefaultFilename.tsx}} has a fallback (section and passage number, or section name in flat plans), but {{reference ?? noPassageRef(...)}} skips it when the reference is an empty string.
  # *Server:* {{MediafileService.GetNewFileNameAsync}} normally adds a unique ID if the file name is already in use. It skips that check when the recording has source media, so the existing file is overwritten.
  From the code, this should also affect:
  * Phrase and whole back translations, and LWC translations, since they have source media too.
  * Passages in one plan that share the same reference.
  h3. Suggested fix
  * *Server (needed):* give each new recording its own file, even when it has source media. First check why these reuse file names, since shared resources may rely on it.
  * *Client (helpful, not enough alone):* use the fallback for blank references too. Passage numbers change when passages are added or moved, so those names can still repeat.
  h3. Acceptance criteria
  * Two passages with blank references, or the same reference, keep separate audio for Careful Speech, back translations and LWC translation.
  * This holds when recording online and after an offline sync.
  * Shared resources and notes still play.
  h3. Existing data
  Recordings already overwritten can't be restored unless the storage bucket keeps old versions. To find affected ones, look for active mediafile records in the same plan that share an {{s3file}}.
  Found while testing TT-7904, not caused by it.

---

- [ ] **[TT-6335](https://jira.sil.org/browse/TT-6335)** - Switch from Desktop Online to offline does not work after handling the deleted web team. [Open]

  **Description:**
  *Steps to reproduce:*
  *Web:*
  1) Add Team, Project and it's setup.
  2) Export PTF.
  3) Delete Team.
  
  *Desktop Application:*
  -----Offline
  4) Import PTF.
  
  -----Online
  5) Switch to Online.
  Observations:
  The message project deleted in the online does not appear.
  The Deleted Team's project from web appears, allow to modify on the Desktop Online.
  
  -----Offline
  6) GoOffline.
  
  -----Online
  7) Again, GoOnline.
  The message Team deleted in the online appears.
  The Deleted Team and project disappears from Desktop Online.
  8) Click GO OFFLINE (OR) SWITCH USER.
  *{color:#DE350B}Problem:{color}*
  I am unable to switch from Desktop Online to offline after doing the above scenario.
  
  *Video:*
  I have attached the video for reference.
   [^07.03.2025_gofflineORswitchuser.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (electron, dev backend). Steps performed: on web, created a throwaway team and project (with one section), exported the PTF, and deleted the team. In the Desktop app offline, imported that PTF and opened it with Work Offline. Then Go Online (same user), went offline and online again using another project, and finally clicked Go Offline and also Switch User from Desktop Online. Result: Go Offline switched to offline normally (download dialog, then offline with Go Online shown), and Switch User went to the Connection Mode page as expected. Neither got stuck. Side observation: on going online, the deleted project was not shown online, but instead of the friendly "project deleted online" message, a raw "Syncing changes" error dialog showed JSON with Status 301 for the imported project's ITF. That may deserve its own ticket. Conclusion: the reported problem (unable to switch from Desktop Online to offline) did not reproduce. Label applied: attempt-failed.

---

- [ ] **[TT-7399](https://jira.sil.org/browse/TT-7399)** - Unable to Save after Deleting all rows in Sections & Passages tab [Reopened]

  **Description:**
  Error page appears when all data in the Sections & Passages tab is deleted and the project is saved.
  
  The Sections & Passages tab contains a sample spreadsheet with publishing rows, and its data.  After deleting all rows from the Sections & Passages tab and clicking Save, an error page is displayed. The application does not allow saving after all data removed.
   !image-2026-06-10-17-11-02-692.png|thumbnail! 
  
  *Video:*
   [^10.06.2026_DeleteSections&Passages.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a throwaway project, filled Sections & Passages with rows and saved, reloaded, then deleted every section from the row action menu (confirming each delete) until the sheet was empty, and clicked Save. Ran this twice: once with about 30 rows, once with 40 sections / 120 passages (160 rows). Result: in both runs Save stayed enabled, the save completed with a single sectionpassages POST returning 201 plus a plan PATCH returning 200, no error page, no progress bar hang and no NetworkError toast. After reload the sheet was empty as expected. Note: the reopen case used a 323-passage sample spreadsheet on QA and got a 504 Gateway Timeout from the server; we could not test that exact size, so a server timeout on very large sheets is not ruled out. Conclusion: not reproduced at this size; label attempt-failed applied.

---

- [ ] **[TT-8012](https://jira.sil.org/browse/TT-8012)** - [Bugsnag] AxiosError: Network Error [Open]

  **Description:**
  *Unhandled error reported by Bugsnag*
  
  ||Field||Value||
  |Error class|AxiosError|
  |Message|Network Error|
  |Context|/access/null|
  |Severity|error|
  |Events|2|
  |Users affected|1|
  |First seen|2026-12-17T08:43:41.000Z|
  |Last seen|2026-12-17T08:43:41.000Z|
  |Release stages|production|
  
  [View in Bugsnag|https://app.bugsnag.com/sil-international/audio-project-manager/errors/6b23a0bd78fc3d879079dc78]
  
  {noformat}
    at y.onerror (../../node_modules/axios/lib/adapters/xhr.js:214)
    at Ch.request (../../node_modules/axios/lib/core/Axios.js:83)
  {noformat}

  **Latest Comment:**
  **greg_trihus** (2026-12-17): This error seems to be for an offline only user since the user id is a guid

---

- [ ] **[TT-8010](https://jira.sil.org/browse/TT-8010)** - Bold Team, Experimental audio features not displayed in the Record Step [Open]

  **Description:**
  *Steps to Reproduce:*
  1) Add the Bold Team and enable all experimental features:
  Reduce Noise
  Convert Voice
  Normalize
  Audio Transcription
  
  2) Add Project and it's setup.
  
  3) Navigate to the Prompt step, record audio, and save it.
  4) Click the More menu. 
  The experimental features (Reduce Noise, Convert Voice, and Normalize) are displayed.
   !image-2026-12-17-14-25-59-362.png|thumbnail! 
  
  5) Navigate to the Record step, record audio, and save it.
  6) Click the More menu.
  *Problem:*
  The experimental features are not displayed in the More menu in the Record step.
   !image-2026-12-17-14-25-42-198.png|thumbnail!

  **Latest Comment:**
  **greg_trihus** (2026-12-17): This is on purpose. We may remove them from Team settings if the user chooses BOLD. We don't expect the admin to turn them on when they are using BOLD. So we probably don't need to fix this issue.

---

- [ ] **[TT-8011](https://jira.sil.org/browse/TT-8011)** - In LWC Translation (PBT) Bold, the clause audio Play button remains enabled while recording LWC Translation audio. [Open]

  **Description:**
  According to the Balsamiq design for the PBT Bold team, the clause audio Play button should be disabled while recording LWC Translation audio on the LWC Translation page (Phrase Back Translate).
  https://balsamiq.cloud/sghq53/pgolx48/r9D78
   !image-2026-12-17-17-35-17-476.png|thumbnail! 
  
  
  Users can record LWC Translation audio and play the clause audio at the same time.
   !image-2026-12-17-17-35-41-989.png|thumbnail!

  **Latest Comment:**
  **greg_trihus** (2026-12-17): We haven't decided if we need to make this change because the user is very unlikely to do this.   

---

- [ ] **[TT-6912](https://jira.sil.org/browse/TT-6912)** - Download Cancellation Fails, Project Continues Downloading and Application Hangs [Open]

  **Description:**
  *Steps to reproduce:*
  1) Delete all the APM media files in the computer.
  
  2) Login Desktop, and Goto the home page
  
  3) Click GoOffline.
  The Download? dialog appears.
  
  4) Click Download Now button.
  Downloading started.
  
  5) While downloading in progress, click on the outer side of dialog.
  The confirmation dialog appears.
  
  6) Click YES.
  The Downloading cancelled.
  
  7) Again, Click GoOffline.
  The Download? dialog appears.
  
  8) Click Download Now button.
  Downloading started.
  
  9) While downloading in progress, click on the outer side of dialog.
  The confirmation dialog appears.
  
  10) Click YES.
  *Problem:*
  The “Canceling” message appears on the Download Audio Project dialog.
  However, instead of canceling, the project continues to download.
  Eventually, the Desktop application becomes unresponsive (hung state).
  
  *Video:*
   [^07.11.2025_hungstate.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (electron, dev backend). Steps: deleted the local media for a test project, signed in on Desktop, and clicked Go Offline on the home page. With the renderer network throttled, I clicked Download Now with the Projects option selected. While it downloaded, I clicked outside the dialog and chose Yes on the confirmation. Then I repeated Go Offline > Download Now > click outside > Yes. First cancel: the download stopped and both dialogs closed as expected. Second cancel: the Download Audio Project dialog showed "Canceling..." and the download did not stop. The .ptf file still downloaded and its media was extracted. The dialog then stayed open on "Canceling..." for 2+ minutes with the Cancel button disabled. Escape and outside clicks did not close it, and the page behind could not be clicked, so the app was unusable until restarted. With the default "Missing Files" option, an outside click closed the dialog with no confirmation and the media files kept downloading in the background. Conclusion: the bug still reproduces. Label: verified.

---

- [ ] **[TT-6334](https://jira.sil.org/browse/TT-6334)** - The "Something went wrong" page appears when login using username and password [Reopened]

  **Description:**
  *Steps to reproduce:*
  1) Open Chrome browser.
  2) Login using LOGIN WITH GOOGLE button.
  The home page appears.
  3) Navigate to the Login page by clicking on the browser Back button.
  4) Type user name and password.
  5) Click Login.
  *Problem:*
  The following page appears.
  When navigating to the login page using the back button, Login using "username and password" does not work.
  
   !image-2025-03-07-15-47-44-630.png|thumbnail! 
  
  *Video*
   [^07.03.2025_LoginSomethingwentwrong.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: opened the web app, logged in on the Auth0 login page (the test account is a username/password account, so the first login used username and password rather than LOGIN WITH GOOGLE); the app reached the Team page. Then pressed the browser Back button repeatedly until the Auth0 login page was shown again, entered username and password, and clicked Login. Result: POST to the Auth0 /login/callback returned 403 Forbidden and the SIL Language Technology "Oops!, something went wrong" page was shown, matching the screenshot in this issue. The failure comes from re-submitting the stale Auth0 login page (its login state was already consumed by the first login), so it does not depend on the first login being via Google. Conclusion: the reported behaviour still reproduces on current develop. Label applied: verified.

---

- [ ] **[TT-6935](https://jira.sil.org/browse/TT-6935)** - Book/Alt Book/Movement rows causing empty entries in Chunk Dialog [Next]

  **Description:**
  *Steps to Reproduce:*
  
  1) Add a team and a project.
  
  2) Go to the Sections & Passages tab.
  
  3) Copy and paste the sample spreadsheet, add the Publishing, Movement, and Notes rows, then save.
  
  4) Go to the Internalize step for Passage 1 (Luke 1:1–4).
  
  5) Upload a General Resource.
  The Select Sections & Passages dialog box appears.
  
  6) Select All and Click the Chunk Into Resource button.
  The Chunk Into Resource dialog box appears
  *Problem:*
  The Book, Alt Book, and Movement rows are displayed in the Select Sections & Passages dialog. This results in empty rows appearing in the Chunk into Resource dialog box.
  
   !image-2025-11-20-14-24-33-112.png|thumbnail! 
   !image-2025-11-20-14-26-20-329.png|thumbnail!

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: created a new Luke project, added Section 1 with passages Lk 1:1-4 and Lk 1:5-7, turned on Publishing Information (which added the Book and Alt Book rows), added a Movement above Section 1 and saved. Then on the Internalize step for Lk 1:1-4 chose Add > Audio, picked "Multiple Sections or Passages (General Resource)", uploaded a 30 s file, clicked Select All and Upload. Result: the Select Sections dialog lists "Luke" (Book), "Luke Alternate Name" (Alt Book) and "Section 0.01" (Movement) alongside the real section and passages, all checked by Select All. The following chunking dialog then shows those same three rows with no Start-Stop value, just as in the report (they now show their names in the Reference column rather than being fully blank). Notes rows were not added for this check. Conclusion: still reproduces; labelled verified.

---

- [ ] **[TT-7969](https://jira.sil.org/browse/TT-7969)** - Mark Verses, Clicking waveform while playing creates inaccurate segments [Reopened]

  **Description:**
  Markverses workflow step, 
  When the waveform is stopped: Clicking on the waveform creates a segment at the exact spot clicked, and the start and stop times are accurate.
  
  When the waveform is playing: Clicking on the waveform still creates a segment, but the segment placement are inaccurate.
  
  *Video:*
   [^04.12.2026_MarkversesCreateSegmentwhilePlaying.mp4]

  **Latest Comment:**
  **Dharmaraj Mani** (2026-12-21): *My observations:* 1)  In the Mark Verses step, users cannot add segments by clicking directly on the waveform while audio is playing.  However, clicking the Add Segment button during playback successfully adds a segment.- *Working.*  2)  I noticed that the "Playing in progress" *toast message is not displayed* when users attempt to add a segment by clicking directly on the waveform during playback.- *Not working.* Since the expected toast message is missing, I am reopening this issue on the APM QA version 4.7.4 - Fri, Dec 18, 2026. 

---

- [ ] **[TT-6727](https://jira.sil.org/browse/TT-6727)** - If you click outside the dialog while downloading is in progress and then retry the download, APM Desktop goes into a hung state. [Reopened]

  **Description:**
  *Steps to reproduce:*
  1) Delete all the APM media files in the computer.
  
  2) Login Desktop, and Goto the Project setup page from the existing project.
  
  3) Click GoOffline.
  The Download? dialog appears.
  
  4) Click Download Now button.
  Downloading started.
  
  5) While downloading in progress, click on the outer side of dialog.
  The Download? dialog closes.
  
  6) Again, Click GoOffline.
  The Download? dialog appears.
  
  7) Click Download Now button.
  *Problem:*
  The APM Desktop went to the hung state.
  
  *Video:*
   [^29.08.2025_DownLoadNowAfterCancel.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-10): Automated reproduction check against develop @98f6390d (electron, dev backend). Steps: in a throwaway project with 8 passages and attached media not yet on disk, signed in online on Desktop, opened the project and clicked Go Offline; the Download? dialog appeared and I clicked Download Now (network throttled so the download took several seconds). While the progress bar was running I clicked outside the dialog, which closed it. I then clicked Go Offline again and clicked Download Now on the reopened dialog. Result: the second download completed in the background and the dialog closed, but the app never went offline or relaunched. The Go Offline/Go Online button disappeared from the header (also on the team screen) and stayed gone for 90+ seconds, so the user is stuck and cannot finish or retry going offline without restarting the app. Pages still respond to clicks, so it is a stuck Go Offline flow rather than a frozen window. Likely cause from the code: the first dialog close runs AppHead.downDone(cancel), which sets the doingDone guard and never resets it. When the second download finishes, downDone returns early, so downloadAlert stays true (keeping the header cloud button hidden) and relaunch never happens. Conclusion: the reported problem still reproduces. Label applied: verified.

---

- [ ] **[TT-7915](https://jira.sil.org/browse/TT-7915)** - Playback button state not updating after recording [Open]

  **Description:**
  *Steps to Reproduce:*
  1) Navigate to the Record workflow step of an existing passage.
  
  2) Wait for the audio to load.
  
  3) Click the Play button. Audio starts playing.
  The Play button changes to Pause.
  
  4) While playback is in progress, click the Record button. Recording starts, and Stop and save the recording.
  *Problem:*
  After saving the recording, the Play button state does not update correctly, and the user cannot play the audio again.
   !image-2026-11-25-16-27-22-173.png|thumbnail! 
  
  *Video:*
   [^25.11.2026_playbutton.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-11): Automated reproduction check against develop @98f6390d (web, dev backend). Steps: in a new throwaway project, recorded and saved an 11s recording on the Record step of a passage, reloaded so the saved audio loaded, clicked Play (icon changed to Pause, time advanced), then while it was playing clicked Record, recorded about 4s, stopped and clicked Save (upload succeeded). Result: right after stopping, and still after saving, the player button stays enabled but shows the Pause icon (aria label 'pause') with the time frozen at 0:05 / 0:15. Clicking it three more times changed nothing: the icon stayed Pause, the time did not move and no audio played. Conclusion: the play button state is not reset when recording starts during playback, so the user cannot play the audio again. Reproduced; label 'verified' applied.

---

- [ ] **[TT-7991](https://jira.sil.org/browse/TT-7991)** - Undo button disappears without action when clicked during Recording [Open]

  **Description:**
  *Steps to reproduce:*
  1) Go to the Record step, start recording, stop, and save the recording.
  2) Start recording again and click stop.
  *The Undo button appears.*
  
  3) Click the Record button to resume recording.
  *While recording, notice that the Undo button is still active.*
  
  5) Click the Undo button.
  *Problem:*
  While recording, the Undo button remains active. When clicked, nothing happens, but the Undo button disappears.
  
  
   !image-2026-12-11-17-12-28-196.png|thumbnail!

  **Latest Comment:**
  **greg_trihus** (2026-12-11): disable undo button while recording.

---

- [ ] **[TT-7989](https://jira.sil.org/browse/TT-7989)** - Save the recording when clicking the back button [Open]

  **Description:**
  *Steps to reproduce:*
  1) Go to the Record step.
  2) Click the Record button to start recording.
  3) While recording, click the Back button.
  *Problem:*
  The Back button navigates to the Project Overview page, but the recording is not saved or uploaded.
  
  *Video:*
   [^11.12.2026_ImproveBackButton.mp4]

  **Latest Comment:**
  **greg_trihus** (2026-12-11): disable the back button while recording.

---

- [ ] **[TT-8002](https://jira.sil.org/browse/TT-8002)** - Published status remains after deleting Bible name [Open]

  **Description:**
  User can delete the Bible Name even after publishing passages to Akuo and OBT Helps.
  
  *Steps to Reproduce:*
  1) Make sure the team has a Bible ID and Bible Name.
  
  2) Go to the Project Overview page.
  
  3) Publish section and publish passages to Akuo and OBT Helps.
  
  4) Open the Team Settings dialog.
  
  5) Delete the existing Bible Name.
   !image-2026-12-15-15-26-10-327.png|thumbnail! 
  
  6) Go back to the Project Overview page.
  
  7) Check the publishing status of the existing passages.
  *Problem:*
  Previously published passages still show as published to Akuo and OBT Helps, even after deleting the Bible Name.
  Is this the expected behavior?
   !image-2026-12-15-15-27-16-549.png|thumbnail!

---

- [ ] **[TT-7997](https://jira.sil.org/browse/TT-7997)** - PBT merged verse labels ignore shorthand references (e.g. 7:4a-b) [Open]

  **Description:**
  Follow-up from the Devin review of PR https://github.com/sillsdev/apm/pull/937 (TT-7786).
  *Problem:* when Phrase Back Translate merges segments (Remove Boundary or More/Fewer Segments), the new range label is built by mergeVerseLabels (web/src/.../mergeVerseLabels.ts). Its parser handles plain references such as 1:67 and 1:68, but not the shorthand forms that Mark Verses accepts, for example partial verses with a short suffix range ("7:4a-b") or other dash variants.
  *Example:* merging 7:3 with 7:4a-b shows only "7:3" instead of a range such as "7:3-4b".
  *Expected:* the merged label covers every verse in the merged segments, for any reference Mark Verses accepts. A likely approach is to reuse the Mark Verses reference parser instead of a separate one.

---

- [ ] **[TT-8001](https://jira.sil.org/browse/TT-8001)** - Saved chunks missing from the Configure grid when editing a General Resource [Reopened]

  **Description:**
  *Steps to reproduce*
   # Must be in a production build/NOT {color:#a31515}React.StrictMode{color}.
   # Open a project with a General Resource that has already been chunked into resources.
   # In the Internalize step, choose *Edit* on that resource, then click *Next* to reach step 3 (Configure).
  
  *Expected:* the grid's Start/Stop column shows the saved chunk boundaries, and "Create N resources" / "Copy to Clipboard" are enabled.
  
  *Actual:* the waveform shows the saved splits, but the Start/Stop column is empty and the buttons say "Create 0 resources" and are disabled. The grid only fills in after the user drags or adds a boundary.
  
  Affects all plan types (hierarchical and flat), not just flat layout projects.
  
  *Cause (from the code):* when Edit opens, the player sends the saved segments to the Configure step before its grid rows exist. The Configure step ignores segments that arrive before the rows exist, and nothing sends them again afterwards.
  
  *Also to investigate (found in Devin's review of PR #923 for TT-6936):*
   * Pasting chunk limits that skip earlier rows moves the remaining chunks up to the earlier rows, so the audio is saved to the wrong sections/passages.
   * In Edit, unchecking an earlier row moves its chunk to the next checked row, which can overwrite that row's saved clip with the wrong audio. This likely only shows up once the bug above is fixed.
  
  Follow-up to TT-6936.

  **Latest Comment:**
  **Dharmaraj Mani** (2026-12-22): Retested this issue in the the APM QA version 4.7.4 - Mon, Dec 21, 2026. The saved Start/Stop boundaries and resource count work correctly when editing the same existing passages.  However, I found issues when unselecting or adding passages: * When unselecting existing passages, Start/Stop boundaries appear in some empty rows without associated passage references. TT-8025 * When adding new passages, the Start/Stop time values are correct, but they appear against the wrong passage references. TT-8031 Hence, I am reopening it. 

---

