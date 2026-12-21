import { fireEvent, render } from '@testing-library/react';
import { HotKeyProvider } from '../context/HotKeyContext';
import WSAudioPlayerRate from './WSAudioPlayerRate';

jest.mock('react-redux', () => ({
  useSelector: () => ({ fasterTip: 'Faster {0}', slowerTip: 'Slower {0}' }),
  shallowEqual: jest.fn(),
}));

// The real module loads the whole catch-up path; no run is active here.
jest.mock('../utils/itfReconnectRun', () => ({
  getItfReconnectStatus: () => undefined,
  isItfRunning: () => false,
}));

const button = (id: string) => document.getElementById(id) as HTMLElement;

const renderRate = (playbackRate: number) => {
  const setPlaybackRate = jest.fn();
  render(
    <HotKeyProvider>
      <WSAudioPlayerRate
        playbackRate={playbackRate}
        setPlaybackRate={setPlaybackRate}
        recording={false}
      />
    </HotKeyProvider>
  );
  return setPlaybackRate;
};

describe('WSAudioPlayerRate', () => {
  it.each([
    [1, 1.25],
    [1.75, 2],
    [2, 3],
    [1.1, 1.25],
  ])('faster from %sx steps to %sx', (from, to) => {
    const setPlaybackRate = renderRate(from);
    fireEvent.click(button('wsAudioFaster'));
    expect(setPlaybackRate).toHaveBeenCalledWith(to);
  });

  it.each([
    [2, 1.75],
    [1.25, 1],
    [1, 0.75],
    [1.1, 1],
  ])('slower from %sx steps to %sx', (from, to) => {
    const setPlaybackRate = renderRate(from);
    fireEvent.click(button('wsAudioSlower'));
    expect(setPlaybackRate).toHaveBeenCalledWith(to);
  });

  it('disables faster at 3x', () => {
    renderRate(3);
    expect(button('wsAudioFaster')).toBeDisabled();
  });

  it('disables slower at 0.5x', () => {
    renderRate(0.5);
    expect(button('wsAudioSlower')).toBeDisabled();
  });
});
