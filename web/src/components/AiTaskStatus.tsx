import { LinearProgress, Stack, Typography } from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import { ITranscriberStrings } from '../model';
import { transcriberSelector } from '../selector';
import { aeroProgressPercent } from '../business/asr/aeroTranscriptionPoll';
import { asrPollStateLabel } from '../business/asr/asrPollStateLabel';
import { AeroAudioTaskStatus } from '../utils/aeroAudioTaskPoll';

interface AiTaskStatusProps {
  status?: AeroAudioTaskStatus;
}

/** The Aero task's state and progress, as speech recognition shows them. */
export default function AiTaskStatus({ status }: AiTaskStatusProps) {
  const t: ITranscriberStrings = useSelector(transcriberSelector, shallowEqual);
  if (!status) return null;
  const progress = status.progress;
  return (
    <Stack spacing={0.5} sx={{ width: '100%', alignItems: 'center' }}>
      {progress && progress.total > 0 && (
        <>
          <LinearProgress
            id="ai-task-progress"
            variant="determinate"
            value={aeroProgressPercent(progress)}
            sx={{ width: '100%' }}
          />
          <Typography id="ai-task-progress-count">
            {progress.completed}/{progress.total}
          </Typography>
        </>
      )}
      <Typography id="ai-task-state">
        {asrPollStateLabel(status.state, t)}
      </Typography>
    </Stack>
  );
}
