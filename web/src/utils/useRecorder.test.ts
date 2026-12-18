import { renderHook } from '@testing-library/react';

const mockInsertAudio = jest.fn();
jest.mock('./audioUtils', () => ({
  insertAudio: (...args: unknown[]) => mockInsertAudio(...args),
}));
jest.mock('../crud/WavRecorder', () => ({
  createWavRecorder: () => ({
    start: () => Promise.resolve(),
    stop: () => Promise.resolve(new Blob(['take'])),
    cleanup: jest.fn(),
  }),
}));
jest.mock('../crud/recordPeaksCapture', () => ({
  createRecordPeaksCapture: () => ({ stop: jest.fn() }),
  RECORD_PEAKS_PER_SECOND: 100,
}));

// imported after the mocks so the hook picks them up
import { useRecorder } from './useRecorder';

const stream = {} as MediaStream;

describe('useRecorder stopRecording', () => {
  beforeEach(() => mockInsertAudio.mockReset());

  it('resolves when no take is being recorded', async () => {
    const { result } = renderHook(() => useRecorder(stream));
    await expect(result.current.stopRecording()).resolves.toBeUndefined();
  });

  it('resolves once the take is reported', async () => {
    const recorded = new Blob(['recorded']);
    mockInsertAudio.mockResolvedValue(recorded);
    const onRecorded = jest.fn();
    const { result } = renderHook(() => useRecorder(stream));

    await result.current.startRecording(null, 0, null, onRecorded);
    await expect(result.current.stopRecording()).resolves.toBeUndefined();
    expect(onRecorded).toHaveBeenCalledWith(recorded);
  });

  it('rejects when the take cannot be finished, so the caller can recover', async () => {
    const failure = new Error('insert failed');
    mockInsertAudio.mockRejectedValue(failure);
    const onRecorded = jest.fn();
    const { result } = renderHook(() => useRecorder(stream));

    await result.current.startRecording(null, 0, null, onRecorded);
    await expect(result.current.stopRecording()).rejects.toBe(failure);
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
