import { act, renderHook } from '@testing-library/react';

interface IUploadProps {
  afterUploadCb: (mediaId: string) => Promise<void>;
}

const mockUpload = jest.fn();
const mockUpdate = jest.fn();
let mockGlobals: Record<string, unknown> = {};
// What passageDefaultFilename gives now; it follows the passage's latest version.
let mockFileBase = 'base';
// The passage's newest version
let mockLatest: unknown = null;

jest.mock('react-redux', () => ({ useSelector: jest.fn() }));

jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => [mockGlobals[key], jest.fn()],
}));

// The same objects on every render, as in the app: the context replaces its
// passage only when the user moves to another one.
const mockPassage = { id: 'p1' };
const mockGetSharedResource = jest.fn();

jest.mock('../../context/usePassageDetailContext', () => () => ({
  passage: mockPassage,
  currentstep: 'step1',
}));

jest.mock('../../crud', () => ({
  VernacularTag: null,
  getVernacularMediaRec: () => mockLatest,
  useSharedResRead: () => ({ getSharedResource: mockGetSharedResource }),
  // An upload reports to the callback of the render that started it, so a save
  // running across an edit must still report the audio it stored.
  useMediaUpload: (props: IUploadProps) => (files: File[], silent?: boolean) =>
    mockUpload(files, props, silent),
}));

jest.mock('../../crud/autosaveMedia', () => ({
  AutosaveSuffix: '_autosave',
  isAutosaveMedia: (m?: { attributes?: { originalFile?: string } } | null) =>
    Boolean(m?.attributes?.originalFile?.includes('_autosave')),
  isAutosavePending: jest.fn(),
  promoteAutosave: jest.fn(),
  removeWaitingAutosaves: jest.fn(),
}));

jest.mock('../../crud/useMediaUpdate', () => ({
  useMediaUpdate: () => mockUpdate,
}));

const mockIsTakeUploadPending = jest.fn();
const mockStoreUpdatedTake = jest.fn();
jest.mock('../../crud/updatedTakeBlob', () => ({
  isTakeUploadPending: (...args: unknown[]) => mockIsTakeUploadPending(...args),
  storeUpdatedTake: (...args: unknown[]) => mockStoreUpdatedTake(...args),
}));

const mockPlatform = { isElectron: false };
jest.mock('../../../api-variable', () => ({
  get isElectron() {
    return mockPlatform.isElectron;
  },
}));

jest.mock('../../utils', () => ({
  logError: jest.fn(),
  Severity: { info: 'info' },
}));

jest.mock('../../crud/useStepTool', () => ({
  useStepTool: () => ({ settings: '' }),
}));

jest.mock('../../utils/passageDefaultFilename', () => ({
  passageDefaultFilename: () => mockFileBase,
}));

import {
  isAutosavePending,
  promoteAutosave,
  removeWaitingAutosaves,
} from '../../crud/autosaveMedia';
import { AutosaveIntervalMs, usePassageAudioSave } from './usePassageAudioSave';

type Props = Parameters<typeof usePassageAudioSave>[0];

const memory = {};

// The file extension shows which of these an upload or update carried.
const wavBlob = new Blob(['first'], { type: 'audio/wav' });
const webmBlob = new Blob(['second'], { type: 'audio/webm' });
// What an in-place update sent to the server, after compression.
const uploadedAudio = new File(['small'], 'base_autosave.ogg', {
  type: 'audio/ogg',
});

const serverAutosave = {
  id: 'm1',
  keys: { remoteId: '7' },
  attributes: { originalFile: 'base_autosave.wav' },
};
const localAutosave = {
  id: 'm2',
  attributes: { originalFile: 'base_autosave.wav' },
};
const serverVersion = {
  id: 'm3',
  keys: { remoteId: '8' },
  attributes: { originalFile: 'base.wav' },
};

// The real upload makes its new record the newest version, calls afterUploadCb
// and then settles; a failed one has no media id.
const succeed = async (files: File[], props: IUploadProps) => {
  mockLatest = {
    id: 'new',
    keys: { remoteId: '9' },
    attributes: { originalFile: files[0]?.name },
  };
  await props.afterUploadCb('media1');
};

const fail = async (_files: File[], props: IUploadProps) => {
  await props.afterUploadCb('');
  throw new Error('upload failed');
};

/** Keeps the next upload running until the returned function is called. */
const holdNextUpload = (outcome = succeed) => {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  mockUpload.mockImplementationOnce(
    async (files: File[], props: IUploadProps) => {
      await finished;
      await outcome(files, props);
    }
  );
  return finish;
};

/** Lets time pass, along with the promises that settle during it. */
const elapse = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

const uploadedNames = () =>
  mockUpload.mock.calls.map(([files]) => (files as File[])[0]?.name);

const updatedNames = () =>
  mockUpdate.mock.calls.map(([, file]) => (file as File).name);

const setup = (overrides: Partial<Props> = {}) => {
  const onStored = jest.fn();
  const clearPending = jest.fn();
  const initialProps: Props = {
    passageId: 'p1',
    currentBlob: wavBlob,
    savedBlob: undefined,
    enabled: true,
    performedBy: 'Speaker',
    onStored,
    clearPending,
    ...overrides,
  };
  const view = renderHook((props: Props) => usePassageAudioSave(props), {
    initialProps,
  });
  const update = (changes: Partial<Props> = {}) =>
    view.rerender({ ...initialProps, ...changes });
  return { ...view, onStored, clearPending, update };
};

describe('usePassageAudioSave', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUpload.mockReset();
    mockUpload.mockImplementation(succeed);
    mockFileBase = 'base';
    mockUpdate.mockReset();
    mockUpdate.mockResolvedValue(uploadedAudio);
    mockIsTakeUploadPending.mockReset();
    mockIsTakeUploadPending.mockResolvedValue(false);
    mockStoreUpdatedTake.mockReset();
    mockStoreUpdatedTake.mockResolvedValue(undefined);
    mockPlatform.isElectron = false;
    mockLatest = null;
    mockGlobals = {
      offline: false,
      connected: true,
      memory,
      user: 'u1',
      plan: 'plan1',
      project: 'proj1',
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('autosave', () => {
    it('silently stores an edit once the interval has passed', async () => {
      const { onStored } = setup();

      await elapse(AutosaveIntervalMs - 1);
      expect(uploadedNames()).toEqual([]);

      await elapse(1);
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(mockUpload.mock.calls[0]?.[2]).toBe(true);
      expect(onStored).toHaveBeenCalledWith(wavBlob, 'media1');
    });

    it('restarts the wait when the audio changes again', async () => {
      const { update } = setup();

      await elapse(AutosaveIntervalMs - 1);
      update({ currentBlob: webmBlob });

      await elapse(AutosaveIntervalMs - 1);
      expect(uploadedNames()).toEqual([]);

      await elapse(1);
      expect(uploadedNames()).toEqual(['base_autosave.webm']);
    });

    it.each<[string, Partial<Props>]>([
      ['there is no audio', { currentBlob: null }],
      ['the audio is already saved', { savedBlob: wavBlob }],
      ['it is not enabled', { enabled: false }],
    ])('does not run when %s', async (_name, overrides) => {
      setup(overrides);

      await elapse(AutosaveIntervalMs);

      expect(uploadedNames()).toEqual([]);
    });

    it('drops a waiting autosave when it stops being enabled', async () => {
      const { update } = setup();

      await elapse(AutosaveIntervalMs - 1);
      update({ enabled: false });
      await elapse(AutosaveIntervalMs);

      expect(uploadedNames()).toEqual([]);
    });

    it('waits out a network loss and runs once the connection returns', async () => {
      mockGlobals.connected = false;
      const { update } = setup();

      await elapse(AutosaveIntervalMs);
      expect(uploadedNames()).toEqual([]);

      mockGlobals.connected = true;
      update();
      await elapse(AutosaveIntervalMs);
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
    });

    it('runs without a connection under Work Offline', async () => {
      mockGlobals.offline = true;
      mockGlobals.connected = false;
      setup();

      await elapse(AutosaveIntervalMs);

      expect(uploadedNames()).toEqual(['base_autosave.wav']);
    });

    it('updates the newest autosave in place and reports the audio', async () => {
      mockLatest = serverAutosave;
      const { onStored } = setup();

      await elapse(AutosaveIntervalMs);

      expect(mockUpdate.mock.calls[0]?.[0]).toBe(serverAutosave);
      expect(updatedNames()).toEqual(['base_autosave.wav']);
      expect(uploadedNames()).toEqual([]);
      // The id the server gave the version updated.
      expect(onStored).toHaveBeenCalledWith(wavBlob, '7');
    });

    it.each<[string, boolean, unknown, string[], string[]]>([
      [
        'updates a local autosave under Work Offline',
        true,
        localAutosave,
        ['base_autosave.wav'],
        [],
      ],
      [
        'creates one when the newest version is not an autosave',
        false,
        serverVersion,
        [],
        ['base_autosave.wav'],
      ],
    ])('%s', async (_name, offline, latest, updated, uploaded) => {
      mockGlobals.offline = offline;
      mockLatest = latest;
      setup();

      await elapse(AutosaveIntervalMs);

      expect(updatedNames()).toEqual(updated);
      expect(uploadedNames()).toEqual(uploaded);
    });

    // Web playback prefers the device's copy, which kept the old audio under
    // the same id (Devin on #909, C3).
    it('keeps the device copy of the take as the audio it uploaded', async () => {
      mockLatest = serverAutosave;
      setup();

      await elapse(AutosaveIntervalMs);

      expect(mockStoreUpdatedTake).toHaveBeenCalledWith(
        memory,
        'm1',
        uploadedAudio,
        'proj1'
      );
    });

    // A failed PUT keeps the server row (TT-7907) while the take waits to
    // upload; a retry would then send its old audio over the update.
    it('makes a new version in place of a take still waiting to upload', async () => {
      mockLatest = serverAutosave;
      mockIsTakeUploadPending.mockResolvedValue(true);
      setup();

      await elapse(AutosaveIntervalMs);

      expect(mockIsTakeUploadPending).toHaveBeenCalledWith(memory, 'm1');
      expect(updatedNames()).toEqual([]);
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
    });

    it('leaves device copies alone on desktop', async () => {
      mockPlatform.isElectron = true;
      mockLatest = serverAutosave;
      setup();

      await elapse(AutosaveIntervalMs);

      expect(updatedNames()).toEqual(['base_autosave.wav']);
      expect(mockIsTakeUploadPending).not.toHaveBeenCalled();
      expect(mockStoreUpdatedTake).not.toHaveBeenCalled();
    });

    // The server has the audio; playback falls back to downloading it.
    it('still counts the update when the device copy cannot be written', async () => {
      mockLatest = serverAutosave;
      mockStoreUpdatedTake.mockRejectedValueOnce(new Error('quota'));
      const { onStored } = setup();

      await elapse(AutosaveIntervalMs);

      expect(onStored).toHaveBeenCalledWith(wavBlob, '7');
      expect(uploadedNames()).toEqual([]);
    });

    it('holds a newer edit until the running autosave finishes', async () => {
      const finish = holdNextUpload();
      const { onStored, update } = setup();

      await elapse(AutosaveIntervalMs);
      update({ currentBlob: webmBlob });
      await elapse(AutosaveIntervalMs);
      expect(uploadedNames()).toEqual(['base_autosave.wav']);

      finish();
      await elapse();
      // The newer edit isn't stored yet, so it must stay marked as unsaved.
      expect(onStored).toHaveBeenCalledTimes(1);
      expect(onStored).toHaveBeenCalledWith(wavBlob, 'media1');

      await elapse(AutosaveIntervalMs);
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(updatedNames()).toEqual(['base_autosave.webm']);
    });

    // The take just stored is spared: on web it may itself be waiting to upload.
    it.each<[string, unknown, string]>([
      ['updates', serverAutosave, '7'],
      ['creates', serverVersion, 'media1'],
    ])(
      'drops the passage pending autosave uploads once it %s one',
      async (_name, latest, stored) => {
        mockLatest = latest;
        const { clearPending } = setup();

        await elapse(AutosaveIntervalMs);

        expect(clearPending).toHaveBeenCalledTimes(1);
        expect(clearPending).toHaveBeenCalledWith(isAutosavePending, [stored]);
        expect(removeWaitingAutosaves).toHaveBeenCalledWith(
          memory,
          'p1',
          stored
        );
      }
    );

    it('keeps the pending autosave uploads when it fails', async () => {
      mockUpload.mockImplementationOnce(fail);
      const { clearPending } = setup();

      await elapse(AutosaveIntervalMs);

      expect(clearPending).not.toHaveBeenCalled();
      expect(removeWaitingAutosaves).not.toHaveBeenCalled();
    });

    // TT-7904: the connection may drop during the update. A new version is
    // kept on the device as Upload Pending on web; an update is not.
    it('creates a new autosave when updating the newest one fails', async () => {
      mockLatest = serverAutosave;
      mockUpdate.mockRejectedValueOnce(new Error('update failed'));
      const { onStored, clearPending } = setup();

      await elapse(AutosaveIntervalMs);

      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(onStored).toHaveBeenCalledTimes(1);
      expect(onStored).toHaveBeenCalledWith(wavBlob, 'media1');
      expect(clearPending).toHaveBeenCalledWith(isAutosavePending, ['media1']);
    });

    // A web take still Upload Pending has no server id.
    // The app leaves `offline` undefined on web.
    it.each([false, undefined])(
      'creates a new autosave when the newest one is not on the server (offline %s)',
      async (offline) => {
        mockGlobals.offline = offline;
        mockLatest = localAutosave;
        const { clearPending } = setup();

        await elapse(AutosaveIntervalMs);

        expect(updatedNames()).toEqual([]);
        expect(uploadedNames()).toEqual(['base_autosave.wav']);
        expect(clearPending).toHaveBeenCalledWith(isAutosavePending, [
          'media1',
        ]);
      }
    );

    it('tries again an interval after a failure', async () => {
      // Held because a real upload settles after the render that shows it running.
      const finish = holdNextUpload(fail);
      const { result, onStored } = setup();

      await elapse(AutosaveIntervalMs);
      finish();
      await elapse();
      expect(onStored).not.toHaveBeenCalled();
      expect(result.current.saving).toBe(false);

      await elapse(AutosaveIntervalMs);
      expect(uploadedNames()).toHaveLength(2);
      expect(onStored).toHaveBeenCalledWith(wavBlob, 'media1');
    });
  });

  describe('save', () => {
    it('saves a new version when there is no autosave', async () => {
      const { result, onStored, clearPending } = setup();

      await act(async () => {
        await expect(result.current.save()).resolves.toBe(wavBlob);
      });

      expect(uploadedNames()).toEqual(['base.wav']);
      expect(mockUpload.mock.calls[0]?.[2]).toBe(false);
      expect(onStored).toHaveBeenCalledWith(wavBlob, 'media1');
      // A waiting autosave holds older audio; the take just saved is spared.
      expect(clearPending).toHaveBeenCalledWith(isAutosavePending, ['media1']);
      expect(promoteAutosave).not.toHaveBeenCalled();
    });

    it('renames the latest autosave when the audio has not changed', async () => {
      const { result, onStored } = setup({ savedBlob: wavBlob });

      await act(async () => {
        await expect(result.current.save()).resolves.toBe(wavBlob);
      });

      expect(mockUpload).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(onStored).not.toHaveBeenCalled();
      expect(promoteAutosave).toHaveBeenCalledWith(memory, 'p1', 'u1');
    });

    it('updates the autosave with changed audio and renames it', async () => {
      mockLatest = serverAutosave;
      const { result, onStored } = setup();

      await act(async () => {
        await expect(result.current.save()).resolves.toBe(wavBlob);
      });

      expect(updatedNames()).toEqual(['base_autosave.wav']);
      expect(uploadedNames()).toEqual([]);
      expect(onStored).toHaveBeenCalledWith(wavBlob, '7');
      expect(promoteAutosave).toHaveBeenCalledWith(memory, 'p1', 'u1');
    });

    it('waits for a running autosave of the same audio and renames it', async () => {
      const finishAutosave = holdNextUpload();
      const { result } = setup();

      await elapse(AutosaveIntervalMs);
      act(() => void result.current.save());
      await elapse();
      expect(promoteAutosave).not.toHaveBeenCalled();

      finishAutosave();
      await elapse();
      expect(promoteAutosave).toHaveBeenCalledWith(memory, 'p1', 'u1');
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
    });

    it('waits for a running autosave of other audio, then updates and renames it', async () => {
      const finishAutosave = holdNextUpload();
      const { result, update } = setup();

      await elapse(AutosaveIntervalMs);
      update({ currentBlob: webmBlob });
      act(() => void result.current.save());
      await elapse();
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(promoteAutosave).not.toHaveBeenCalled();

      finishAutosave();
      await elapse();
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(updatedNames()).toEqual(['base_autosave.webm']);
      expect(promoteAutosave).toHaveBeenCalledWith(memory, 'p1', 'u1');
    });

    it('fails if it starts during an autosave and that autosave fails', async () => {
      const finishAutosave = holdNextUpload(fail);
      const { result } = setup();

      await elapse(AutosaveIntervalMs);
      await act(async () => {
        const saved = result.current.save();
        finishAutosave();
        await expect(saved).rejects.toThrow('upload failed');
      });

      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(promoteAutosave).not.toHaveBeenCalled();
    });

    it('fails when its upload fails', async () => {
      mockUpload.mockImplementationOnce(fail);
      const { result, onStored } = setup();

      await act(async () => {
        await expect(result.current.save()).rejects.toThrow('upload failed');
      });

      expect(onStored).not.toHaveBeenCalled();
      expect(result.current.saving).toBe(false);
    });

    // TT-7904: web Upload Pending takes a file of the same name and size for a
    // retry of the same recording, so a later version must not reuse the name.
    describe('a later version, without leaving the step', () => {
      const storeVersions = () => {
        let version = 2;
        mockFileBase = 'base_v2';
        mockUpload.mockImplementation(async (files, props) => {
          version += 1;
          mockFileBase = `base_v${version}`;
          await succeed(files, props);
        });
      };

      it('gets its own name when Saved after a Save', async () => {
        storeVersions();
        const { result, update } = setup({ enabled: false });

        await act(async () => void (await result.current.save()));
        update({ savedBlob: wavBlob, currentBlob: webmBlob });
        await act(async () => void (await result.current.save()));

        expect(uploadedNames()).toEqual(['base_v2.wav', 'base_v3.webm']);
      });

      it('gets its own name after an autosave was made permanent', async () => {
        storeVersions();
        const { result, update } = setup();

        await elapse(AutosaveIntervalMs);
        update({ savedBlob: wavBlob });
        await act(async () => void (await result.current.save()));
        expect(promoteAutosave).toHaveBeenCalled();
        // The real promoteAutosave renames it, so it is an autosave no longer.
        mockLatest = serverVersion;
        update({ savedBlob: wavBlob, currentBlob: webmBlob });
        await elapse(AutosaveIntervalMs);

        expect(uploadedNames()).toEqual([
          'base_v2_autosave.wav',
          'base_v3_autosave.webm',
        ]);
      });

      it('keeps the name when a failed Save is tried again', async () => {
        storeVersions();
        mockUpload.mockImplementationOnce(fail);
        const { result } = setup({ enabled: false });

        await act(async () => {
          await expect(result.current.save()).rejects.toThrow('upload failed');
        });
        await act(async () => void (await result.current.save()));

        expect(uploadedNames()).toEqual(['base_v2.wav', 'base_v2.wav']);
      });

      // The server made the version before its audio failed to upload, and a
      // sync brought that version here before the next attempt.
      describe('when a failed attempt left its version behind', () => {
        const failLeavingVersion = async (
          files: File[],
          props: IUploadProps
        ) => {
          mockFileBase = 'base_v3';
          await fail(files, props);
        };

        it('keeps the name when the Save is tried again', async () => {
          storeVersions();
          mockUpload.mockImplementationOnce(failLeavingVersion);
          const { result } = setup({ enabled: false });

          await act(async () => {
            await expect(result.current.save()).rejects.toThrow();
          });
          await act(async () => void (await result.current.save()));

          expect(uploadedNames()).toEqual(['base_v2.wav', 'base_v2.wav']);
        });

        it('keeps the name when the autosave is tried again', async () => {
          storeVersions();
          const finish = holdNextUpload(failLeavingVersion);
          setup();

          await elapse(AutosaveIntervalMs);
          finish();
          await elapse();
          await elapse(AutosaveIntervalMs);

          expect(uploadedNames()).toEqual([
            'base_v2_autosave.wav',
            'base_v2_autosave.wav',
          ]);
        });

        it('keeps the Save name when an autosave fails in between', async () => {
          storeVersions();
          mockUpload.mockImplementationOnce(failLeavingVersion);
          const { result } = setup();

          await act(async () => {
            await expect(result.current.save()).rejects.toThrow();
          });
          const finish = holdNextUpload(fail);
          await elapse(AutosaveIntervalMs);
          finish();
          await elapse();
          await act(async () => void (await result.current.save()));

          expect(uploadedNames()).toEqual([
            'base_v2.wav',
            'base_v2_autosave.wav',
            'base_v2.wav',
          ]);
        });

        it('gives changed audio a new name', async () => {
          storeVersions();
          mockUpload.mockImplementationOnce(failLeavingVersion);
          const { result, update } = setup({ enabled: false });

          await act(async () => {
            await expect(result.current.save()).rejects.toThrow();
          });
          update({ enabled: false, currentBlob: webmBlob });
          await act(async () => void (await result.current.save()));

          expect(uploadedNames()).toEqual(['base_v2.wav', 'base_v3.webm']);
        });
      });
    });

    // TT-7904: the audio must not be lost, and on web a new version is kept on
    // the device as Upload Pending when the connection is gone.
    it('saves a new version when updating the autosave fails', async () => {
      mockLatest = serverAutosave;
      mockUpdate.mockRejectedValueOnce(new Error('update failed'));
      const { result, onStored } = setup();

      await act(async () => {
        await expect(result.current.save()).resolves.toBe(wavBlob);
      });

      expect(uploadedNames()).toEqual(['base.wav']);
      expect(onStored).toHaveBeenCalledTimes(1);
      expect(onStored).toHaveBeenCalledWith(wavBlob, 'media1');
      expect(promoteAutosave).not.toHaveBeenCalled();
    });
  });
});
