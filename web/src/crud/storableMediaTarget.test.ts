const mockResolveMediafileProject = jest.fn();

jest.mock('./mediafileProject', () => ({
  resolveMediafileProject: (...args: unknown[]) =>
    mockResolveMediafileProject(...args),
}));

import type Memory from '@orbit/memory';
import { storableMediaTarget } from './storableMediaTarget';

const memory = {} as Memory;

describe('storableMediaTarget', () => {
  beforeEach(() => {
    mockResolveMediafileProject.mockReset();
    mockResolveMediafileProject.mockReturnValue({
      mediafileId: 'mf-guid',
      projectId: 'proj-1',
    });
  });

  it('returns the target for media in the open project', () => {
    expect(storableMediaTarget('42', memory, 'proj-1')).toEqual({
      mediafileId: 'mf-guid',
      projectId: 'proj-1',
    });
    expect(mockResolveMediafileProject).toHaveBeenCalledWith('42', memory);
  });

  it('is undefined for media in another project', () => {
    expect(storableMediaTarget('42', memory, 'proj-2')).toBeUndefined();
  });

  it('is undefined when no project is open', () => {
    expect(storableMediaTarget('42', memory, '')).toBeUndefined();
  });

  it('is undefined when the mediafile cannot be resolved', () => {
    mockResolveMediafileProject.mockReturnValue(undefined);

    expect(storableMediaTarget('42', memory, 'proj-1')).toBeUndefined();
  });
});
