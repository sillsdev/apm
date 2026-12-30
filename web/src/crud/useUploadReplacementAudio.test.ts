import { renderHook } from '@testing-library/react';
import { useUploadReplacementAudio } from './useUploadReplacementAudio';

/** The id the upload reports: a server id, or undefined if it failed. */
let mockUploadedId: string | undefined;

jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [
    {
      keyMap: {
        keyToId: (_table: string, _key: string, id: string) => `local-${id}`,
      },
    },
  ],
}));
jest.mock('./useArtifactType', () => ({
  useArtifactType: () => ({ getTypeId: () => 'replacement-type' }),
}));
jest.mock('./useMediaUpload', () => ({
  useMediaUpload:
    ({ afterUploadCb }: { afterUploadCb: (id?: string) => Promise<void> }) =>
    () =>
      afterUploadCb(mockUploadedId),
}));

describe('useUploadReplacementAudio', () => {
  const audio = new Blob(['intro'], { type: 'audio/wav' });
  const save = { restore: { kind: 'replacement' as const, passageId: 'p1' } };
  const upload = () =>
    renderHook(() => useUploadReplacementAudio('p1')).result.current;

  it("resolves the uploaded file's local id, after the caller's save", async () => {
    mockUploadedId = '55';
    const onUploaded = jest.fn();

    await expect(upload()(audio, { ...save, onUploaded })).resolves.toBe(
      'local-55'
    );
    expect(onUploaded).toHaveBeenCalledWith('local-55');
  });

  it('rejects without saving when the upload fails', async () => {
    mockUploadedId = undefined;
    const onUploaded = jest.fn();

    await expect(upload()(audio, { ...save, onUploaded })).rejects.toThrow();
    expect(onUploaded).not.toHaveBeenCalled();
  });
});
