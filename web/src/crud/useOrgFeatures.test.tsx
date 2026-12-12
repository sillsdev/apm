import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import { schema } from '../schema';
import { OrbitContext } from '../hoc/OrbitContextProvider';
import type { IOrbitContext } from '../hoc/OrbitContext';

let mockMemory: MemorySource;
jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [key === 'organization' ? 'o1' : undefined],
}));

// useOrgDefaults (for the features key) imports the utils barrel, which Jest can't load.
jest.mock('../utils', () => jest.requireActual('../utils/useJsonParams'));

import { useOrgFeatures } from './useOrgFeatures';

const defaultParams = (features: Record<string, boolean>) =>
  JSON.stringify({ features: JSON.stringify(features) });

const wrapper = ({ children }: { children: ReactNode }) => (
  <OrbitContext.Provider value={{ memory: mockMemory } as IOrbitContext}>
    {children}
  </OrbitContext.Provider>
);

describe('useOrgFeatures', () => {
  beforeEach(async () => {
    mockMemory = new MemorySource({ schema, keyMap: new RecordKeyMap() });
    await mockMemory.update((t) =>
      t.addRecord({
        type: 'organization',
        id: 'o1',
        attributes: { defaultParams: defaultParams({ noNoise: true }) },
      })
    );
  });

  it("returns the current team's experimental features", () => {
    const { result } = renderHook(() => useOrgFeatures(), { wrapper });
    expect(result.current).toEqual({ noNoise: true });
  });

  it('updates when Team Settings changes the features', async () => {
    const { result } = renderHook(() => useOrgFeatures(), { wrapper });
    await act(async () => {
      await mockMemory.update((t) =>
        t.replaceAttribute(
          { type: 'organization', id: 'o1' },
          'defaultParams',
          defaultParams({ noNoise: false })
        )
      );
    });
    expect(result.current).toEqual({ noNoise: false });
  });

  it('returns undefined when the team is not in memory', async () => {
    await mockMemory.update((t) =>
      t.removeRecord({ type: 'organization', id: 'o1' })
    );
    const { result } = renderHook(() => useOrgFeatures(), { wrapper });
    expect(result.current).toBeUndefined();
  });
});
