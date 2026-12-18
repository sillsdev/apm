import { act, render } from '@testing-library/react';

const mockShowMessage = jest.fn();
jest.mock('../hoc/SnackBar', () => ({
  AlertSeverity: { Error: 'error' },
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({ microphoneListFailed: 'Could not list microphones' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({
  sharedSelector: jest.fn(),
  wsAudioPlayerSelector: jest.fn(),
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: () => ['reporter', jest.fn()],
}));
const mockLogError = jest.fn();
jest.mock('../utils/logErrorService', () => ({
  Severity: { info: 'info', error: 'error' },
  logError: (...args: unknown[]) => mockLogError(...args),
}));

import { MicrophoneDialog } from './MicrophoneDialog';

describe('MicrophoneDialog (TT-7901)', () => {
  const saved = navigator.mediaDevices;
  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: saved,
      configurable: true,
    });
  });

  it('reports a failure to list microphones to the user and to Bugsnag', async () => {
    const failure = new Error('enumerate failed');
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { enumerateDevices: () => Promise.reject(failure) },
      configurable: true,
    });

    render(
      <MicrophoneDialog
        microphoneId=""
        onCancel={jest.fn()}
        onConfirm={jest.fn()}
      />
    );
    await act(async () => {});

    expect(mockShowMessage).toHaveBeenCalledWith(
      'Could not list microphones',
      'error'
    );
    expect(mockLogError).toHaveBeenCalledWith('error', 'reporter', failure);
  });
});
