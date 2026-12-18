import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import MediaRecord from '../../MediaRecord';
import { UnsavedContext } from '../../../context/UnsavedContext';
import SpeakerName from '../../SpeakerName';
import Busy from '../../Busy';
import { getRefWidth } from '../../../utils/getRefWidth';
import { useResourceUploadContext } from './ResourceUploadContext';

// Everything else comes from ResourceUploadContext; these are built by
// ResourceUploadStep itself.
export interface IResourceRecordPanelProps {
  // The recorder's finish: the wizard's finish, wrapped to set `cancelled`.
  finish: (mediaRemoteIds?: string[]) => Promise<void>;
  setHasSubmittableContent: (value: boolean) => void;
  // For the step's Upload | Record toggle, which blocks Upload mid-recording.
  onRecordingChange: (isRecording: boolean) => void;
}

/**
 * The add-resource wizard's Record source: speaker and recorder. Mounted only
 * while the step's toggle is on Record, so its state starts fresh each time.
 */
export function ResourceRecordPanel({
  finish,
  setHasSubmittableContent,
  onRecordingChange,
}: IResourceRecordPanelProps) {
  const {
    active,
    artifactId,
    defaultFilename,
    speaker,
    onSpeaker,
    uploadType,
    pendingRestore,
    beforeUpload,
    controlsRef,
    onStartRecording,
  } = useResourceUploadContext();
  const { startSave } = useContext(UnsavedContext).state;
  const [busy, setBusy] = useState(false);
  // Trust a preselected speaker (may have been a rights "Do later")
  const [hasRights, setHasRights] = useState(() => Boolean(speaker?.trim()));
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
    updateDialogWidth();
    window.addEventListener('resize', updateDialogWidth);
    return () => window.removeEventListener('resize', updateDialogWidth);
  }, [active, updateDialogWidth]);

  useEffect(() => {
    controlsRef.current.handleAddOrSave = () => startSave(myToolId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlsRef]);

  return (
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
            onRecordingChange(isRecording);
            if (isRecording) onStartRecording?.();
          }}
          pendingRestore={pendingRestore}
          uploadType={uploadType}
          beforeUpload={beforeUpload}
        />
      </Box>
    </Box>
  );
}

export default ResourceRecordPanel;
