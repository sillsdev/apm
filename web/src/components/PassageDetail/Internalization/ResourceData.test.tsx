import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ResourceData from './ResourceData';
import { ResourceTypeEnum } from './ResourceTypeEnum';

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
  default: ({
    initCategory,
    defaultCategoryIfEmpty,
  }: {
    initCategory: string;
    defaultCategoryIfEmpty?: { slug: string };
  }) => (
    <>
      <span data-testid="init">{initCategory}</span>
      <span data-testid="default">
        {JSON.stringify(defaultCategoryIfEmpty ?? null)}
      </span>
    </>
  ),
}));

const scriptureDefault = JSON.stringify({ slug: 'scripture' });

const Host = ({ initCategory = '' }: { initCategory?: string }) => {
  const [kind, setKind] = useState(ResourceTypeEnum.sectionResource);
  return (
    <ResourceData
      initCategory={initCategory}
      initDescription=""
      resourceKind={kind}
      onResourceKindChange={setKind}
      onCategoryChange={jest.fn()}
      onDescriptionChange={jest.fn()}
      allowGeneralResourceOption
    />
  );
};

describe('ResourceData category default (TT-7735)', () => {
  it('offers Scripture as the default only while General is selected', () => {
    render(<Host />);
    expect(screen.getByTestId('default')).toHaveTextContent('null');

    fireEvent.click(screen.getByLabelText('Multiple Section'));
    expect(screen.getByTestId('default')).toHaveTextContent(scriptureDefault);

    fireEvent.click(screen.getByLabelText('Current Section'));
    expect(screen.getByTestId('default')).toHaveTextContent('null');
  });

  it('passes the initial category through unchanged on General', () => {
    render(<Host initCategory="team-notes" />);
    fireEvent.click(screen.getByLabelText('Multiple Section'));
    expect(screen.getByTestId('init')).toHaveTextContent('team-notes');
    expect(screen.getByTestId('default')).toHaveTextContent(scriptureDefault);
  });
});
