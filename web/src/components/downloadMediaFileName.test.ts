import { downloadMediaFileName } from './downloadMediaFileName';
import { MediaFileD } from '../model';

const media = (attributes: Partial<MediaFileD['attributes']>) =>
  ({ id: 'm1', type: 'mediafile', attributes }) as MediaFileD;

describe('downloadMediaFileName', () => {
  test('returns s3file unchanged when it has an extension', () => {
    expect(
      downloadMediaFileName(
        media({
          s3file: 'passage1.mp3',
          originalFile: 'recording.wav',
          contentType: 'audio/wav',
        })
      )
    ).toBe('passage1.mp3');
  });

  test('uses originalFile when s3file is empty', () => {
    expect(
      downloadMediaFileName(
        media({
          s3file: '',
          originalFile: 'prompt-section1.ogg',
          contentType: 'audio/ogg',
        })
      )
    ).toBe('prompt-section1.ogg');
  });

  test('adds an extension from contentType when the name has none', () => {
    expect(
      downloadMediaFileName(
        media({
          s3file: 'deadbeef',
          originalFile: 'prompt-section1.ogg',
          contentType: 'audio/ogg;codecs=opus',
        })
      )
    ).toBe('deadbeef.ogg');
  });

  test('returns the name unchanged when contentType has no known extension', () => {
    expect(
      downloadMediaFileName(
        media({ s3file: 'notes', originalFile: '', contentType: 'text/plain' })
      )
    ).toBe('notes');
  });
});
