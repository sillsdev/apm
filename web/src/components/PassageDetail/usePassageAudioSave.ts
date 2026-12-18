import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSelector } from 'react-redux';
import { RecordKeyMap } from '@orbit/records';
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
} from '../../crud/autosaveMedia';
import { useMediaUpdate } from '../../crud/useMediaUpdate';
import { useStepTool } from '../../crud/useStepTool';
import { IState } from '../../model';
import { clearPendingUploads } from '../../store/upload/pendingMediaUploads';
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
  onStored: (blob: Blob) => void;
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
}: IProps) => {
  const [offline] = useGlobal('offline');
  const [connected] = useGlobal('connected');
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const [plan] = useGlobal('plan');
  const { passage, currentstep } = usePassageDetailContext();
  const { settings: toolSettings } = useStepTool(currentstep);
  const allBookData = useSelector((state: IState) => state.books.bookData);
  const { getSharedResource } = useSharedResRead();
  // The running autosave or save, resolving to the audio it stored.
  const [saving, setSaving] = useState<Promise<typeof currentBlob>>();

  const fileBase = useMemo(() => {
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getSharedResource, passage, plan, offline, toolSettings, allBookData]);

  const upload = useMediaUpload({
    fields: { artifactId: VernacularTag, passageId, performedBy },
    mimeType,
    noBusy: true,
    skipImportExportWait: true,
    afterUploadCb: async (mediaId) => {
      if (mediaId && currentBlob) onStored(currentBlob);
    },
  });
  const updateMedia = useMediaUpdate(mimeType);

  const audioFile = (blob: Blob, suffix = '') => {
    const ext = extensionFromAudioContentType(blob.type);
    return new File([blob], `${fileBase}${suffix}.${ext}`, { type: blob.type });
  };

  /** Create a new version: an autosave, or a permanent one without a suffix. */
  const saveAs = async (blob: Blob, suffix = '') => {
    await upload([audioFile(blob, suffix)], suffix === AutosaveSuffix);
    return blob;
  };

  /** Put the audio in the newest version when that's an autosave this can
   * update: one on the server when online, a local one under Work Offline. */
  const updateAutosave = async (blob: Blob) => {
    const latest = getVernacularMediaRec(passageId, memory);
    if (!latest || !isAutosaveMedia(latest)) return false;
    const isFileOnServer = Boolean(latest.keys?.remoteId);
    if (isFileOnServer === offline) return false;
    await updateMedia(latest, audioFile(blob, AutosaveSuffix));
    onStored(blob);
    return true;
  };

  const autosave = async (blob: Blob) => {
    if (!(await updateAutosave(blob))) await saveAs(blob, AutosaveSuffix);
    // An autosave that failed to upload earlier holds older audio than this one.
    clearPendingUploads(
      memory?.keyMap as RecordKeyMap,
      plan,
      passageId,
      isAutosavePending
    );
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
    else await saveAs(currentBlob);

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
