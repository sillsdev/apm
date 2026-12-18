import { Stack, Box } from '@mui/material';
import MediaRecord from './MediaRecord';
import { ActionRow, Button, rowSx } from '../control';
import { ISharedStrings } from '../model';
import { shallowEqual, useSelector } from 'react-redux';
import { sharedSelector } from '../selector';
import { VernacularTag } from '../crud';
import { useRef, useState, useEffect, useCallback } from 'react';
import { getRefWidth } from '../utils/getRefWidth';

const SAVING_OPACITY = 0.5;

interface IProps {
  recToolId: string;
  titleId: string;
  passageId: string | undefined;
  planId: string | undefined;
  defaultFilename: string;
  mediaId?: string;
  autoStart?: boolean;
  canSave: boolean;
  /** While the take uploads, the recorder and Cancel/Save are locked (TT-5532). */
  saving?: boolean;
  onMyRecording: (recording: boolean) => void;
  handleSetCanSave: (canSave: boolean) => void;
  afterUploadCb: (mediaId: string | undefined) => Promise<void>;
  pendingRestore?: import('../store/upload/pendingMediaUploads').PendingRestoreInput;
  setStatusText: (status: string) => void;
  onCancel?: () => void;
  onSave?: () => void;
}

export default function TitleRecord(props: IProps) {
  const {
    recToolId,
    titleId,
    passageId,
    planId,
    defaultFilename,
    mediaId,
    onMyRecording,
    afterUploadCb,
    pendingRestore,
    canSave,
    saving = false,
    handleSetCanSave,
    setStatusText,
    onCancel,
    onSave,
  } = props;
  const [stackWidth, setStackWidth] = useState<number>(0);
  const stackRef = useRef<HTMLDivElement>(null);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);

  const updateStackWidth = useCallback(() => {
    setStackWidth(getRefWidth(stackRef));
  }, []);

  useEffect(() => {
    updateStackWidth();
    window.addEventListener('resize', updateStackWidth);
    return () => window.removeEventListener('resize', updateStackWidth);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stackRef.current]);

  return (
    <Stack ref={stackRef} direction="column" spacing={2}>
      <Box inert={saving} sx={saving ? { opacity: SAVING_OPACITY } : undefined}>
        <MediaRecord
          toolId={recToolId}
          passageId={passageId}
          planId={planId}
          artifactId={passageId !== undefined ? VernacularTag : titleId}
          onRecording={onMyRecording}
          defaultFilename={defaultFilename}
          mediaId={mediaId}
          allowWave={false}
          setCanSave={handleSetCanSave}
          setStatusText={setStatusText}
          afterUploadCb={afterUploadCb}
          pendingRestore={pendingRestore}
          height={200}
          width={stackWidth}
          allowDeltaVoice={true}
          allowNoNoise={false}
          autoStart={false}
          recordBlocked={saving}
          hotkeys={!saving}
        />
      </Box>
      <ActionRow>
        <Box sx={rowSx}>
          <Button disabled={saving} onClick={onCancel}>
            {ts.cancel}
          </Button>
          <Button
            color="primary"
            disabled={!canSave || saving}
            onClick={onSave}
          >
            {ts.save}
          </Button>
        </Box>
      </ActionRow>
    </Stack>
  );
}
