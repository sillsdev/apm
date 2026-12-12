import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

interface MockMediaRecordProps {
  onRecording?: (recording: boolean) => void;
}
let mediaRecordProps: MockMediaRecordProps | undefined;

jest.mock('../../MediaRecord', () => {
  const MockMediaRecord = (props: MockMediaRecordProps) => {
    mediaRecordProps = props;
    return <div data-testid="media-record" />;
  };
  MockMediaRecord.displayName = 'MockMediaRecord';
  return { __esModule: true, default: MockMediaRecord };
});

jest.mock('../../../context/PassageDetailContext', () => {
  const R = jest.requireActual<typeof import('react')>('react');
  const noop = () => undefined;
  return {
    PassageDetailContext: R.createContext({
      state: {
        playing: false,
        itemPlaying: false,
        setPlaying: noop,
        setItemPlaying: noop,
        commentPlaying: false,
        setCommentPlaying: noop,
        commentRecording: false,
        setCommentRecording: noop,
      },
      setState: noop,
    }),
  };
});

jest.mock('../../../context/UnsavedContext', () => {
  const R = jest.requireActual<typeof import('react')>('react');
  const noop = () => undefined;
  return {
    UnsavedContext: R.createContext({
      state: {
        toolsChanged: {},
        toolChanged: noop,
        startSave: noop,
        saveRequested: () => false,
        clearRequested: () => false,
        clearCompleted: noop,
      },
      setState: noop,
    }),
  };
});

jest.mock('react-redux', () => ({
  useSelector: () => ({
    addTargetWord: 'Add Translation',
    record: 'Record',
    recording: 'Recording',
    save: 'Save',
    saving: 'Saving',
    cancel: 'Cancel',
  }),
  shallowEqual: jest.fn(),
}));

jest.mock('../../../selector', () => ({ keyTermsSelector: jest.fn() }));

jest.mock('../../../utils', () => ({
  waitForIt: () => Promise.resolve(),
}));

jest.mock('../../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));

jest.mock('../../../crud', () => ({
  useArtifactType: () => ({ keyTermId: 'keyterm-type' }),
}));

import TargetWordAdd from './TargetWordAdd';
import type { IKeyTermRow } from './KeyTermTable';

const row = { target: [] } as unknown as IKeyTermRow;

const editor = () => screen.getByTestId('media-record').parentElement;

/** Renders the editor, optionally inside a table with a header, in a scrolling pane. */
const renderTargetWordAdd = (options: { inTable?: boolean } = {}) => {
  const targetWordAdd = (
    <TargetWordAdd
      toolId="tool"
      fileName="term"
      afterUploadCb={async () => undefined}
      passageId="p1"
      row={row}
      onOk={jest.fn()}
      onCancel={jest.fn()}
      setCanSaveRecording={jest.fn()}
      onTextChange={jest.fn()}
      onSetRecordRow={jest.fn()}
    />
  );
  render(
    options.inTable ? (
      <div
        data-testid="pane"
        style={{ overflowY: 'auto', whiteSpace: 'break-spaces' }}
      >
        <table>
          <thead>
            <tr>
              <th>Term</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{targetWordAdd}</td>
            </tr>
          </tbody>
        </table>
      </div>
    ) : (
      targetWordAdd
    )
  );
};

describe('TargetWordAdd recorder (TT-7533)', () => {
  const scrollIntoView = jest.fn();
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  const originalResizeObserver = window.ResizeObserver;

  /** Callbacks of the ResizeObservers currently observing (jsdom has none). */
  let resizeCallbacks: Array<() => void> = [];

  /** jsdom has no layout: give the sticky header a height. */
  const giveHeaderHeight = (height: number) =>
    jest
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === 'THEAD' ? height : 0;
      });

  beforeEach(() => {
    mediaRecordProps = undefined;
    resizeCallbacks = [];
    // jsdom does not implement scrollIntoView or ResizeObserver.
    Element.prototype.scrollIntoView = scrollIntoView;
    window.ResizeObserver = class {
      private readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe() {
        resizeCallbacks.push(this.callback);
      }
      unobserve = jest.fn();
      disconnect() {
        resizeCallbacks = resizeCallbacks.filter((cb) => cb !== this.callback);
      }
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
    scrollIntoView.mockReset();
    Element.prototype.scrollIntoView = originalScrollIntoView;
    window.ResizeObserver = originalResizeObserver;
  });

  const startRecording = async (options: { inTable?: boolean } = {}) => {
    renderTargetWordAdd(options);
    await userEvent.click(
      screen.getByRole('button', { name: 'record target term' })
    );
    await waitFor(() =>
      expect(screen.getByTestId('media-record')).toBeTruthy()
    );
    act(() => mediaRecordProps?.onRecording?.(true));
  };

  it('brings Save (the top of the editor) back into view when recording stops', async () => {
    await startRecording();
    scrollIntoView.mockClear();

    act(() => mediaRecordProps?.onRecording?.(false));

    // 'nearest' would keep the recorder's bottom in view when the editor is
    // taller than the table, leaving Save hidden above it.
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
  });

  it('stops following the recorder size once recording stops', async () => {
    await startRecording();
    act(() => mediaRecordProps?.onRecording?.(false));
    scrollIntoView.mockClear();

    act(() => resizeCallbacks.forEach((cb) => cb()));

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('keeps Save below the sticky table header when recording stops', async () => {
    giveHeaderHeight(56);
    let marginAtScroll = '';
    scrollIntoView.mockImplementation(function (this: HTMLElement) {
      marginAtScroll = this.style.scrollMarginTop;
    });
    await startRecording({ inTable: true });

    act(() => mediaRecordProps?.onRecording?.(false));

    expect(scrollIntoView).toHaveBeenCalled();
    expect(marginAtScroll).toBe('56px');
  });

  it('renders the recorder without the table cell white-space', async () => {
    await startRecording({ inTable: true });

    expect(editor()).toHaveStyle({ whiteSpace: 'normal' });
  });

  describe('while recording in a short scrolling pane (Devin review)', () => {
    /**
     * The pane's visible bottom is at 650px and the editor is 550px tall: it
     * fits in the pane on its own, but not with the 56px header margin added.
     */
    const startRecordingInPane = async (editorBottom: number) => {
      giveHeaderHeight(56);
      await startRecording({ inTable: true });
      const pane = screen.getByTestId('pane');
      const editorEl = editor();
      jest
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: Element) {
          if (this === pane) return { top: 0, bottom: 650 } as DOMRect;
          if (this === editorEl)
            return { top: editorBottom - 550, bottom: editorBottom } as DOMRect;
          return { top: 0, bottom: 0 } as DOMRect;
        });
      scrollIntoView.mockClear();
    };

    it('scrolls the bottom of the recorder (Stop) into the pane', async () => {
      await startRecordingInPane(700);

      act(() => resizeCallbacks.forEach((cb) => cb()));

      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'end' });
    });

    it('does not scroll while the bottom of the recorder is already visible', async () => {
      await startRecordingInPane(600);

      act(() => resizeCallbacks.forEach((cb) => cb()));

      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });
});
