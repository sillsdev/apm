import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSelector } from 'react-redux';
import { useGlobal } from '../../context/useGlobal';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import {
  getVernacularMediaRec,
  useMediaUpload,
  useSharedResRead,
  VernacularTag,
} from '../../crud';
import {
  AutosaveSuffix,
  isAutosaveMedia,
  isAutosavePending,
  promoteAutosave,
  removeWaitingAutosaves,
} from '../../crud/autosaveMedia';
import { useMediaUpdate } from '../../crud/useMediaUpdate';
import {
  isTakeUploadPending,
  storeUpdatedTake,
} from '../../crud/updatedTakeBlob';
import { isElectron } from '../../../api-variable';
import { useStepTool } from '../../crud/useStepTool';
import { IState } from '../../model';
import type { PendingUploadMediaRecord } from '../../store/upload/pendingMediaUploads';
import { logError, Severity } from '../../utils';
import { toError } from '../../utils/toError';
import { extensionFromAudioContentType } from '../../utils/mimeTypes';
import { passageDefaultFilename } from '../../utils/passageDefaultFilename';

export const AutosaveIntervalMs = 3000;

interface IProps {
  passageId: string;
  currentBlob: Blob | null | undefined;
  savedBlob: Blob | undefined;
  enabled: boolean;
  performedBy: string;
  mimeType?: string;
  /** `mediaId` is a server id, or offline on web the Upload Pending key its
   *  local-only mediafile uses. */
  onStored: (blob: Blob, mediaId: string) => void;
  /** Drops the passage's takes still waiting to upload that `filter` accepts,
   *  sparing the takes in `keep` (ids as `onStored` gives them). */
  clearPending: (
    filter: (record: PendingUploadMediaRecord) => boolean,
    keep?: readonly string[]
  ) => void;
}

/**
 * Stores the passage's audio. `save()` makes it a permanent version; while
 * `enabled`, edits are also autosaved AutosaveIntervalMs after they stop, into
 * one autosave whose audio each later autosave replaces.
 */
export const usePassageAudioSave = ({
  passageId,
  currentBlob,
  savedBlob,
  enabled,
  performedBy,
  mimeType,
  onStored,
  clearPending,
}: IProps) => {
  const [offline] = useGlobal('offline');
  const [connected] = useGlobal('connected');
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const [plan] = useGlobal('plan');
  const [project] = useGlobal('project');
  const [reporter] = useGlobal('errorReporter');
  const { passage, currentstep } = usePassageDetailContext();
  const { settings: toolSettings } = useStepTool(currentstep);
  const allBookData = useSelector((state: IState) => state.books.bookData);
  const { getSharedResource } = useSharedResRead();
  // The running autosave or save, resolving to the audio it stored.
  const [saving, setSaving] = useState<Promise<typeof currentBlob>>();
  // The audio whose upload failed or is still running, and its name.
  const failedAttempt = useRef<{ blob: Blob; fileBase: string }>(undefined);

  // Read for each new take, not once per step: the name carries the next version
  // number, and web Upload Pending takes a file of the same name and size for
  // a retry of the same recording (TT-7904).
  const nextFileBase = () => {
    const sr = getSharedResource(passage);
    return passageDefaultFilename(
      passage,
      plan,
      memory,
      VernacularTag,
      offline,
      '',
      toolSettings,
      allBookData,
      sr?.attributes.title
    );
  };

  // The take the last upload stored: a server id, or the Upload Pending key.
  const storedId = useRef<string>(undefined);

  const upload = useMediaUpload({
    fields: { artifactId: VernacularTag, passageId, performedBy },
    mimeType,
    noBusy: true,
    skipImportExportWait: true,
    afterUploadCb: async (mediaId) => {
      if (!mediaId || !currentBlob) return;
      storedId.current = mediaId;
      onStored(currentBlob, mediaId);
    },
  });
  const updateMedia = useMediaUpdate(mimeType);

  const audioFile = (blob: Blob, fileBase: string, suffix = '') => {
    const ext = extensionFromAudioContentType(blob.type);
    return new File([blob], `${fileBase}${suffix}.${ext}`, { type: blob.type });
  };

  /** Create a new version: an autosave, or a permanent one without a suffix. */
  const saveAs = async (blob: Blob, suffix = '') => {
    // Another try at the same audio keeps its name, so it fills the version a
    // failed upload left on the server. A sync may have brought that version
    // here, and the next number would then make a duplicate (TT-7904).
    const failed = failedAttempt.current;
    const fileBase = failed?.blob === blob ? failed.fileBase : nextFileBase();
    const silent = suffix === AutosaveSuffix;
    failedAttempt.current = { blob, fileBase };
    storedId.current = undefined;
    await upload([audioFile(blob, fileBase, suffix)], silent);
    failedAttempt.current = undefined;
    return blob;
  };

  /** Put the audio in the newest version when that's an autosave this can
   * update: one on the server when online, a local one under Work Offline.
   * Gives the id of the version updated. A take still Upload Pending on web is
   * not updated: the next autosave is a new version that replaces it. */
  const updateAutosave = async (blob: Blob) => {
    const latest = getVernacularMediaRec(passageId, memory);
    if (!latest || !isAutosaveMedia(latest)) return undefined;
    const remoteId = latest.keys?.remoteId;
    // `offline` is undefined on web, where a take without a server id is
    // Upload Pending and has no local file to write.
    if (Boolean(remoteId) === Boolean(offline)) return undefined;
    // A take whose earlier upload failed can have a server id while it still
    // waits to upload: its retry would send the older audio over this update.
    if (!isElectron && (await isTakeUploadPending(memory, latest.id)))
      return undefined;
    let sent: File;
    try {
      sent = await updateMedia(
        latest,
        audioFile(blob, nextFileBase(), AutosaveSuffix)
      );
    } catch (err: unknown) {
      // The caller stores the audio as a new version instead, which web keeps
      // on the device as Upload Pending when the connection is gone (TT-7904).
      logError(Severity.info, reporter, toError(err));
      return undefined;
    }
    // Web playback prefers the device's copy, which still has the old audio
    // under this id. The server has the update either way.
    if (!isElectron)
      await storeUpdatedTake(memory, latest.id, sent, project).catch(
        (err: unknown) => logError(Severity.info, reporter, toError(err))
      );
    const id = remoteId ?? latest.id;
    onStored(blob, id);
    return id;
  };

  /** Drop the passage's autosaves still waiting to upload: the audio just
   * stored is newer. `stored` is spared; it may itself be waiting. */
  const dropWaitingAutosaves = async (stored?: string) => {
    // Without the id of what was stored, it could not be told from the rest.
    if (!stored) return;
    await removeWaitingAutosaves(memory, passageId, stored);
    clearPending(isAutosavePending, [stored]);
  };

  const autosave = async (blob: Blob) => {
    let id = await updateAutosave(blob);
    if (!id) {
      await saveAs(blob, AutosaveSuffix);
      id = storedId.current;
    }
    await dropWaitingAutosaves(id);
    return blob;
  };

  const track = (running: Promise<typeof currentBlob>) => {
    setSaving(running);
    // A save that waited on this one has replaced it.
    const done = () => setSaving((s) => (s === running ? undefined : s));
    running.then(done, done);
    return running;
  };

  // A manual save
  const save = async () => {
    if (!currentBlob) return currentBlob;
    // A running autosave becomes the latest version, unless it fails.
    const latest = (await saving) ?? savedBlob;
    // The autosave holds this audio already, or is updated with it
    if (latest === currentBlob || (await updateAutosave(currentBlob)))
      await promoteAutosave(memory, passageId, user);
    else {
      await saveAs(currentBlob);
      await dropWaitingAutosaves(storedId.current);
    }

    return currentBlob;
  };

  useEffect(() => {
    if (!currentBlob || currentBlob === savedBlob) return;
    if (!enabled || saving) return;
    if (!offline && !connected) return;
    // flushSync renders the running autosave right away, so save() can never miss it
    const timer = setTimeout(
      () => flushSync(() => void track(autosave(currentBlob))),
      AutosaveIntervalMs
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBlob, savedBlob, enabled, saving, offline, connected]);

  return { save: () => track(save()), saving: !!saving };
};
