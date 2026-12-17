// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ConsultantCheckReview from './ConsultantCheckReview';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { IRow } from '../../context/PassageDetailContext';
import { MediaFile } from '../../model/mediafile';
interface ArtifactStatusProps {
  recordType: ArtifactTypeSlug;
  currentVersion: number;
  segments: string;
}

let mockRowData: IRow[] = [];
let mockMediafileId = '';
const mockbtDefaultSegParams = {
  silenceThreshold: 0.004,
  timeThreshold: 0.12,
  segLenThreshold: 4.5,
};

jest.mock('../../crud', () => ({
  ArtifactTypeSlug: jest.requireActual('../../crud/artifactTypeSlug')
    .ArtifactTypeSlug,
  findRecord: jest.fn(),
  related: jest.requireActual('../../crud/related').related,
  mediaFileName: (mf: MediaFile | undefined) =>
    mf?.attributes?.s3file || mf?.attributes?.originalFile || '',
}));
jest.mock('../../context/usePassageDetailContext', () => () => ({
  rowData: mockRowData,
  mediafileId: mockMediafileId,
}));
jest.mock('@mui/icons-material', () => ({}));
// transcribeStepAsrSettings pulls in the aero ASR client; keep axios (and the
// utils barrel it imports) out of this component test.
jest.mock('../../utils/axios', () => ({ axiosGet: jest.fn() }));
jest.mock('../../selector', () => ({
  consultantSelector: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    noMedia: 'No Media',
    noTranscription: 'No Transcription',
    priorVersion: 'From version {0}, current is {1}',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('./PassageDetailItem', () => ({
  btDefaultSegParams: mockbtDefaultSegParams,
}));
jest.mock('../../crud/useOrgDefaults', () => ({
  useOrgDefaults: () => ({
    getOrgDefault: jest.fn().mockReturnValue(mockbtDefaultSegParams),
  }),
}));
jest.mock('../ArtifactStatus', () => ({
  __esModule: true,
  default: (props: ArtifactStatusProps) => (
    <div>ArtifactStatus {props.recordType}</div>
  ),
}));

describe('ConsultantCheckReview', () => {
  beforeEach(cleanup);
  afterEach(() => {
    mockRowData = [];
    mockMediafileId = '';
  });

  it('should render', () => {
    const { container } = render(
      <ConsultantCheckReview item={ArtifactTypeSlug.Vernacular} />
    );
    expect(container).not.toBe(null);
    expect(screen.queryAllByTestId('transcription')).toHaveLength(0);
  });

  it('should render with a different item', () => {
    const { container } = render(
      <ConsultantCheckReview item={ArtifactTypeSlug.PhraseBackTranslation} />
    );
    expect(container).not.toBe(null);
  });

  it('should render a MediaPlayer even with no audio files', () => {
    render(<ConsultantCheckReview item={ArtifactTypeSlug.Vernacular} />);
  });

  it('should not render a transcription if there is no media file', () => {
    render(<ConsultantCheckReview item={ArtifactTypeSlug.Vernacular} />);
    expect(screen.queryAllByTestId('transcription')).toHaveLength(0);
  });

  it('should not have a missing media message if there is vernacular media', () => {
    mockMediafileId = '1';
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'vernacular transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
    ];
    render(<ConsultantCheckReview item={ArtifactTypeSlug.Vernacular} />);
    expect(screen.queryAllByTestId('no-media')).toHaveLength(0);
  });

  it('should call onPlayer if play button clicked', () => {
    mockMediafileId = '1';
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'vernacular transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
    ];
    const onPlayer = jest.fn();
    render(
      <ConsultantCheckReview
        item={ArtifactTypeSlug.Vernacular}
        onPlayer={onPlayer}
      />
    );
    fireEvent.click(screen.getByTestId('play'));
    expect(onPlayer).toHaveBeenCalled();
    expect(onPlayer).toHaveBeenCalledWith('1');
  });

  it('should not call onPlayer when vernacular media loaded', () => {
    mockMediafileId = '1';
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'vernacular transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
    ];
    const onPlayer = jest.fn();
    render(
      <ConsultantCheckReview
        item={ArtifactTypeSlug.Vernacular}
        onPlayer={onPlayer}
      />
    );
    expect(onPlayer).not.toHaveBeenCalled();
  });

  it('should render a transcription if there is vernacular media transcription', () => {
    mockMediafileId = '1';
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'vernacular transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
    ];
    render(<ConsultantCheckReview item={ArtifactTypeSlug.Vernacular} />);
    expect(screen.getByText('vernacular transcription')).not.toBe(null);
  });

  it('should not render a transcription if there is no vernacular media transcription', () => {
    mockMediafileId = '1';
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {} as any,
          type: 'mediafile',
        },
      } as any,
    ];
    render(<ConsultantCheckReview item={ArtifactTypeSlug.Vernacular} />);
    expect(screen.queryAllByTestId('transcription')).toHaveLength(0);
  });

  it('should not have a missing media message if there is phrase back translation media', () => {
    mockMediafileId = '1';
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
      {
        type: 'mediafile',
        id: '2',
        artifactTypeSlug: 'backtranslation',
        mediafile: {
          id: '2',
          attributes: {
            transcription: 'transcription PBT',
          } as any,
          relationships: {
            sourceMedia: {
              data: {
                id: '1',
                type: 'mediafile',
              },
            },
          },
        },
      } as any,
    ];
    render(
      <ConsultantCheckReview item={ArtifactTypeSlug.PhraseBackTranslation} />
    );
    expect(screen.queryAllByTestId('no-media')).toHaveLength(0);
  });

  it('should render a no media message for PBT if there is no PBT media', () => {
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
    ];
    render(
      <ConsultantCheckReview item={ArtifactTypeSlug.PhraseBackTranslation} />
    );
    // expect(screen.getByText('MediaPlayer')).toBe(null); // mediaplayer is rendered but zero width
    expect(screen.getByTestId('no-media')).not.toBe(null);
  });

  it('should render a no media message if the PBT media is not for the current vernacular', () => {
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'transcription',
          } as any,
          type: 'mediafile',
        },
      } as any,
      {
        type: 'mediafile',
        id: '2',
        artifactTypeSlug: 'backtranslation',
        mediafile: {
          id: '2',
          attributes: {
            transcription: 'transcription PBT',
          } as any,
          relationships: {
            sourceMedia: {
              data: {
                id: '3',
                type: 'mediafile',
              },
            },
          },
        },
      } as any,
    ];
    render(
      <ConsultantCheckReview item={ArtifactTypeSlug.PhraseBackTranslation} />
    );
    expect(screen.queryAllByTestId('no-media')).toHaveLength(1);
  });

  it('should have all Phrase Back Translation Transcription when there are multiple', () => {
    mockRowData = [
      {
        id: '1',
        artifactTypeSlug: 'vernacular',
        mediafile: {
          id: '1',
          attributes: {
            transcription: 'transcription',
            s3file: 's3file-1',
            originalFile: 'originalFile-1',
          } as any,
          type: 'mediafile',
        },
      } as any,
      {
        type: 'mediafile',
        id: '2',
        artifactTypeSlug: 'backtranslation',
        mediafile: {
          id: '2',
          attributes: {
            transcription: 'transcription PBT (1)',
            s3file: 's3file-2',
            originalFile: 'originalFile-2',
          } as any,
          relationships: {
            sourceMedia: {
              data: {
                id: '1',
                type: 'mediafile',
              },
            },
          },
        },
      } as any,
      {
        type: 'mediafile',
        id: '3',
        artifactTypeSlug: 'backtranslation',
        mediafile: {
          id: '3',
          attributes: {
            transcription: 'transcription PBT (2)',
            s3file: 's3file-3',
            originalFile: 'originalFile-3',
          } as any,
          relationships: {
            sourceMedia: {
              data: {
                id: '1',
                type: 'mediafile',
              },
            },
          },
        },
      } as any,
    ];
    render(
      <ConsultantCheckReview item={ArtifactTypeSlug.PhraseBackTranslation} />
    );
    expect(screen.getByText('transcription PBT (1)')).not.toBe(null);
    expect(screen.getByText('transcription PBT (2)')).not.toBe(null);
  });

  describe('after a new vernacular version is recorded', () => {
    const vernacular = (versionNumber: number) =>
      ({
        artifactTypeSlug: 'vernacular',
        isVernacular: true,
        mediafile: {
          id: `v${versionNumber}`,
          type: 'mediafile',
          attributes: { versionNumber, segments: '[]' },
        },
      }) as unknown as IRow;
    const backTranslation = (slug: ArtifactTypeSlug, version: number) =>
      ({
        artifactTypeSlug: slug,
        isVernacular: false,
        mediafile: {
          id: `bt${version}`,
          type: 'mediafile',
          attributes: {
            versionNumber: 1,
            transcription: `translation of version ${version}`,
          },
          relationships: {
            sourceMedia: { data: { type: 'mediafile', id: `v${version}` } },
          },
        },
      }) as unknown as IRow;

    it.each([
      ArtifactTypeSlug.WholeBackTranslation,
      ArtifactTypeSlug.PhraseBackTranslation,
    ])('shows the %s of the earlier version with a warning', (slug) => {
      mockMediafileId = 'v2';
      mockRowData = [vernacular(2), vernacular(1), backTranslation(slug, 1)];
      render(<ConsultantCheckReview item={slug} />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'From version 1, current is 2'
      );
      expect(screen.getByText('translation of version 1')).toBeInTheDocument();
      expect(screen.queryByTestId('no-media')).not.toBeInTheDocument();
    });

    it('shows only the current back translation, without a warning, once there is one', () => {
      const slug = ArtifactTypeSlug.WholeBackTranslation;
      mockMediafileId = 'v2';
      mockRowData = [
        vernacular(2),
        vernacular(1),
        backTranslation(slug, 1),
        backTranslation(slug, 2),
      ];
      render(<ConsultantCheckReview item={slug} />);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByText('translation of version 2')).toBeInTheDocument();
      expect(
        screen.queryByText('translation of version 1')
      ).not.toBeInTheDocument();
    });
  });
});
