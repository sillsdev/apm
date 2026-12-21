import { fireEvent, render, screen } from '@testing-library/react';
import { MinimalAudioPlayer } from './MinimalAudioPlayer';
import type { LazyAudio, UseLazyAudioProps } from '../utils/useLazyAudio';
import { LazyAudioStatus } from '../utils/lazyAudioStatus';

// Playback itself is useLazyAudio's job (see useLazyAudio.test.ts); these tests
// cover what the player shows and wires up.
let mockPlayer: LazyAudio;
let mockPlayerProps: UseLazyAudioProps | undefined;
jest.mock('../utils/useLazyAudio', () => ({
  useLazyAudio: (props: UseLazyAudioProps) => {
    mockPlayerProps = props;
    return mockPlayer;
  },
}));

jest.mock('../selector', () => ({
  mediaActionsSelector: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    play: 'Play',
    pause: 'Pause',
    playbackSpeed: 'Playback speed',
    playbackSpeedValue: '{0}x',
  }),
  shallowEqual: jest.fn(),
}));

const player = (overrides: Partial<LazyAudio> = {}): LazyAudio => ({
  status: LazyAudioStatus.Idle,
  position: 0,
  length: 0,
  play: jest.fn(),
  pause: jest.fn(),
  toggle: jest.fn(),
  seek: jest.fn(),
  ...overrides,
});

describe('<MinimalAudioPlayer />', () => {
  beforeEach(() => {
    mockPlayer = player();
    mockPlayerProps = undefined;
  });

  it('passes the media, clip and onFinish to the hook', () => {
    const onFinish = jest.fn();
    render(
      <MinimalAudioPlayer
        srcMediaId="m1"
        clip={{ start: 2, end: 9 }}
        onFinish={onFinish}
      />
    );
    expect(mockPlayerProps).toEqual({
      mediaId: 'm1',
      clip: { start: 2, end: 9 },
      onFinish,
      playbackRate: 1,
    });
  });

  it('shows a play button and a disabled slider before anything loads', () => {
    render(<MinimalAudioPlayer srcMediaId="m1" />);

    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('slider')).toBeDisabled();
    expect(screen.queryByText(/\d:\d\d/)).not.toBeInTheDocument();
    expect(document.querySelectorAll('time')).toHaveLength(0);
  });

  it('the play button toggles playback', () => {
    render(<MinimalAudioPlayer srcMediaId="m1" />);
    fireEvent.click(screen.getByTestId('play-pause'));
    expect(mockPlayer.toggle).toHaveBeenCalled();
  });

  it('shows a spinner in place of the play icon while loading', () => {
    mockPlayer = player({ status: LazyAudioStatus.Loading });
    render(<MinimalAudioPlayer srcMediaId="m1" />);
    expect(screen.getByTestId('loading')).toBeInTheDocument();
  });

  it('shows pause while playing, and the clip position and length', () => {
    mockPlayer = player({
      status: LazyAudioStatus.Playing,
      position: 65,
      length: 125,
    });
    render(<MinimalAudioPlayer srcMediaId="m1" />);

    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('slider')).not.toBeDisabled();
    expect(screen.getByRole('slider')).toHaveValue('65');
    expect(screen.getByText('1:05')).toBeInTheDocument();
    expect(screen.getByText('2:05')).toBeInTheDocument();
  });

  it('moving the slider seeks within the clip', () => {
    mockPlayer = player({ position: 10, length: 30 });
    render(<MinimalAudioPlayer srcMediaId="m1" />);

    fireEvent.change(screen.getByRole('slider'), { target: { value: 12 } });

    expect(mockPlayer.seek).toHaveBeenLastCalledWith(12);
  });

  it('has no speed button unless allowSpeed', () => {
    render(<MinimalAudioPlayer srcMediaId="m1" />);
    expect(screen.queryByTestId('playback-speed')).toBeNull();
  });

  it('the speed button steps the playback speed', () => {
    render(<MinimalAudioPlayer srcMediaId="m1" allowSpeed />);
    const button = screen.getByTestId('playback-speed');
    expect(button).toHaveTextContent('1x');

    fireEvent.click(button);

    expect(button).toHaveTextContent('1.25x');
    expect(mockPlayerProps?.playbackRate).toBe(1.25);
  });
});
