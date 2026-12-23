import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import { renderHook, waitFor } from '@testing-library/react';

let mockProject = '';

jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [mockProject, jest.fn()],
}));
jest.mock('../../api-variable', () => ({ isElectron: false }));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));
jest.mock('./logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

const mockEvictExcept = jest.fn<(openProjectId: string) => Promise<number>>(
  () => Promise.resolve(0)
);
jest.mock('./evictLocalMediaBlobs', () => ({
  evictCloudBackedLocalMediaExcept: (openProjectId: string) =>
    mockEvictExcept(openProjectId),
}));

import { useEvictLocalMediaOnProjectSwitch } from './useEvictLocalMediaOnProjectSwitch';
import { logError } from './logErrorService';

const renderWithProject = (project: string) => {
  mockProject = project;
  const view = renderHook(() => useEvictLocalMediaOnProjectSwitch());
  return {
    switchTo: (next: string) => {
      mockProject = next;
      view.rerender();
    },
  };
};

beforeEach(() => {
  mockEvictExcept.mockClear();
  jest.mocked(logError).mockClear();
});

describe('useEvictLocalMediaOnProjectSwitch', () => {
  it('on first opening a project, evicts the other projects’ copies', () => {
    renderWithProject('A');
    expect(mockEvictExcept).toHaveBeenCalledWith('A');
  });

  it('evicts A when the user goes home and opens B', () => {
    const view = renderWithProject('A');
    mockEvictExcept.mockClear();

    view.switchTo('');
    expect(mockEvictExcept).not.toHaveBeenCalled();

    view.switchTo('B');
    expect(mockEvictExcept).toHaveBeenCalledWith('B');
  });

  it('evicts nothing while no project is open', () => {
    renderWithProject('');
    expect(mockEvictExcept).not.toHaveBeenCalled();
  });

  it('keeps A’s copies when the user goes home and reopens A', () => {
    const view = renderWithProject('A');
    view.switchTo('');
    view.switchTo('A');
    for (const [openProjectId] of mockEvictExcept.mock.calls)
      expect(openProjectId).toBe('A');
  });

  it('reports a failed eviction', async () => {
    mockEvictExcept.mockRejectedValueOnce(new Error('idb closed'));
    renderWithProject('A');
    await waitFor(() => expect(logError).toHaveBeenCalled());
  });
});
