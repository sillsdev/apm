import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSelector } from 'react-redux';
import { useGlobal } from '../../context/useGlobal';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import { useMediaUpload, useSharedResRead, VernacularTag } from '../../crud';
import {
  AutosaveSuffix,
  promoteAutosave,
  removeAllAutosaves,
  removeOldAutosaves,
} from '../../crud/autosaveMedia';
import { useStepTool } from '../../crud/useStepTool';
import { IState } from '../../model';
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
  /**
   * The audio is stored as mediafile `mediaId`: a server id, or offline on
   * web the Upload Pending key its local-only mediafile uses.
   */
  onStored: (blob: Blob, mediaId: string) => void;
}

/**
 * Stores the passage's audio. `save()` makes it a permanent version; while
 * `enabled`, edits are also autosaved AutosaveIntervalMs after they stop.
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

  const autosaveProps = { memory, passageId, planId: plan, offline, reporter };

  const upload = useMediaUpload({
    fields: { artifactId: VernacularTag, passageId, performedBy },
    mimeType,
    noBusy: true,
    skipImportExportWait: true,
    afterUploadCb: async (mediaId) => {
      if (!mediaId || !currentBlob) return;
      onStored(currentBlob, mediaId);
      await removeOldAutosaves(autosaveProps);
    },
  });

  const saveAs = async (blob: Blob, suffix = '') => {
    const ext = extensionFromAudioContentType(blob.type);
    // Another try at the same audio keeps its name, so it fills the version a
    // failed upload left on the server. A sync may have brought that version
    // here, and the next number would then make a duplicate (TT-7904).
    const failed = failedAttempt.current;
    const fileBase = failed?.blob === blob ? failed.fileBase : nextFileBase();
    const name = `${fileBase}${suffix}.${ext}`;
    const silent = suffix === AutosaveSuffix;
    failedAttempt.current = { blob, fileBase };
    await upload([new File([blob], name, { type: blob.type })], silent);
    failedAttempt.current = undefined;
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
    if (latest === currentBlob) {
      await promoteAutosave(memory, passageId, user);
    } else {
      await saveAs(currentBlob);
      await removeAllAutosaves(autosaveProps);
    }
    return currentBlob;
  };

  useEffect(() => {
    if (!currentBlob || currentBlob === savedBlob) return;
    if (!enabled || saving) return;
    if (!offline && !connected) return;
    // flushSync renders the running autosave right away, so save() can never miss it
    const timer = setTimeout(
      () => flushSync(() => void track(saveAs(currentBlob, AutosaveSuffix))),
      AutosaveIntervalMs
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBlob, savedBlob, enabled, saving, offline, connected]);

  return { save: () => track(save()), saving: !!saving };
};
