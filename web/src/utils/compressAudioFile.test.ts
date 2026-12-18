const mockConvertToFormat = jest.fn();
const mockExtensionFromAudioContentType = jest.fn();

jest.mock('../crud/convertToWebM', () => ({
  DEFAULT_COMPRESSED_MIME: 'audio/ogg;codecs=opus',
  convertToFormat: (...args: unknown[]) => mockConvertToFormat(...args),
}));

jest.mock('./mimeTypes', () => ({
  extensionFromAudioContentType: (...args: unknown[]) =>
    mockExtensionFromAudioContentType(...args),
}));

import { compressAudioFile } from './compressAudioFile';

describe('compressAudioFile', () => {
  it('converts to the default compressed type and swaps the extension', async () => {
    mockConvertToFormat.mockResolvedValue(new Blob(['small']));
    mockExtensionFromAudioContentType.mockReturnValue('ogg');
    const recorded = new File(['raw'], 'take.1.wav', { type: 'audio/wav' });
    const onError = jest.fn();

    const result = await compressAudioFile(recorded, undefined, onError);

    expect(mockConvertToFormat).toHaveBeenCalledWith(recorded, undefined);
    expect(mockExtensionFromAudioContentType).toHaveBeenCalledWith(
      'audio/ogg;codecs=opus'
    );
    expect(result.name).toBe('take.1.ogg');
    expect(result.type).toBe('audio/ogg;codecs=opus');
    expect(onError).not.toHaveBeenCalled();
  });
});
