import { useEffect } from 'react';
import { Box, CircularProgress, IconButton } from '@mui/material';
import { Pause, PlayArrow } from '@mui/icons-material';
import { shallowEqual, useSelector } from 'react-redux';
import { IMediaTitleStrings } from '../../model';
import { mediaTitleSelector } from '../../selector';
import { usePassagePlayback } from './usePassagePlayback';

const buttonSize = 32;

interface IProps {
  mediaId: string;
  /** Whether the ring should be shown always or only when playing */
  ring?: 'always' | 'playing';
  /** Is the control disabled or not. */
  disabled?: boolean;
}

export function PassagePlayButton({
  mediaId,
  ring = 'always',
  disabled = false,
}: IProps) {
  const { playing, loading, progress, toggle, audio } =
    usePassagePlayback(mediaId);

  useEffect(() => {
    if (disabled && playing) toggle();
    // toggle is a new function every render; playing is the signal to pause
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, playing]);
  const t: IMediaTitleStrings = useSelector(mediaTitleSelector, shallowEqual);
  const showRing = ring === 'always' || playing;

  return (
    <Box
      sx={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        width: buttonSize,
        height: buttonSize,
      }}
    >
      {showRing ? (
        <>
          <CircularProgress
            variant="determinate"
            value={100}
            size={buttonSize}
            thickness={3}
            sx={{ position: 'absolute', color: 'grey.300' }}
          />
          <CircularProgress
            variant="determinate"
            value={progress}
            size={buttonSize}
            thickness={3}
            sx={{ position: 'absolute', color: 'primary.main' }}
          />
        </>
      ) : null}
      {loading ? (
        <CircularProgress size={20} />
      ) : (
        <IconButton
          data-testid="play-button"
          aria-label={t.playPause}
          title={t.playPause}
          disabled={disabled}
          onClick={toggle}
          sx={{ width: buttonSize, height: buttonSize, color: 'custom.black' }}
        >
          {playing ? (
            <Pause fontSize="small" />
          ) : (
            <PlayArrow fontSize="small" />
          )}
        </IconButton>
      )}
      {audio}
    </Box>
  );
}
