/**
 * @jest-environment jsdom
 *
 * TT-7913: on web the provider registers the catch-up runner, so a reconnect
 * asks it instead of replaying, and the import's change report opens in
 * ImportTab (Q11) until the user closes it.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

jest.mock('../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', snagId: '' },
  OrbitNetworkErrorRetries: 5,
  isElectron: false,
}));
jest.mock('../selector', () => ({ importSelector: {}, sharedSelector: {} }));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    importSyncUp: 'Syncing offline changes',
    importPending: 'Import In Progress...',
    itfReconnectSent: 'Sent.',
    cancel: 'Cancel',
    close: 'Close',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('./TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { TokenContext: React.createContext(undefined) };
});
jest.mock('../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  logError: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));
jest.mock('../utils/infoMsg', () => ({ infoMsg: (e: Error) => e }));
jest.mock('../crud/useOfflnProjRead', () => ({
  useOfflnProjRead: () => jest.fn(),
}));
jest.mock('../utils/useDataChanges', () => ({
  useDataChanges: () => jest.fn(async () => undefined),
}));
jest.mock('../crud/orbitReset', () => ({
  orbitReset: jest.fn(async () => undefined),
}));
jest.mock('../store/importexport/exportReconnectItf', () => ({
  exportReconnectItf: jest.fn(),
}));
jest.mock('../store/importexport/uploadItfSync', () => ({
  uploadItfSync: jest.fn(async () => '[{"type":"passage"}]'),
}));
jest.mock('./webCatchUpRunner', () => ({
  webCatchUpRunnerParts: ({
    showReport,
  }: {
    showReport: (report: string) => void;
  }) => ({
    checkDue: jest.fn(async () => true),
    exportItf: jest.fn(async () => ({
      buffer: new Uint8Array([1]),
      fileName: 'sync.itf',
      records: [],
    })),
    settleImport: jest.fn(async (_file: unknown, report: string) =>
      showReport(report)
    ),
    afterSent: jest.fn(async () => undefined),
  }),
}));
jest.mock('../components/ImportTab', () => ({
  ImportTab: (props: { report?: string; onOpen: (open: boolean) => void }) => (
    <div role="dialog">
      {props.report}
      <button onClick={() => props.onOpen(false)}>Close report</button>
    </div>
  ),
}));

const mockGlobals: Record<string, unknown> = {
  loadComplete: true,
  importexportBusy: false,
  coordinator: {
    sourceNames: ['remote', 'memory', 'backup'],
    getSource: (name: string) =>
      name === 'remote'
        ? {
            requestQueue: {
              autoProcess: true,
              reified: Promise.resolve(),
              entries: [],
              length: 0,
            },
          }
        : {},
  },
};
jest.mock('./useGlobal', () => ({
  useGlobal: (key: string) => [mockGlobals[key], jest.fn()],
  useGetGlobal: () => (key: string) => mockGlobals[key],
}));

import { ItfReconnectProvider } from './ItfReconnectContext';
import {
  dismissItfReconnect,
  startItfOnReconnect,
  whenItfReconnectSettled,
} from '../utils/itfReconnectRun';

describe('ItfReconnectProvider on web (TT-7913)', () => {
  afterEach(() => act(() => dismissItfReconnect()));

  it('runs catch-up on reconnect and shows the change report until closed', async () => {
    render(
      <ItfReconnectProvider>
        <span />
      </ItfReconnectProvider>
    );
    let started = false;
    await act(async () => {
      started = startItfOnReconnect({ offline: false });
      await whenItfReconnectSettled();
    });
    expect(started).toBe(true);
    expect(screen.getByRole('dialog')).toHaveTextContent('"type":"passage"');

    fireEvent.click(screen.getByRole('button', { name: 'Close report' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
