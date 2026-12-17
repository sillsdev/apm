import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OrgWorkflowStepD } from '../../model';

const howToChange =
  'Change instructions for this step on the workflow settings for this step.';
let mockSteps: OrgWorkflowStepD[] = [];

jest.mock('../../hoc/useOrbitData', () => ({
  useOrbitData: () => mockSteps,
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({ howToChange }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../selector', () => ({ discussSelector: jest.fn() }));
jest.mock('../../control/MarkDownView', () => {
  const MockMarkDownView = ({ value }: { value: string }) => (
    <div data-testid="markdown">{value}</div>
  );
  MockMarkDownView.displayName = 'MockMarkDownView';
  return { MarkDownView: MockMarkDownView };
});
jest.mock('../../utils', () => ({
  JSONParse: (s: string) => JSON.parse(s),
}));
jest.mock('../../crud', () => ({
  ...jest.requireActual('../../crud/stepToolSettings'),
  ...jest.requireActual('../../crud/toolSlug'),
  getTool: jest.requireActual('../../crud/useStepTool').getTool,
}));

import { PassageDetailDiscuss } from './PassageDetailDiscuss';

const stepWith = (tool: object) =>
  ({
    id: 's1',
    type: 'orgworkflowstep',
    attributes: { tool: JSON.stringify(tool) },
  }) as unknown as OrgWorkflowStepD;

describe('PassageDetailDiscuss', () => {
  it('shows the how-to-change hint on an empty Discuss step', () => {
    mockSteps = [stepWith({ tool: 'discuss' })];
    render(<PassageDetailDiscuss currentStep="s1" />);
    expect(screen.getByTestId('markdown')).toHaveTextContent(howToChange);
  });

  it('shows the step instructions on a Done step that has them', () => {
    mockSteps = [
      stepWith({ tool: 'done', settings: { markDown: 'All finished' } }),
    ];
    render(<PassageDetailDiscuss currentStep="s1" />);
    expect(screen.getByTestId('markdown')).toHaveTextContent('All finished');
    expect(screen.queryByRole('img', { name: howToChange })).toBeNull();
  });

  // TT-7860: an empty Done step tells the user where its message is set.
  it('shows an info icon explaining where to set an empty Done step message', () => {
    mockSteps = [stepWith({ tool: 'done' })];
    render(<PassageDetailDiscuss currentStep="s1" />);
    expect(screen.getByRole('img', { name: howToChange })).toBeVisible();
    expect(screen.queryByTestId('markdown')).toBeNull();
  });

  it('shows only the styled tooltip, not a second native SVG title', () => {
    mockSteps = [stepWith({ tool: 'done' })];
    render(<PassageDetailDiscuss currentStep="s1" />);
    const icon = screen.getByRole('img', { name: howToChange });
    expect(icon.querySelector('title')).toBeNull();
  });

  // TT-7860 review: keyboard users must be able to reach the hint.
  it('lets keyboard users Tab to the Done step info icon and see the hint', async () => {
    mockSteps = [stepWith({ tool: 'done' })];
    const user = userEvent.setup();
    render(<PassageDetailDiscuss currentStep="s1" />);
    await user.tab();
    expect(screen.getByRole('img', { name: howToChange })).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(howToChange);
  });
});
