import {
  usesBible,
  publishDefaults,
  PublishDestinationEnum as D,
} from './usePublishDestination';

describe('publishDefaults', () => {
  it('is empty with no publishing rows and no sharing', () => {
    expect(publishDefaults(false, false, true)).toEqual([]);
  });

  it('includes Internalization for a shared project', () => {
    expect(publishDefaults(false, true, true)).toEqual([D.Internalization]);
  });

  it('includes obthelps.org and Akuo for a shared project with publishing rows and a Bible', () => {
    expect(publishDefaults(true, true, true)).toEqual([
      D.Internalization,
      D.OBTHelps,
      D.AkuoPublic,
    ]);
  });

  it('includes Akuo for publishing rows in a project that is not shared', () => {
    expect(publishDefaults(true, false, true)).toEqual([D.AkuoPublic]);
  });

  it('leaves out destinations needing a Bible when the team has none', () => {
    expect(publishDefaults(true, true, false)).toEqual([D.Internalization]);
    expect(publishDefaults(true, false, false)).toEqual([]);
  });
});

describe('usesBible', () => {
  it('is false for no destinations', () => {
    expect(usesBible([])).toBe(false);
  });

  it('is false for destinations that do not need a Bible', () => {
    expect(usesBible([D.Aquifer, D.Internalization])).toBe(false);
  });

  it.each([D.AkuoBeta, D.AkuoPublic, D.OBTHelps])(
    'is true when %s is chosen',
    (d) => {
      expect(usesBible([D.Aquifer, d])).toBe(true);
    }
  );
});
