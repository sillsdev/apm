import { chunkDisplayName, readChunkTitle } from './chunkNaming';

const segs = (regions: object[]) =>
  JSON.stringify([{ name: 'ProjRes', regionInfo: JSON.stringify(regions) }]);

describe('chunkDisplayName', () => {
  it('joins the media topic, title and suffix', () => {
    expect(chunkDisplayName('Video', 'Intro', 'LUK 1:1', 'v2')).toBe(
      'Video -Intro v2'
    );
  });

  it('uses the reference when the title is blank', () => {
    expect(chunkDisplayName('', '', 'LUK 1:1', '')).toBe('LUK 1:1 ');
  });
});

describe('readChunkTitle', () => {
  it('reads the label of the first region', () => {
    expect(readChunkTitle(segs([{ start: 0, end: 5, label: 'Intro' }]))).toBe(
      'Intro'
    );
  });

  it('is blank when there is no title', () => {
    expect(readChunkTitle(segs([{ start: 0, end: 5 }]))).toBe('');
    expect(readChunkTitle('{}')).toBe('');
    expect(readChunkTitle(undefined)).toBe('');
  });
});
