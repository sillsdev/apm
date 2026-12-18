jest.mock('react-redux', () => ({
  shallowEqual: jest.fn(),
  useSelector: (selector: string) =>
    selector === 'shared' ? { ai: 'AI' } : { general: 'General' },
}));
jest.mock('../../../selector', () => ({
  passageDetailArtifactsSelector: 'artifacts',
  sharedSelector: 'shared',
}));
jest.mock('../../../crud/useLocalizedArtifactType', () => ({
  useLocalizedArtifactType:
    () =>
    (slug: string): string =>
      ({ linked: 'Linked', resource: 'Resource' })[slug] ?? slug,
}));

import { renderHook } from '@testing-library/react';
import { useRowTypeLabel } from './useRowTypeLabel';

const label = (artifactTypeSlug: string, isGeneralResource = false) =>
  renderHook(() => useRowTypeLabel()).result.current({
    artifactTypeSlug,
    isGeneralResource,
  });

describe('useRowTypeLabel', () => {
  it('labels a chunk of a general resource "General"', () => {
    expect(label('resource', true)).toBe('General');
  });

  it('labels an AI-generated resource with the short "AI"', () => {
    expect(label('airesource')).toBe('AI');
  });

  it('labels a shared resource "Linked"', () => {
    expect(label('sharedresource')).toBe('Linked');
  });

  it('labels other resources by their artifact type', () => {
    expect(label('resource')).toBe('Resource');
  });
});
