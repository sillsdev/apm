import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ResourceData from './ResourceData';
import { ResourceTypeEnum } from './ResourceTypeEnum';
import type { InitCategory } from '../../Sheet/SelectArtifactCategory';

jest.mock('react-redux', () => ({
  useSelector: () => ({
    title: 'Title',
    tip1a: 'Available for',
    currentResource: 'Current {0}',
    uploadProject: 'Multiple {0}',
    passageResource: 'Passage',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../../selector', () => ({
  passageDetailArtifactsSelector: jest.fn(),
}));
jest.mock('../../../context/usePassageDetailContext', () => ({
  __esModule: true,
  default: () => ({ section: undefined, passage: undefined }),
}));
jest.mock('../../../crud', () => ({
  ArtifactCategoryType: { Resource: 'resource' },
  SCRIPTURE_CATEGORY_SLUG: 'scripture',
  useOrganizedBy: () => ({ getOrganizedBy: () => 'Section' }),
}));
// Unused here (no media); mocked to keep their app-wide import chains out.
jest.mock('../../../control/LinkEdit', () => ({ LinkEdit: () => null }));
jest.mock('../../../control/MarkDownEdit', () => ({
  MarkDownEdit: () => null,
}));
jest.mock('../../../control/MarkDownView', () => ({
  MarkDownView: () => null,
}));
jest.mock('../../Sheet/SelectArtifactCategory', () => ({
  __esModule: true,
  default: ({ initCategory }: { initCategory?: InitCategory }) => (
    <span data-testid="category">{JSON.stringify(initCategory ?? null)}</span>
  ),
}));

const renderData = (
  resourceKind: ResourceTypeEnum,
  initCategory?: InitCategory
) =>
  render(
    <ResourceData
      initCategory={initCategory}
      initDescription=""
      resourceKind={resourceKind}
      onCategoryChange={jest.fn()}
      onDescriptionChange={jest.fn()}
      allowGeneralResourceOption
    />
  );

describe('ResourceData category default (TT-7735)', () => {
  it('defaults a general resource to the Scripture category', () => {
    renderData(ResourceTypeEnum.projectResource, { id: 'team-notes' });
    expect(screen.getByTestId('category')).toHaveTextContent(
      JSON.stringify({ slug: 'scripture' })
    );
  });

  it('keeps the passed category for a section resource', () => {
    renderData(ResourceTypeEnum.sectionResource, { id: 'team-notes' });
    expect(screen.getByTestId('category')).toHaveTextContent(
      JSON.stringify({ id: 'team-notes' })
    );
  });

  it('keeps the Scripture default after switching from General to section', () => {
    const Host = () => {
      const [kind, setKind] = useState(ResourceTypeEnum.sectionResource);
      return (
        <ResourceData
          initDescription=""
          resourceKind={kind}
          onResourceKindChange={setKind}
          onCategoryChange={jest.fn()}
          onDescriptionChange={jest.fn()}
          allowGeneralResourceOption
        />
      );
    };
    render(<Host />);
    expect(screen.getByTestId('category')).toHaveTextContent('null');

    fireEvent.click(screen.getByLabelText('Multiple Section'));
    expect(screen.getByTestId('category')).toHaveTextContent(
      JSON.stringify({ slug: 'scripture' })
    );

    // Unchanged prop: the picker doesn't reset, so a category picked while on
    // General survives leaving it.
    fireEvent.click(screen.getByLabelText('Current Section'));
    expect(screen.getByTestId('category')).toHaveTextContent(
      JSON.stringify({ slug: 'scripture' })
    );
  });

  it('passes no category for a section resource without one', () => {
    renderData(ResourceTypeEnum.sectionResource);
    expect(screen.getByTestId('category')).toHaveTextContent('null');
  });
});
