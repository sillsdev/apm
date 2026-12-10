import { isElectron } from '../../api-variable';

export enum LocalKey {
  team = 'team', // last team selected
  time = 'lastTime', //datachanges last done
  url = 'fromUrl', //last place specific user was so we can go back there
  deeplink = 'deeplink', //specific path was requested in browser url - we may not know the user.  Do NOT use LocalUserKey with deeplink
  start = 'startNext', //in progress mediadownload
  passage = 'passage',
  compare = 'compare',
  hidePublishing = 'hidePublishing',
  /* Documentation for localStorage keys */
  home = 'home', // set to home folder for dataPath (to avoid async)
  connected = 'connected', // true if we're connected (used for error reporting)
  errorLog = 'errorLog', // current error log file name
  authId = 'auth-id', // current auth identity
  inviteId = 'inviteId', // id of invitation
  inviteError = 'inviteError', // save error we had while accepting invite
  userId = 'user-id', // guid for current user
  onlineUserId = 'online-user-id', // user id last time we went online"
  goingOnline = 'goingOnline', // reloading and going online
  needItfSync = 'needItfSync', // online-linked user worked offline; send ITF on next go-online if changed
  needSnapshotItf = 'needSnapshotItf', // TT-7913: a manual offline-mode session's edits wait for the snapshot ITF
  offlineDeletes = 'offlineDeletes', // TT-7904: server rows deleted in offline mode, sent as archived rows in the snapshot ITF
  loggedIn = 'isLoggedIn', // true if logged in
  offlineAdmin = 'offlineAdmin', // allow admin functions because offline only
  developer = 'developer', // enable developer features
  updates = 'updates', // set to false to turn of update checking
  template = 'template', // track latest file template for bulk uploads
  autoaddProject = 'autoaddProject',
  staticTables = 'static-tables', // last static table version
  lastProj = 'lastProj', // most recent project used
  uploadPendingProject = 'uploadPendingProject', // last project opened on web; the Upload Pending leave gate checks it
  migration = 'migration', // last migration version
  plan = 'selected-plan', // last plan selected
  mode = 'mode', // last mode (online-cloud or online-local)
  fontData = 'fontData', // last font data
  microphoneId = 'microphone-id', // preferred recording input
  mobileView = 'mobileView', // toggle mobile view
  carefulSpeaker = 'carefulSpeaker', // last speaker used for careful speech
  phraseBackSpeaker = 'phraseBackSpeaker', // last speaker used for phrase back translation
  lwcSpeaker = 'lwcSpeaker', // last speaker used for LWC translation
  aiTiming = 'aiTiming', // per-device AI request timings (suffixed by operation); do NOT use LocalUserKey
}

export const localUserKey = (id: LocalKey): string => {
  let userId = '';
  switch (id) {
    case LocalKey.time:
      if (isElectron) userId = 'electron';
      break;
    case LocalKey.deeplink:
      userId = 'DO NOT USE LOCALUSER';
  }
  if (!userId)
    userId =
      localStorage.getItem(LocalKey.userId) ||
      localStorage.getItem(LocalKey.onlineUserId) ||
      '';
  return `${userId}-${id}`;
};
