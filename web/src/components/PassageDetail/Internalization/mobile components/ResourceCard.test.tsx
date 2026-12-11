import { render } from '@testing-library/react';
import { ResourceCard } from './ResourceCard';
import { IRow } from '../../../../context/PassageDetailContext';
import MinimalAudioPlayer from '../../../MinimalAudioPlayer';

jest.mock('../../../MinimalAudioPlayer', () => ({
  __esModule: true,
  default: jest.fn(() => null),
}));
jest.mock('react-redux', () => ({
  shallowEqual: (a: unknown, b: unknown) => a === b,
  useSelector: () => ({ view: 'View' }),
}));
jest.mock('../../../../selector', () => ({
  mediaActionsSelector: jest.fn(),
}));
jest.mock('./ResourceCardEditActions', () => ({
  ResourceCardEditActions: () => null,
}));
jest.mock('../../../../control/WrapTitle', () => ({
  WrapTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const PlayerMock = MinimalAudioPlayer as unknown as jest.Mock;

const row = (id: string, segments?: string) =>
  ({
    id,
    artifactName: id,
    done: false,
    resource: null,
    mediafile: { id, attributes: { segments, contentType: 'audio/mpeg' } },
  }) as unknown as IRow;
const clipOf = (start: number, end: number) =>
  JSON.stringify([
    { name: 'ProjRes', regionInfo: JSON.stringify([{ start, end }]) },
  ]);

const renderCard = (r: IRow) =>
  render(<ResourceCard row={r} setExpandedId={jest.fn()} />);

describe('ResourceCard', () => {
  beforeEach(() => PlayerMock.mockClear());

  it("each card plays its own row's clip", () => {
    renderCard(row('clip', clipOf(4, 9)));
    renderCard(row('whole'));

    const [clipProps, wholeProps] = PlayerMock.mock.calls.map((c) => c[0]);
    expect(clipProps).toMatchObject({
      srcMediaId: 'clip',
      clip: { start: 4, end: 9 },
    });
    expect(wholeProps.srcMediaId).toBe('whole');
    expect(wholeProps.clip).toBeUndefined();
  });
});
