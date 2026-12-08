import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Box } from '@mui/material';
import MediaUploadContent, {
  type MediaUploadControlsRef,
} from '../../MediaUploadContent';
import UploadRecordToggle, { AudioAddMode } from './UploadRecordToggle';
import { UploadType } from '../../UploadType';
import { getRefWidth } from '../../../utils/getRefWidth';
import MediaRecord from '../../MediaRecord';
import { UnsavedContext } from '../../../context/UnsavedContext';
import SpeakerName from '../../SpeakerName';
import Busy from '../../Busy';
import { useResourceUploadContext } from './ResourceUploadContext';

// Everything else comes from ResourceUploadContext; these are built by
// ResourceUploadStep itself.
export interface IResourceRecordPanelProps {
  // The Upload tab's useMediaUpload instance (owned by ResourceUploadStep).
  uploadMethod:
    ((files: File[]) => void | boolean | Promise<void | boolean>) | undefined;
  // The recorder's finish: the wizard's finish, wrapped to set `cancelled`.
  finish: (mediaRemoteIds?: string[]) => Promise<void>;
  // The active tab registers its submit here; the step's footer (or, when
  // deferred, SelectSections) calls it.
  controlsRef: RefObject<MediaUploadControlsRef>;
  // Whether the active tab has content the step's footer may submit.
  setHasSubmittableContent: (value: boolean) => void;
}

/**
 * The add-resource wizard's Upload | Record source for audio resources. Renders
 * only the source; the step renders the resource fields and the footer.
 */
export function ResourceRecordPanel({
  uploadMethod,
  finish,
  controlsRef,
  setHasSubmittableContent,
}: IResourceRecordPanelProps) {
  const {
    active,
    artifactId,
    defaultFilename,
    speaker,
    onSpeaker,
    onFiles,
    uploadType,
    pendingRestore,
    beforeUpload,
    deferred,
    onStartRecording,
  } = useResourceUploadContext();
  const { startSave } = useContext(UnsavedContext).state;
  const [mode, setMode] = useState<AudioAddMode>(AudioAddMode.Upload);
  const [busy, setBusy] = useState(false);
  const [hasRights, setHasRights] = useState(false);
  // For blocking switch to Upload tab while
  // recording is in progress
  const [isRecording, setIsRecording] = useState(false);
  const [dialogWidth, setDialogWidth] = useState(0);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const myToolId = 'PassageRecord';

  const updateDialogWidth = useCallback(() => {
    setDialogWidth(getRefWidth(contentRef));
  }, []);

  // TODO cleanup: factor out or at least make consistent the various width
  // and resize detection we do in this codebase. Currently it appears to be
  // necessary for the wavesurfer but I wonder if we could change that.
  useEffect(() => {
    if (mode !== AudioAddMode.Record) return;
    updateDialogWidth();
    window.addEventListener('resize', updateDialogWidth);
    return () => window.removeEventListener('resize', updateDialogWidth);
  }, [mode, active, updateDialogWidth]);

  const handleMode = (nextMode: AudioAddMode) => {
    if (isRecording && nextMode === AudioAddMode.Upload) return;
    if (nextMode === AudioAddMode.Record) {
      onFiles?.([]);
      setBusy(false);
      setHasSubmittableContent(false);
      // Trust a preselected speaker (may have been a rights "Do later")
      setHasRights(Boolean(speaker?.trim()));
      setIsRecording(false);
    }
    setMode(nextMode);
  };

  // Record tab: register its submit (the Upload tab's MediaUploadContent
  // registers its own).
  useEffect(() => {
    if (mode === AudioAddMode.Record) {
      controlsRef.current.handleAddOrSave = () => startSave(myToolId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, controlsRef]);

  return (
    <>
      <UploadRecordToggle
        mode={mode}
        onMode={handleMode}
        disableUpload={isRecording}
      />
      {mode === AudioAddMode.Record ? (
        <Box id="recDlgContent" ref={contentRef}>
          {!busy && (
            <SpeakerName
              name={speaker || ''}
              onRights={setHasRights}
              onChange={onSpeaker}
              aiip={false}
            />
          )}
          {busy && <Busy />}
          {/* Box keeps the recorder only as tall as its content to prevent a gap above the record button. */}
          <Box>
            <MediaRecord
              toolId={myToolId}
              hotkeys={active}
              artifactId={artifactId}
              passageId={undefined}
              afterUploadCb={async () => {}}
              finish={finish}
              mediaId=""
              onSaving={() => setBusy(true)}
              onReady={() => setBusy(false)}
              defaultFilename={defaultFilename}
              allowRecord={hasRights}
              recordBlocked={!active}
              setHasTake={setHasSubmittableContent}
              // No status caption in the wizard: the Busy spinner shows saving
              // and failures snackbar. Goes away with the useRecorder switch.
              setStatusText={() => {}}
              width={dialogWidth}
              height={160}
              allowZoom={true}
              allowNoNoise={true}
              allowDeltaVoice={true}
              onRecording={(isRecording) => {
                setIsRecording(isRecording);
                if (isRecording) onStartRecording?.();
              }}
              pendingRestore={pendingRestore}
              uploadType={uploadType}
              beforeUpload={beforeUpload}
            />
          </Box>
        </Box>
      ) : (
        <MediaUploadContent
          embedded
          uploadType={uploadType}
          controlsRef={controlsRef}
          onSaveDisabled={(disabled) => setHasSubmittableContent(!disabled)}
          multiple
          uploadMethod={uploadMethod}
          speaker={speaker}
          onSpeaker={uploadType === UploadType.Media ? onSpeaker : undefined}
          onFiles={onFiles}
          keepFilesAfterSubmit={Boolean(deferred)}
        />
      )}
    </>
  );
}

export default ResourceRecordPanel;
