import { act, renderHook } from '@testing-library/react';

interface IUploadProps {
  afterUploadCb: (mediaId: string) => Promise<void>;
}

const mockUpload = jest.fn();
const mockUpdate = jest.fn();
let mockGlobals: Record<string, unknown> = {};
// The passage's newest version
let mockLatest: unknown = null;

jest.mock('react-redux', () => ({ useSelector: jest.fn() }));

jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => [mockGlobals[key], jest.fn()],
}));

jest.mock('../../context/usePassageDetailContext', () => () => ({
  passage: { id: 'p1' },
  currentstep: 'step1',
}));

jest.mock('../../crud', () => ({
  VernacularTag: null,
  getVernacularMediaRec: () => mockLatest,
  useSharedResRead: () => ({ getSharedResource: jest.fn() }),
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
}));

jest.mock('../../store/upload/pendingMediaUploads', () => ({
  clearPendingUploads: jest.fn(),
}));

jest.mock('../../crud/useMediaUpdate', () => ({
  useMediaUpdate: () => mockUpdate,
}));

jest.mock('../../crud/useStepTool', () => ({
  useStepTool: () => ({ settings: '' }),
}));

jest.mock('../../utils/passageDefaultFilename', () => ({
  passageDefaultFilename: () => 'base',
}));

import { isAutosavePending, promoteAutosave } from '../../crud/autosaveMedia';
import { clearPendingUploads } from '../../store/upload/pendingMediaUploads';
import { AutosaveIntervalMs, usePassageAudioSave } from './usePassageAudioSave';

type Props = Parameters<typeof usePassageAudioSave>[0];

const memory = {};

// The file extension shows which of these an upload or update carried.
const wavBlob = new Blob(['first'], { type: 'audio/wav' });
const webmBlob = new Blob(['second'], { type: 'audio/webm' });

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
  const initialProps: Props = {
    passageId: 'p1',
    currentBlob: wavBlob,
    savedBlob: undefined,
    enabled: true,
    performedBy: 'Speaker',
    onStored,
    ...overrides,
  };
  const view = renderHook((props: Props) => usePassageAudioSave(props), {
    initialProps,
  });
  const update = (changes: Partial<Props> = {}) =>
    view.rerender({ ...initialProps, ...changes });
  return { ...view, onStored, update };
};

describe('usePassageAudioSave', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUpload.mockReset();
    mockUpload.mockImplementation(succeed);
    mockUpdate.mockReset();
    mockUpdate.mockResolvedValue(undefined);
    mockLatest = null;
    mockGlobals = {
      offline: false,
      connected: true,
      memory,
      user: 'u1',
      plan: 'plan1',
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
      expect(onStored).toHaveBeenCalledWith(wavBlob);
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
      expect(onStored).toHaveBeenCalledWith(wavBlob);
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
      expect(onStored).toHaveBeenCalledWith(wavBlob);

      await elapse(AutosaveIntervalMs);
      expect(uploadedNames()).toEqual(['base_autosave.wav']);
      expect(updatedNames()).toEqual(['base_autosave.webm']);
    });

    it.each<[string, unknown]>([
      ['updates', serverAutosave],
      ['creates', serverVersion],
    ])(
      'drops the passage pending autosave uploads once it %s one',
      async (_name, latest) => {
        mockLatest = latest;
        setup();

        await elapse(AutosaveIntervalMs);

        expect(clearPendingUploads).toHaveBeenCalledWith(
          undefined,
          'plan1',
          'p1',
          isAutosavePending
        );
      }
    );

    it('keeps the pending autosave uploads when it fails', async () => {
      mockUpload.mockImplementationOnce(fail);
      setup();

      await elapse(AutosaveIntervalMs);

      expect(clearPendingUploads).not.toHaveBeenCalled();
    });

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
      expect(onStored).toHaveBeenCalledWith(wavBlob);
    });
  });

  describe('save', () => {
    it('saves a new version when there is no autosave', async () => {
      const { result, onStored } = setup();

      await act(async () => {
        await expect(result.current.save()).resolves.toBe(wavBlob);
      });

      expect(uploadedNames()).toEqual(['base.wav']);
      expect(mockUpload.mock.calls[0]?.[2]).toBe(false);
      expect(onStored).toHaveBeenCalledWith(wavBlob);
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
      expect(onStored).toHaveBeenCalledWith(wavBlob);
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

    it('fails when updating the autosave fails', async () => {
      mockLatest = serverAutosave;
      mockUpdate.mockRejectedValueOnce(new Error('update failed'));
      const { result, onStored } = setup();

      await act(async () => {
        await expect(result.current.save()).rejects.toThrow('update failed');
      });

      expect(uploadedNames()).toEqual([]);
      expect(onStored).not.toHaveBeenCalled();
      expect(promoteAutosave).not.toHaveBeenCalled();
    });
  });
});
