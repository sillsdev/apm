import { LinearProgress, Stack, Typography } from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import { IWsAudioPlayerStrings } from '../model';
import { wsAudioPlayerSelector } from '../selector';
import { aeroProgressPercent } from '../business/asr/aeroTranscriptionPoll';
import { AeroAudioTaskStatus, AI_TASK_BUSY } from '../utils/aeroAudioTaskPoll';

/** Localized label for an Aero task state; unknown states read as waiting. */
export function aiTaskStateLabel(
  state: string | undefined,
  t: IWsAudioPlayerStrings
): string {
  switch ((state ?? '').trim().toUpperCase()) {
    case 'STARTED':
      return t.aiTaskStarted;
    case 'SUCCESS':
      return t.aiTaskSuccess;
    case AI_TASK_BUSY:
      return t.aiTaskBusy;
    default:
      return t.aiTaskPending;
  }
}

interface AiTaskStatusProps {
  status?: AeroAudioTaskStatus;
}

/** The Aero task's state and progress, as speech recognition shows them. */
export default function AiTaskStatus({ status }: AiTaskStatusProps) {
  const t: IWsAudioPlayerStrings = useSelector(
    wsAudioPlayerSelector,
    shallowEqual
  );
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
        {aiTaskStateLabel(status.state, t)}
      </Typography>
    </Stack>
  );
}
