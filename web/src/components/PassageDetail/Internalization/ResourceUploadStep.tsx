import { useRef, useState } from 'react';
import { Box, DialogActions, Typography } from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import MediaUploadContent, {
  type MediaUploadControlsRef,
} from '../../MediaUploadContent';
import ResourceRecordPanel from './ResourceRecordPanel';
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
 * The add-resource wizard's step-1 body, embedded (no dialog of its own) so the
 * wizard shows/hides it as a step and it stays mounted across the flow — a
 * recorded take survives Next→Back. Drives the shared useMediaUpload pipeline
 * directly (the standalone dialog path is Uploader). Reads its inputs from
 * ResourceUploadContext.
 *
 * Layout: source (file picker, or Upload | Record for audio), then the resource
 * fields (`metaData`), then one footer. The fields and footer are siblings of
 * the source, so switching Upload ↔ Record never remounts them.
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
    deferred,
  } = useResourceUploadContext();
  const tu: IMediaUploadStrings = useSelector(
    mediaUploadSelector,
    shallowEqual
  );
  const tr: IPassageDetailArtifactsStrings = useSelector(
    resourceSelector,
    shallowEqual
  );

  // The active source registers its submit here. When deferred, the wizard's
  // ref is used so SelectSections can fire the held upload later.
  const localControlsRef = useRef<MediaUploadControlsRef>({
    handleAddOrSave: null,
    handleCancel: null,
  });
  const controlsRef = deferred?.controlsRef ?? localControlsRef;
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

  const handleSubmit =
    deferred?.onNext ?? (() => controlsRef.current.handleAddOrSave?.());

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
        {isAddingAudioResource ? (
          <ResourceRecordPanel
            uploadMethod={uploadMedia}
            finish={recordFinish}
            controlsRef={controlsRef}
            setHasSubmittableContent={setHasSubmittableContent}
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
          {deferred ? tr.next : tu.upload}
        </Button>
      </DialogActions>
    </Box>
  );
}

export default ResourceUploadStep;
