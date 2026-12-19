/** @jest-environment jsdom */
// TT-7913: the panel shows a run's progress when known (desktop startup ITFs
// share one bar), and an indeterminate bar otherwise.
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('../../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', snagId: '' },
  OrbitNetworkErrorRetries: 5,
  isElectron: true,
}));
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../control/Button', () => ({
  Button: (props: { id?: string; children?: unknown; disabled?: boolean }) => (
    <button id={props.id} disabled={props.disabled}>
      {props.children as string}
    </button>
  ),
}));
jest.mock('../../selector', () => ({ importSelector: {}, sharedSelector: {} }));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    importSyncUp: 'Syncing offline changes',
    importPending: 'Import In Progress...',
    cancel: 'Cancel',
  }),
  shallowEqual: jest.fn(),
}));

import { ItfReconnectStatus } from './ItfReconnectStatus';

const props = {
  onCancel: jest.fn(),
  onRetry: jest.fn(),
  onClose: jest.fn(),
};

describe('ItfReconnectStatus progress (TT-7913)', () => {
  it('fills the bar to the run’s progress', () => {
    render(<ItfReconnectStatus status="uploading" progress={55} {...props} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '55'
    );
  });

  it('shows an indeterminate bar when the run gives no progress', () => {
    render(<ItfReconnectStatus status="uploading" {...props} />);
    expect(screen.getByRole('progressbar')).not.toHaveAttribute(
      'aria-valuenow'
    );
  });
});

// Decision 2026-12-18: the app is blocked for the whole catch-up run.
describe('ItfReconnectStatus blocks the app while running', () => {
  beforeEach(() => jest.clearAllMocks());

  it('is a modal dialog while running', () => {
    render(<ItfReconnectStatus status="exporting" {...props} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('does not close on Escape', () => {
    render(<ItfReconnectStatus status="uploading" {...props} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(props.onCancel).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('disables Cancel once applying', () => {
    render(<ItfReconnectStatus status="applying" {...props} />);
    expect(screen.getByText('Cancel')).toBeDisabled();
  });

  it('is the small panel, not a dialog, once finished', () => {
    render(<ItfReconnectStatus status="sent" {...props} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
