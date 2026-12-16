import Memory from '@orbit/memory';
import { MediaFile } from '../model';
import { mediaLocalUrl } from './mediaLocalUrl';

const memory = {
  cache: {
    query: (
      fn: (q: { findRecord: (r: { id: string }) => unknown }) => unknown
    ) =>
      fn({
        findRecord: ({ id }) => {
          if (id !== 'p1') throw new Error('not found');
          return { type: 'plan', id, attributes: { slug: '6893_Exodus' } };
        },
      }),
  },
} as unknown as Memory; // only cache.query is used

const media = (attributes: Record<string, string>, plan = 'p1') =>
  ({
    type: 'mediafile',
    id: 'm1',
    attributes,
    relationships: { plan: { data: { type: 'plan', id: plan } } },
  }) as unknown as MediaFile; // only attributes and the plan are read

describe('mediaLocalUrl', () => {
  it('uses audioUrl as is', () => {
    expect(
      mediaLocalUrl(media({ audioUrl: 'media/a.mp3', s3file: 'a.mp3' }), memory)
    ).toBe('media/a.mp3');
  });

  it('adds the plan slug to a bare s3file, then to originalFile', () => {
    expect(mediaLocalUrl(media({ s3file: 'a.mp3' }), memory)).toBe(
      'a_6893_Exodus.mp3'
    );
    expect(mediaLocalUrl(media({ originalFile: 'b.mp3' }), memory)).toBe(
      'b_6893_Exodus.mp3'
    );
  });

  it('leaves the name when the plan is unknown', () => {
    expect(mediaLocalUrl(media({ s3file: 'a.mp3' }, 'gone'), memory)).toBe(
      'a.mp3'
    );
  });
});
