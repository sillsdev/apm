/** @jest-environment jsdom */
// TT-7904 (Devin, Phase A): the catch-up dialog blocks the app, but hotkeys
// listen on window, so F9 could start a recording behind it (rule C2).
import '@testing-library/jest-dom';
import { useContext, useEffect } from 'react';
import { fireEvent, render } from '@testing-library/react';

jest.mock('../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', snagId: '' },
  OrbitNetworkErrorRetries: 5,
  isElectron: false,
}));
jest.mock('../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));
jest.mock('../selector', () => ({ hotKeySelector: {} }));
jest.mock('react-redux', () => ({ useSelector: () => ({}) }));

import { HotKeyContext, HotKeyProvider } from './HotKeyContext';
import { trackItfRun } from '../utils/itfReconnectRun';

const pressed = jest.fn(() => true);

function Recorder() {
  const { subscribe, unsubscribe } = useContext(HotKeyContext).state;
  useEffect(() => {
    subscribe('F9', pressed);
    return () => unsubscribe('F9');
  }, [subscribe, unsubscribe]);
  return <button id="inside">inside</button>;
}

/** A catch-up run that stays at `stage` until the returned finish is called. */
const runUntilFinished = (stage: 'exporting' | 'uploading' | 'applying') => {
  let finish = () => undefined as void;
  const done = trackItfRun(async ({ step }) => {
    step(stage, 0);
    await new Promise<void>((r) => {
      finish = r;
    });
    return { value: undefined, outcome: 'sent' as const };
  });
  return async () => {
    finish();
    await done;
  };
};

describe('HotKeyProvider during a catch-up run', () => {
  beforeEach(() => pressed.mockClear());

  it('runs a hotkey when no run is active', () => {
    render(
      <HotKeyProvider>
        <Recorder />
      </HotKeyProvider>
    );
    fireEvent.keyDown(window, { key: 'F9' });
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it.each(['exporting', 'uploading', 'applying'] as const)(
    'ignores hotkeys while %s, from window or inside the app',
    async (stage) => {
      const { container } = render(
        <HotKeyProvider>
          <Recorder />
        </HotKeyProvider>
      );
      const finish = runUntilFinished(stage);

      fireEvent.keyDown(window, { key: 'F9' });
      fireEvent.keyDown(container.querySelector('#inside') as HTMLElement, {
        key: 'F9',
      });
      expect(pressed).not.toHaveBeenCalled();

      await finish();
      fireEvent.keyDown(window, { key: 'F9' });
      expect(pressed).toHaveBeenCalledTimes(1);
    }
  );
});
