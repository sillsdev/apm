import { nextPlaybackSpeed, PLAYBACK_SPEEDS } from './playbackSpeeds';

describe('nextPlaybackSpeed', () => {
  it.each([
    [1, 1.25],
    [1.75, 2],
    [2, 3],
    [1.1, 1.25],
  ])('from %sx steps up to %sx', (from, to) => {
    expect(nextPlaybackSpeed(from)).toBe(to);
  });

  it('wraps from the fastest back to the slowest', () => {
    expect(nextPlaybackSpeed(PLAYBACK_SPEEDS[PLAYBACK_SPEEDS.length - 1])).toBe(
      PLAYBACK_SPEEDS[0]
    );
  });

  it('from below the slowest steps to the slowest', () => {
    expect(nextPlaybackSpeed(0)).toBe(PLAYBACK_SPEEDS[0]);
  });
});
