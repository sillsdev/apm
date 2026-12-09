import { useState } from 'react';
import { Box, DialogActions, Typography } from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import MediaUploadContent from '../../MediaUploadContent';
import ResourceRecordPanel from './ResourceRecordPanel';
import UploadRecordToggle, { AudioAddMode } from './UploadRecordToggle';
import { useMediaUpload } from '../../../crud';
import { splitFaithbridgeValue } from '../../../utils/contentType';
import { UploadType } from '../../UploadType';
import { useResourceUploadContext } from './ResourceUploadContext';
import { Button } from '../../../control';
import {
  IMediaUploadStrings,
  IPassageDetailArtifactsStrings,
} from '../../../model';
import { mediaUploadSelector, resourceSelector } from '../../../selector';

/**
 * The add-resource wizard's step-1 body, embedded so the
 * wizard shows/hides it as a step and it stays mounted across the flow — a
 * recorded take survives Next→Back.
 */
export function ResourceUploadStep() {
  const {
    isAddingAudioResource,
    uploadType,
    artifactId,
    speaker,
    eafUrl,
    inValue,
    ready,
    validationMessage,
    metaData,
    finish,
    beforeUpload,
    cancelled,
    pendingRestore,
    onFiles,
    controlsRef,
    onNext,
  } = useResourceUploadContext();
  const tu: IMediaUploadStrings = useSelector(
    mediaUploadSelector,
    shallowEqual
  );
  const tr: IPassageDetailArtifactsStrings = useSelector(
    resourceSelector,
    shallowEqual
  );

  const [mode, setMode] = useState(AudioAddMode.Upload);
  // Blocks switching to Upload while a recording is in progress.
  const [isRecording, setIsRecording] = useState(false);
  // Whether the active source has content to submit. The footer combines it
  // with `ready`, the wizard's own form validity (title; one general resource
  // at a time).
  const [hasSubmittableContent, setHasSubmittableContent] = useState(false);

  // A Faithbridge link arrives as `url||transcript` in inValue; split it here
  const faithbridge =
    uploadType === UploadType.FaithbridgeLink && inValue
      ? splitFaithbridgeValue(inValue)
      : undefined;
  const effectiveInValue = faithbridge ? faithbridge.url : inValue;

  const uploadMedia = useMediaUpload({
    fields: {
      artifactId,
      performedBy: speaker,
      eafUrl,
      transcription: faithbridge?.transcription,
    },
    uploadType,
    pendingRestore,
    finish,
    cancelled,
    beforeUpload,
    versionFilenames: true,
  });

  const recordFinish = async (mediaRemoteIds?: string[]) => {
    cancelled.current = !mediaRemoteIds?.length;
    await finish?.(mediaRemoteIds);
  };

  const handleModeChange = (nextMode: AudioAddMode) => {
    if (isRecording && nextMode === AudioAddMode.Upload) return;
    onFiles?.([]);
    setHasSubmittableContent(false);
    setMode(nextMode);
  };

  const handleSubmit =
    onNext ?? (() => controlsRef.current.handleAddOrSave?.());

  return (
    <Box
      sx={{
        width: '100%',
        // Must grow via flex, not height:100%, because the dialog paper has only a min-height
        flex: '1 1 auto',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        {isAddingAudioResource && (
          <UploadRecordToggle
            mode={mode}
            onModeChange={handleModeChange}
            disableUpload={isRecording}
          />
        )}
        {isAddingAudioResource && mode === AudioAddMode.Record ? (
          <ResourceRecordPanel
            finish={recordFinish}
            setHasSubmittableContent={setHasSubmittableContent}
            onRecordingChange={setIsRecording}
          />
        ) : (
          <MediaUploadContent
            embedded
            uploadType={uploadType}
            controlsRef={controlsRef}
            onSaveDisabled={(disabled) => setHasSubmittableContent(!disabled)}
            multiple
            uploadMethod={uploadMedia}
            speaker={speaker}
            onFiles={onFiles}
            inValue={effectiveInValue}
            // Deferred: the file uploads later from SelectSections and must
            // still show if the user steps Back here.
            keepFilesAfterSubmit={Boolean(onNext)}
          />
        )}
        {metaData}
      </Box>
      {/* Padding/margins match the other wizard steps' ActionRow. */}
      <DialogActions sx={{ p: 0, pb: 1 }}>
        {validationMessage && (
          <Typography
            variant="body2"
            color="error"
            sx={{ mr: 1, textAlign: 'right' }}
          >
            {validationMessage}
          </Typography>
        )}
        <Button
          id="uploadSave"
          onClick={handleSubmit}
          variant="contained"
          color="primary"
          disabled={ready === false || !hasSubmittableContent}
          sx={{ m: 0, minWidth: '96px' }}
        >
          {onNext ? tr.next : tu.upload}
        </Button>
      </DialogActions>
    </Box>
  );
}

export default ResourceUploadStep;
