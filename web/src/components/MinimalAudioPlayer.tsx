import { useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import {
  Box,
  Button,
  CircularProgress,
  IconButton,
  Slider,
  Stack,
  SxProps,
  Typography,
} from '@mui/material';
import PlayArrow from '@mui/icons-material/PlayArrow';
import Pause from '@mui/icons-material/Pause';
import { IMediaActionsStrings } from '../model';
import { mediaActionsSelector } from '../selector';
import { LightTooltip } from '../control/LightTooltip';
import { Duration } from '../control/Duration';
import { useLazyAudio } from '../utils/useLazyAudio';
import { LazyAudioStatus } from '../utils/lazyAudioStatus';
import type { TimeRange } from '../control/formatTime';
import { nextPlaybackSpeed } from '../utils/playbackSpeeds';

interface IProps {
  srcMediaId: string;
  clip?: TimeRange;
  onFinish?: () => void;
  /** Show a button that cycles the playback speed. */
  allowSpeed?: boolean;
  sx?: SxProps;
}

/**
 * A play/pause button and a position slider for one media file, or a clip of
 * one. Nothing is downloaded until the first play, and only one player (across
 * the app, via audioManager) plays at a time.
 */
export function MinimalAudioPlayer({
  srcMediaId,
  clip,
  onFinish,
  allowSpeed,
  sx = [],
}: IProps) {
  const [speed, setSpeed] = useState(1);
  const player = useLazyAudio({
    mediaId: srcMediaId,
    clip,
    onFinish,
    playbackRate: speed,
  });
  const playing = player.status === LazyAudioStatus.Playing;
  const tm: IMediaActionsStrings = useSelector(
    mediaActionsSelector,
    shallowEqual
  );

  const handleSeek = (_: Event, value: number | number[]) =>
    player.seek(Array.isArray(value) ? value[0] : value);

  return (
    <Stack
      direction="row"
      sx={[{ alignItems: 'center', width: '100%', gap: 1.5 }, ...[sx].flat()]}
    >
      <LightTooltip title={playing ? tm.pause : tm.play}>
        <IconButton
          data-testid="play-pause"
          aria-label={playing ? tm.pause : tm.play}
          onClick={player.toggle}
          sx={{ p: 0, flexShrink: 0, width: 44, height: 44 }}
        >
          {player.status === LazyAudioStatus.Loading ? (
            <CircularProgress data-testid="loading" size={30} color="inherit" />
          ) : playing ? (
            <Pause fontSize="large" />
          ) : (
            <PlayArrow fontSize="large" />
          )}
        </IconButton>
      </LightTooltip>
      <Box sx={{ flex: 1, minWidth: 0, position: 'relative' }}>
        {player.length > 0 && (
          <Typography
            component="div"
            sx={{
              position: 'absolute',
              right: 0,
              bottom: '100%',
              fontSize: '0.7rem',
              lineHeight: 1,
            }}
          >
            <Duration seconds={player.position} />
            {' / '}
            <Duration seconds={player.length} />
          </Typography>
        )}
        <Slider
          size="small"
          value={Math.min(player.position, player.length)}
          min={0}
          max={player.length}
          step={0.01}
          disabled={player.length <= 0}
          onChange={handleSeek}
          sx={{
            display: 'block',
            color: 'text.secondary',
            py: 0.5,
            touchAction: 'pan-y',
            '&.Mui-disabled': { color: 'custom.disabledText', opacity: 0.6 },
          }}
        />
      </Box>
      {allowSpeed && (
        <LightTooltip title={tm.playbackSpeed}>
          <Button
            data-testid="playback-speed"
            size="small"
            color="inherit"
            onClick={() => setSpeed(nextPlaybackSpeed(speed))}
            sx={{ minWidth: 0, flexShrink: 0, px: 0.5 }}
          >
            {tm.playbackSpeedValue.replace('{0}', String(speed))}
          </Button>
        </LightTooltip>
      )}
    </Stack>
  );
}

export default MinimalAudioPlayer;
