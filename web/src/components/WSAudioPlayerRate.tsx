import React, { useContext, useEffect, useRef } from 'react';
import { Grid, Box, IconButton, SxProps } from '@mui/material';
import { FaAngleDoubleUp, FaAngleDoubleDown } from 'react-icons/fa';
import type { IconBaseProps } from 'react-icons/lib';
import { IosSlider } from '../control/IosSlider';
import { LightTooltip } from '../control/LightTooltip';
import { IWsAudioPlayerStrings } from '../model';
import { useSelector } from 'react-redux';
import { wsAudioPlayerSelector } from '../selector';
import { shallowEqual } from 'react-redux';
import { HotKeyContext } from '../context/HotKeyContext';

const AngleDoubleUp = FaAngleDoubleUp as unknown as React.FC<IconBaseProps>;
const AngleDoubleDown = FaAngleDoubleDown as unknown as React.FC<IconBaseProps>;

const toolbarProp = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyItems: 'flex-start',
  display: 'flex',
} as SxProps;

// TT-7986: steps between 1x and 2x, because 2x was too fast to be the next step.
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];
const MIN_SPEED = SPEEDS[0];
const MAX_SPEED = SPEEDS[SPEEDS.length - 1];
const SPEED_MARKS = SPEEDS.map((value) => ({ value }));
const SLOWER_KEY = 'F4,CTRL+4';
const FASTER_KEY = 'F5,CTRL+5';

interface IProps {
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  recording: boolean;
  /** When false, claim no keyboard shortcuts (see WSAudioPlayer's hotkeys). */
  hotkeys?: boolean;
}

function WSAudioPlayerRate(props: IProps) {
  const { playbackRate, setPlaybackRate, recording, hotkeys = true } = props;
  const playbackRateRef = useRef(playbackRate);
  const { subscribe, unsubscribe, localizeHotKey } =
    useContext(HotKeyContext).state;
  const t: IWsAudioPlayerStrings = useSelector(
    wsAudioPlayerSelector,
    shallowEqual
  );

  useEffect(() => {
    playbackRateRef.current = playbackRate;
  }, [playbackRate]);

  const handleSliderChange = (event: Event, value: number | number[]) => {
    if (Array.isArray(value)) value = value[0]; //won't be
    setPlaybackRate(value);
  };

  const handleFaster = () => {
    if (playbackRateRef.current === MAX_SPEED || recording) return false;
    setPlaybackRate(
      SPEEDS.find((s) => s > playbackRateRef.current) ?? MAX_SPEED
    );
    return true;
  };

  const handleSlower = () => {
    if (playbackRateRef.current === MIN_SPEED || recording) return false;
    setPlaybackRate(
      SPEEDS.filter((s) => s < playbackRateRef.current).pop() ?? MIN_SPEED
    );
    return true;
  };
  useEffect(() => {
    if (!hotkeys) return;
    const keys = [
      { key: SLOWER_KEY, cb: handleSlower },
      { key: FASTER_KEY, cb: handleFaster },
    ];
    keys.forEach((k) => subscribe(k.key, k.cb));
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      keys.forEach((k) => unsubscribe(k.key));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotkeys]);
  return (
    <>
      <Grid>
        <Box sx={toolbarProp}>
          <>
            <LightTooltip
              id="wsAudioSlowerTip"
              title={t.slowerTip.replace('{0}', localizeHotKey(SLOWER_KEY))}
            >
              <span>
                <IconButton
                  id="wsAudioSlower"
                  onClick={handleSlower}
                  disabled={playbackRate === MIN_SPEED || recording}
                >
                  <AngleDoubleDown fontSize="small" />{' '}
                </IconButton>
              </span>
            </LightTooltip>
            <IosSlider
              id="wsAudioPlaybackSpeed"
              aria-label="ios slider"
              value={playbackRate}
              step={null}
              marks={SPEED_MARKS}
              min={MIN_SPEED}
              max={MAX_SPEED}
              valueLabelDisplay="on"
              getAriaValueText={(value) => `${value}x`}
              valueLabelFormat={(value) => `${value}x`}
              onChange={handleSliderChange}
            />
            <LightTooltip
              id="wsAudioFasterTip"
              title={t.fasterTip.replace('{0}', localizeHotKey(FASTER_KEY))}
            >
              <span>
                <IconButton
                  id="wsAudioFaster"
                  onClick={handleFaster}
                  disabled={playbackRate === MAX_SPEED || recording}
                >
                  <AngleDoubleUp fontSize="small" />{' '}
                </IconButton>
              </span>
            </LightTooltip>
          </>
        </Box>
      </Grid>
    </>
  );
}

export default WSAudioPlayerRate;
