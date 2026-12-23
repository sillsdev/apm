const mockFetchMediaUrl = jest.fn();
const mockSaveStreamedCopy = jest.fn();
const mockMediaState = {
  status: 2,
  error: null,
  url: 'https://s3.example/a.ogg?sig=1',
  id: 'media-1',
  remoteId: '42',
  cancelled: false,
};

jest.mock('../../crud', () => ({
  MediaSt: { IDLE: 0, PENDING: 1, FETCHED: 2, ERROR: 3 },
  useFetchMediaUrl: () => ({
    fetchMediaUrl: mockFetchMediaUrl,
    mediaState: mockMediaState,
    saveStreamedCopy: mockSaveStreamedCopy,
  }),
}));
jest.mock('../../context/useGlobal', () => ({
  useGlobal: () => [undefined, jest.fn()],
}));
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({ fileNotFound: 'not found' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../selector', () => ({ sharedSelector: jest.fn() }));

import { act, fireEvent, render, screen } from '@testing-library/react';
import { usePassagePlayback } from './usePassagePlayback';

function Player({ mediaId }: { mediaId: string }) {
  const { toggle, audio } = usePassagePlayback(mediaId);
  return (
    <div data-testid={`player-${mediaId}`}>
      <button onClick={toggle}>{`play ${mediaId}`}</button>
      {audio}
    </div>
  );
}

describe('usePassagePlayback', () => {
  beforeAll(() => {
    // jsdom has no media playback.
    jest
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());
    jest
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => undefined);
  });

  beforeEach(() => {
    mockFetchMediaUrl.mockReset();
    mockSaveStreamedCopy.mockReset();
  });

  it('streams the take when play is pressed', () => {
    render(<Player mediaId="media-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'play media-1' }));

    expect(mockFetchMediaUrl).toHaveBeenCalledWith({
      id: 'media-1',
      stream: true,
    });
  });

  it('saves the device copy once the take has played to the end', () => {
    const { container } = render(<Player mediaId="media-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'play media-1' }));
    expect(mockSaveStreamedCopy).not.toHaveBeenCalled();

    act(() => {
      container.querySelector('audio')?.dispatchEvent(new Event('ended'));
    });

    expect(mockSaveStreamedCopy).toHaveBeenCalled();
  });

  it('saves the device copy when another passage starts playing', () => {
    render(
      <>
        <Player mediaId="media-1" />
        <Player mediaId="media-2" />
      </>
    );
    fireEvent.click(screen.getByRole('button', { name: 'play media-1' }));
    mockSaveStreamedCopy.mockReset();

    fireEvent.click(screen.getByRole('button', { name: 'play media-2' }));

    expect(mockSaveStreamedCopy).toHaveBeenCalled();
  });

  it('saves the device copy when the player goes away', () => {
    const { unmount } = render(<Player mediaId="media-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'play media-1' }));
    mockSaveStreamedCopy.mockReset();

    unmount();

    expect(mockSaveStreamedCopy).toHaveBeenCalled();
  });
});
