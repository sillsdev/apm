import { mediaErrorMessage } from './mediaErrorMessage';

const ts = { fileNotFound: 'File not found', mediaError: 'Media error' };

describe('mediaErrorMessage', () => {
  it.each([
    ['no offline file abc-123', 'File not found'],
    ['token expired', 'token expired'],
    ['', 'Media error'],
    [null, 'Media error'],
    [undefined, 'Media error'],
  ])('shows %p as %p', (error, shown) => {
    expect(mediaErrorMessage(error, ts)).toBe(shown);
  });
});
