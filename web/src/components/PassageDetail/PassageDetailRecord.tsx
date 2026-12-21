import { shallowEqual, useSelector } from 'react-redux';
import {
  Box,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Stack,
  Typography,
} from '@mui/material';
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import PauseIcon from '@mui/icons-material/Pause';
import StopIcon from '@mui/icons-material/Stop';
import { InsertDriveFileOutlined } from '@mui/icons-material';
import {
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import {
  getVernacularMediaRec,
  MediaSt,
  related,
  remoteIdGuid,
  unversionedReplacementRecords,
  useDeleteUnversionedReplacements,
  useDiscardUnversionedRendering,
  useFetchMediaUrl,
} from '../../crud';
import { isAutosaveMedia, isAutosavePending } from '../../crud/autosaveMedia';
import { usePassageAudioSave } from './usePassageAudioSave';
import { useGetGlobal, useGlobal } from '../../context/useGlobal';
import { dependentStepIdsToClear } from './dependentStepIdsToClear';
import { useSurvivingTakeOutputs } from './useSurvivingTakeOutputs';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import { useStepTool } from '../../crud/useStepTool';
import {
  parseRecordCaptureAudioProcessing,
  parseRecordSaveAsWav,
} from '../../crud/useWavRecorder';
import { AudioPlayer, AudioPlayerHandle } from '../AudioPlayer';
import { sizeMessage, type SizePackage } from '../useSizeLimit';
import { UnsavedContext } from '../../context/UnsavedContext';
import { HotKeyContext } from '../../context/HotKeyContext';
import Uploader from '../Uploader';
import { Button } from '../../control';
import BigDialog from '../../hoc/BigDialog';
import VersionDlg from '../AudioTab/VersionDlg';
import { usePassageVernacularVersionCount } from '../AudioTab/usePassageVersionAudioRows';
import SpeakerName from '../SpeakerName';
import {
  audioReplaceSelector,
  mediaTabSelector,
  passageRecordSelector,
  sharedSelector,
  wsAudioPlayerSelector,
} from '../../selector';
import { loadBlobAsync, useMyNavigate } from '../../utils';
import { toError } from '../../utils/toError';
import { RecordKeyMap, RecordTransformBuilder } from '@orbit/records';
import { useStepPermissions } from '../../utils/useStepPermission';
import { isLinkedNote } from '../../crud/isLinkedNote';
import Confirm from '../AlertDialog';
import {
  clearPendingUploads,
  hasPendingUploadForPassage,
  pendingUploadIds,
} from '../../store/upload/pendingMediaUploads';
import {
  clearUploadPendingForPassage,
  hasUploadPendingForPassage,
} from '../../store/upload/uploadPendingBlobs';
import { isElectron } from '../../../api-variable';
import { logError, Severity } from '../../utils/logErrorService';
import { infoMsg } from '../../utils/infoMsg';
import {
  clearUploadPendingForPassage,
  hasUploadPendingForPassage,
} from '../../store/upload/uploadPendingBlobs';
import { isElectron } from '../../../api-variable';
import { logError, Severity } from '../../utils/logErrorService';
import { infoMsg } from '../../utils/infoMsg';
import {
  IAudioReplaceStrings,
  IMediaTabStrings,
  IPassageRecordStrings,
  ISharedStrings,
  IWsAudioPlayerStrings,
  PassageD,
} from '../../model';
import { TimeRange } from '../../control/formatTime';
import { useSnackBar } from '../../hoc/useSnackBar';
import { useOrbitData } from '../../hoc/useOrbitData';
import ReplaceAudio from './ReplaceAudio';

const SaveWait = 500;
const RECORD_KEY = 'F9';

export function PassageDetailRecord() {
  const { pathname, key, state: locationState } = useLocation();
  const navigate = useMyNavigate();
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const mt: IMediaTabStrings = useSelector(mediaTabSelector, shallowEqual);
  const wt: IWsAudioPlayerStrings = useSelector(
    wsAudioPlayerSelector,
    shallowEqual
  );
  const rt: IPassageRecordStrings = useSelector(
    passageRecordSelector,
    shallowEqual
  );
  const tr: IAudioReplaceStrings = useSelector(
    audioReplaceSelector,
    shallowEqual
  );
  const {
    startSave,
    saveCompleted,
    toolChanged,
    toolsChanged,
    saveRequested,
    clearRequested,
    clearCompleted,
    waitForSave,
    setSaveOnLeave,
  } = useContext(UnsavedContext).state;
  const { subscribe, unsubscribe, localizeHotKey } =
    useContext(HotKeyContext).state;
  const [reporter] = useGlobal('errorReporter');
  const getGlobal = useGetGlobal();
  const [plan] = useGlobal('plan'); //will be constant here
  const [project] = useGlobal('project');
  const { fetchMediaUrl, mediaState } = useFetchMediaUrl(reporter);
  const [memory] = useGlobal('memory');
  // Safe: Orbit keyMap is always a RecordKeyMap when memory is present.
  const keyMap = memory?.keyMap as RecordKeyMap;
  const [, setBigBusy] = useGlobal('importexportBusy');
  const {
    passage: { id: openPassageId },
    sharedResource,
    mediafileId,
    recording,
    currentstep,
    isBoldWorkflow,
    setStepComplete,
    stepComplete,
    orgWorkflowSteps,
  } = usePassageDetailContext();
  const toolId = 'RecordTool';

  const { settings: toolSettings } = useStepTool(currentstep);
  const { showMessage } = useSnackBar();
  const { echoCancellation, noiseSuppression } =
    parseRecordCaptureAudioProcessing(toolSettings);
  const saveAsWav = parseRecordSaveAsWav(toolSettings);

  const [uploadVisible, setUploadVisible] = useState(false);
  const [versionVisible, setVersionVisible] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    'upload' | 'record' | 'replace'
  >();
  const playerRef = useRef<AudioPlayerHandle>(null);
  const [selection, setSelection] = useState<TimeRange | null>(null);
  // Audio of the passage's latest stored version (autosave or permanent).
  const [savedBlob, setSavedBlob] = useState<Blob>();
  // Audio in the player.
  const [currentBlob, setCurrentBlob] = useState<Blob | null>();
  const [speaker, setSpeaker] = useState('');
  // TT-7904: passage whose earlier pending takes a new recording replaces.
  // They are dropped only once that recording is stored, so cancelling it or
  // a failed save leaves them in place.
  const replacePendingFor = useRef<string | undefined>(undefined);
  const [estimatedSize, setEstimatedSize] = useState<SizePackage>();
  const sizeWarning = sizeMessage(estimatedSize, rt);
  const overLimit = estimatedSize?.status === 'over';

  const passageId = useMemo(
    () => related(sharedResource, 'passage') ?? openPassageId,
    [sharedResource, openPassageId]
  );
  const passages = useOrbitData<PassageD[]>('passage');
  const passage = useMemo(
    () => passages.find((p) => p.id === passageId),
    [passages, passageId]
  );
  const hasUnversionedRendering =
    !!passage?.attributes?.unversionedRenderingUrl;
  const vernacularVersionCount = usePassageVernacularVersionCount(passageId);

  const mediaReplacements = useOrbitData('mediareplacement');
  const hasUnversionedReplacements = useMemo(
    () => unversionedReplacementRecords(memory, passageId).length > 0,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [memory, passageId, mediaReplacements]
  );
  const deleteUnversionedReplacements = useDeleteUnversionedReplacements();
  const discardUnversionedRendering = useDiscardUnversionedRendering();
  const { outputsOfSurvivingTake, transcriptionTypeOf } =
    useSurvivingTakeOutputs();

  const { canDoVernacular } = useStepPermissions();
  const edited = !!currentBlob && currentBlob !== savedBlob;
  const latestMedia = getVernacularMediaRec(passageId, memory);
  const isLatestAutosave = isAutosaveMedia(latestMedia);
  const isAiRendered = !!related(latestMedia, 'renderSourceMedia');
  const canSave = edited || (!!currentBlob && isLatestAutosave);
  const busy = saveRequested(toolId);
  const canRecord =
    canDoVernacular(related(passage, 'section')) &&
    !isLinkedNote({ id: openPassageId }, sharedResource);

  const { save } = usePassageAudioSave({
    passageId,
    currentBlob,
    savedBlob,
    enabled: canRecord && !recording && !busy && !overLimit,
    performedBy: speaker,
    mimeType: saveAsWav ? 'audio/wav' : undefined,
    onStored: (blob, mediaId) => {
      setSavedBlob(blob);
      if (replacePendingFor.current === passageId) {
        replacePendingFor.current = undefined;
        clearPassagePending(undefined, [mediaId]);
      }
    },
    clearPending: (filter, keep) => clearPassagePending(filter, keep),
  });

  useEffect(() => {
    if (!busy) toolChanged(toolId, edited);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edited, busy]);

  useEffect(() => {
    setSaveOnLeave(toolId, canSave);
    return () => setSaveOnLeave(toolId, false);
    // setSaveOnLeave is left out: the provider recreates it every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSave]);

  useEffect(() => {
    if (!saveRequested(toolId)) {
      if (clearRequested(toolId)) clearCompleted(toolId);
      return;
    }
    // Saving would fail, so report the size instead.
    if (overLimit) {
      saveCompleted(toolId, sizeWarning);
      return;
    }
    setBigBusy(true);
    void save()
      .then(
        () => saveCompleted(toolId),
        (err: unknown) =>
          saveCompleted(toolId, toError(err).message || ts.NoSaveWoMedia)
      )
      .finally(() => setBigBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsChanged]);

  // `stale` drops audio that arrives after the user moved to another passage.
  const showBlob = (url: string, stale = () => false) =>
    loadBlobAsync(url)
      .then((blob) => {
        if (stale()) return;
        if (!blob) throw new Error(ts.mediaError);
        setSavedBlob(blob);
        setCurrentBlob(blob);
      })
      .catch(() => {
        if (stale()) return;
        setBigBusy(false);
        showMessage(ts.mediaError);
      });

  const loadLatest = () => {
    setSelection(null);
    const mediaFile = getVernacularMediaRec(passageId, memory);
    if (mediaFile?.attributes?.performedBy)
      setSpeaker(mediaFile.attributes.performedBy);
    if (mediaFile) setBigBusy(true);
    // fetchMediaUrl skips an id it already has.
    if (mediaFile?.id === mediaState.id) void showBlob(mediaState.url);
    else fetchMediaUrl({ id: mediaFile?.id ?? '' });
  };

  useEffect(() => {
    loadLatest();
    return () => setBigBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mediaState.status === MediaSt.ERROR) {
      setBigBusy(false);
      showMessage(mediaState.error || ts.mediaError);
      return;
    }
    if (mediaState.status !== MediaSt.FETCHED || !mediaState.url) return;

    let stale = false;
    void showBlob(mediaState.url, () => stale);
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaState]);

  const markCompleteForBold = () => {
    if (isBoldWorkflow && !stepComplete(currentstep))
      void setStepComplete(currentstep, true);
  };

  const passagePendingQuery = () => ({
    ...pendingUploadIds(keyMap, plan, passageId),
    artifactTypeId: null as string | null,
  });

  /** Desktop: localStorage queue. Web: Local Media Blob Upload Pending (ADR 0016). */
  const passageHasPendingUpload = async (): Promise<boolean> => {
    const query = passagePendingQuery();
    if (isElectron) return hasPendingUploadForPassage(query);
    try {
      return await hasUploadPendingForPassage(project, query);
    } catch (err: unknown) {
      logError(
        Severity.error,
        reporter,
        infoMsg(err as Error, 'check Upload Pending for passage failed')
      );
      return false;
    }
  };

  /** `keep`: ids of takes just stored, to spare (web: Upload Pending blob
   * keys; desktop: server ids, see clearPendingUploads). */
  const clearPassagePending = (
    filter?: Parameters<typeof clearPendingUploads>[3],
    keep?: readonly string[]
  ) => {
    const opts = keep ? { keep } : undefined;
    if (isElectron) {
      clearPendingUploads(keyMap, plan, passageId, filter, opts);
      return;
    }
    const query = passagePendingQuery();
    void clearUploadPendingForPassage(project, query, filter, opts).catch(
      (err: unknown) =>
        logError(
          Severity.error,
          reporter,
          infoMsg(err as Error, 'clear Upload Pending for passage failed')
        )
    );
  };

  const startRecording = async () => {
    replacePendingFor.current = passageId;
    try {
      await playerRef.current?.startRecording();
    } catch {
      showMessage(
        'Could not access microphone. Please allow microphone access and try again.'
      );
    }
  };

  const confirmClosed = (confirm: boolean) => () => {
    if (confirm) {
      if (confirmAction === 'upload') setUploadVisible(true);
      else if (confirmAction === 'replace') saveIfChanged(openReplace);
      else void startRecording();
    }
    setConfirmAction(undefined);
  };

  const afterUpload = async (mediaRemoteIds?: string[]) => {
    const id =
      mediaRemoteIds && mediaRemoteIds.length > 0
        ? remoteIdGuid('mediafile', mediaRemoteIds[0], keyMap) ||
          mediaRemoteIds[0]
        : undefined;
    if (id) {
      // The import replaces the earlier takes, a recording's among them.
      replacePendingFor.current = undefined;
      // A file imported offline is a local-only mediafile whose id is its
      // Upload Pending blob key: drop the takes it replaces, not its audio.
      clearPassagePending(undefined, mediaRemoteIds);
      loadLatest();
      markCompleteForBold();
    }
    playerRef.current?.setTime(0);
  };

  const clearUnversionedReplacements = async () => {
    await deleteUnversionedReplacements(passageId, true);
    await discardUnversionedRendering(passageId);
  };

  const handleVersionApplied = () => {
    clearPassagePending(isAutosavePending);
    void clearUnversionedReplacements();
    playerRef.current?.clearUndo();
    loadLatest();
  };

  const saveIfChanged = (cb: () => void) => {
    if (canSave) {
      startSave(toolId);
      waitForSave(cb, SaveWait).catch((err: Error) => showMessage(err.message));
    } else cb();
  };

  async function handleRecordToggle() {
    if (busy || !speaker) return;

    if (!recording) {
      if (selection) {
        showMessage(
          'Recording is not supported while there is a selected time range.'
        );
        return;
      }
      if (await passageHasPendingUpload()) setConfirmAction('record');
      else await startRecording();
    } else {
      playerRef.current?.stopRecording();
      void clearUnversionedReplacements();
    }
  }

  useEffect(() => {
    if (!canRecord) return;
    subscribe(RECORD_KEY, () => {
      void handleRecordToggle();
      return true;
    });
    return () => unsubscribe(RECORD_KEY);
  });

  const handleUpload = () => {
    saveIfChanged(() => {
      // Never rejects: the web blob-store check logs and fails open (false),
      // and the desktop localStorage read swallows parse errors. Failing open
      // only skips the replace warning; Upload still opens (ADR 0016).
      void passageHasPendingUpload().then((pending) => {
        if (pending) setConfirmAction('upload');
        else setUploadVisible(true);
      });
    });
  };

  const openReplace = () => {
    setReplaceOpen(true);
    navigate(pathname, { state: { back: -1 } });
  };

  const reopenReplace = useEffectEvent(() => {
    const safe =
      !canSave &&
      !recording &&
      !getGlobal('offline') &&
      Boolean(getGlobal('connected'));
    if (locationState?.back && safe) setReplaceOpen(true);
  });
  useEffect(() => {
    // Handle browser Forward, if Replace is allowed
    // (note this will reopen Replace if in Replace with Step Complete,
    // refreshing to a different step, and coming back to Record)
    reopenReplace();
  }, [key]);

  const handleReplace = () => {
    if (getGlobal('offline') || !getGlobal('connected')) {
      showMessage(ts.mustBeOnline);
      return;
    }
    if (canSave) setConfirmAction('replace');
    else openReplace();
  };

  const handleReplaceExit = () => {
    setReplaceOpen(false);
    setCurrentBlob(null);
    loadLatest();
  };

  const handleAudioChange = (audio: Blob | null) => {
    setCurrentBlob(audio);
    if (audio) markCompleteForBold();
    // Clearing deletes the recording and resets steps, so only someone who
    // may record here can do it.
    else if (canRecord) {
      clearPassagePending(isAutosavePending);
      if (isBoldWorkflow) {
        setStepComplete(currentstep, false);
        // Later steps are built from the source recording. A step stays
        // complete only if the take left after the reset has its data.
        dependentStepIdsToClear(
          orgWorkflowSteps,
          currentstep,
          outputsOfSurvivingTake(passageId, mediafileId),
          transcriptionTypeOf
        )
          .filter((stepId) => stepComplete(stepId))
          .forEach((stepId) => void setStepComplete(stepId, false));
        memory.update((tr: RecordTransformBuilder) =>
          tr.removeRecord({ type: 'mediafile', id: mediafileId }).toOperation()
        );
      }
    }
  };

  if (replaceOpen)
    return (
      <ReplaceAudio
        passageId={passageId}
        speaker={speaker}
        initialSelection={selection}
        onExit={handleReplaceExit}
        onExitCanceled={openReplace}
      />
    );

  return (
    <Stack sx={{ px: 1, pb: 1 }}>
      <Box sx={{ py: 1 }}>
        <Stack
          direction="row"
          alignItems="center"
          spacing={1}
          sx={{ width: '100%', minWidth: 0 }}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <SpeakerName
              name={speaker}
              onChange={setSpeaker}
              disabled={!canRecord}
              aiip={false}
            />
          </Box>
          {canRecord && (
            <Button
              id="pdRecordLoadFile"
              title={ts.loadFromFile}
              sx={{ flexShrink: 0 }}
              startIcon={<FolderOpenOutlinedIcon />}
              disabled={recording}
              onClick={handleUpload}
            >
              {ts.loadFromFile}
            </Button>
          )}
        </Stack>
      </Box>
      <AudioPlayer
        ref={playerRef}
        audioSource={currentBlob ?? undefined}
        height={80}
        label="record"
        enableDragSelection
        allowRecord={canRecord}
        captureEchoCancellation={echoCancellation}
        captureNoiseSuppression={noiseSuppression}
        showCut={!isBoldWorkflow && canRecord}
        showTrash={canRecord}
        topRowLabel={
          isAiRendered ? (
            <Typography
              sx={{
                flexGrow: 1,
                textAlign: 'right',
                color: 'success.main',
                fontWeight: 600,
                fontSize: 'small',
              }}
            >
              {rt.aiRendered}
            </Typography>
          ) : undefined
        }
        menuItems={
          canRecord && !isBoldWorkflow ? (
            <MenuItem disabled={!currentBlob || busy} onClick={handleReplace}>
              <ListItemIcon>
                <GraphicEqIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>
                {hasUnversionedReplacements ? tr.resumeReplaceAi : tr.replaceAi}
              </ListItemText>
            </MenuItem>
          ) : undefined
        }
        onReady={() => setBigBusy(false)}
        onSizeChange={setEstimatedSize}
        onAudioChange={handleAudioChange}
        onSelectionChange={(sel) => setSelection(sel)}
      />
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          py: 1,
        }}
      >
        <Box>
          {!isBoldWorkflow && canRecord && vernacularVersionCount > 1 && (
            <Button
              id="pdRecordVersions"
              title={ts.versionHistory}
              startIcon={<InsertDriveFileOutlined />}
              disabled={recording}
              onClick={() => setVersionVisible(true)}
            >
              {ts.versionHistory}...
            </Button>
          )}
        </Box>
        {currentBlob && (
          <Button
            disabled={!canSave || recording || overLimit}
            onClick={() => startSave(toolId)}
          >
            {ts.save}
          </Button>
        )}
      </Box>
      {sizeWarning && (
        <Typography
          sx={{
            p: 1,
            alignSelf: 'center',
            color: overLimit ? 'alert.main' : 'warning.dark',
          }}
        >
          {sizeWarning}
        </Typography>
      )}

      {/* Replace (AI) shortcut */}
      {(hasUnversionedReplacements || selection) && (
        <Box sx={{ display: 'flex', justifyContent: 'center', pt: 6 }}>
          <Button
            startIcon={<GraphicEqIcon />}
            color={hasUnversionedRendering ? 'primary' : undefined}
            disabled={!currentBlob || recording || busy}
            onClick={handleReplace}
          >
            {hasUnversionedReplacements ? tr.resumeReplaceAi : tr.replaceAi}
          </Button>
        </Box>
      )}

      {/* Record */}
      {canRecord && (
        <Box
          sx={{
            position: 'fixed',
            bottom: 40,
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            py: 4,
          }}
        >
          {!mediafileId || !recording ? (
            <Box
              role="button"
              aria-label="record"
              title={wt.record.replace('{0}', localizeHotKey(RECORD_KEY))}
              onClick={handleRecordToggle}
              sx={{
                width: 80,
                height: 80,
                boxSizing: 'border-box',
                borderRadius: '50%',
                border: recording ? 'none' : '25px solid',
                borderColor: speaker ? 'error.main' : '#d0d0d0',
                bgcolor: recording ? 'error.main' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: speaker && !busy ? 'pointer' : 'default',
                opacity: speaker && !busy ? 1 : 0.6,
                transition: 'all 0.2s ease',
                '&:hover': speaker && !busy ? { opacity: 0.85 } : {},
              }}
            >
              {recording && <StopIcon sx={{ color: '#fff', fontSize: 36 }} />}
            </Box>
          ) : (
            <Button
              onClick={handleRecordToggle}
              title={wt.stopTip.replace('{0}', localizeHotKey(RECORD_KEY))}
              sx={{
                width: 120,
                height: 64,
                fontSize: '1.1rem !important',
                fontWeight: 600,
                color: selection ? '#9e9e9e' : 'error.main',
                opacity: speaker && !busy ? 1 : 0.6,
                cursor: speaker && !busy ? 'pointer' : 'default',

                '&:hover':
                  speaker && !busy && !selection ? {} : { bgcolor: '#fff' },
              }}
            >
              <PauseIcon sx={{ fontSize: 32 }} />
            </Button>
          )}
        </Box>
      )}

      <Uploader
        isOpen={uploadVisible}
        onClose={() => setUploadVisible(false)}
        multiple={false}
        finish={afterUpload}
        passageId={passageId}
        speaker={speaker}
        onSpeaker={setSpeaker}
        skipImportExportWait
      />

      <BigDialog
        title={ts.versionHistory}
        isOpen={versionVisible}
        onOpen={setVersionVisible}
      >
        <VersionDlg
          passId={passageId}
          canSetDestination={false}
          hasPublishing={false}
          close={() => setVersionVisible(false)}
          onVersionApplied={handleVersionApplied}
        />
      </BigDialog>

      {confirmAction && (
        <Confirm
          text={
            confirmAction === 'replace'
              ? tr.saveFirst
              : mt.pendingUploadExistsWarn
          }
          yesResponse={confirmClosed(true)}
          noResponse={confirmClosed(false)}
        />
      )}
    </Stack>
  );
}

export default PassageDetailRecord;
