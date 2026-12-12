import {
  useState,
  ChangeEvent,
  MouseEvent,
  useEffect,
  useContext,
  useRef,
} from 'react';
import {
  IconButton,
  OutlinedInput,
  OutlinedInputProps,
  InputLabel,
  InputAdornment,
  FormControl,
  Typography,
  TypographyProps,
  Tooltip,
} from '@mui/material';
// import SendIcon from '@mui/icons-material/Send';
import MicIcon from '@mui/icons-material/MicOutlined';
import CancelIcon from '@mui/icons-material/CancelOutlined';
import CheckIcon from '@mui/icons-material/Check';
import { styled } from '@mui/material';
import { useSelector, shallowEqual } from 'react-redux';
import { IKeyTermsStrings } from '../../../model';
import { keyTermsSelector } from '../../../selector';
import MediaRecord from '../../MediaRecord';
import { waitForIt } from '../../../utils';
import { UnsavedContext } from '../../../context/UnsavedContext';
import { PassageDetailContext } from '../../../context/PassageDetailContext';
import { IKeyTermRow } from './KeyTermTable';
import { useSnackBar } from '../../../hoc/SnackBar';
import { useArtifactType } from '../../../crud';

/**
 * Put the top of the term editor, where Save is, just below the table's
 * sticky header (TT-7533). The header covers the table's top edge, so the
 * scroll stops below it.
 */
const scrollBelowHeader = (editor: HTMLElement) => {
  const header = editor.closest('table')?.querySelector('thead');
  editor.style.scrollMarginTop = `${header?.offsetHeight ?? 0}px`;
  editor.scrollIntoView({ block: 'start' });
};

/** The nearest ancestor that scrolls vertically, if any. */
const scrollingAncestor = (el: HTMLElement) => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return undefined;
};

/**
 * While recording, keep the bottom of the recorder, where Stop is, on screen
 * (TT-7533). Only the bottom matters here, so the header margin is not used:
 * with it, an editor that just fits was treated as too tall and scrolled to
 * its top, leaving Stop below the pane.
 */
const keepRecorderBottomVisible = (editor: HTMLElement) => {
  const pane = scrollingAncestor(editor);
  const visibleBottom = Math.min(
    pane?.getBoundingClientRect().bottom ?? window.innerHeight,
    window.innerHeight
  );
  if (editor.getBoundingClientRect().bottom <= visibleBottom) return;
  editor.style.scrollMarginTop = '0px';
  editor.scrollIntoView({ block: 'end' });
};

const ColumnDiv = styled('div')(() => ({
  display: 'flex',
  flexDirection: 'column',
}));

const StyledInput = styled(OutlinedInput)<OutlinedInputProps>(() => ({
  '& input': {
    paddingTop: '1px',
    paddingBottom: '1px',
  },
}));

const StatusMessage = styled(Typography)<TypographyProps>(({ theme }) => ({
  marginRight: theme.spacing(2),
  alignSelf: 'center',
  color: theme.palette.primary.dark,
}));

interface IProps {
  toolId: string;
  word?: string;
  fileName: string;
  cancelOnlyIfChanged?: boolean;
  afterUploadCb: (mediaId: string | undefined) => Promise<void>;
  pendingRestore?: import('../../../store/upload/pendingMediaUploads').PendingRestoreInput;
  passageId: string;
  row: IKeyTermRow;
  onOk: (row: IKeyTermRow) => void;
  onCancel: () => void;
  setCanSaveRecording: (canSave: boolean) => void;
  onTextChange?: (txt: string, row: IKeyTermRow) => void;
  onSetRecordRow: (row: IKeyTermRow | undefined) => void;
}

export default function TargetWordAdd(props: IProps) {
  const {
    toolId,
    row,
    word,
    fileName,
    afterUploadCb,
    pendingRestore,
    passageId,
    onOk,
    onCancel,
    setCanSaveRecording,
    onTextChange,
    onSetRecordRow,
  } = props;
  const {
    playing,
    itemPlaying,
    setPlaying,
    setItemPlaying,
    commentPlaying,
    setCommentPlaying,
    commentRecording,
    setCommentRecording,
  } = useContext(PassageDetailContext).state;

  const [canSave, setCanSave] = useState(false);
  const canSaveRef = useRef(false);
  const [curText, setCurText] = useState(word ?? '');
  const [startRecord, setStartRecord] = useState(false);
  const [statusText, setStatusText] = useState('');
  const doRecordRef = useRef(false);
  const [recording, setRecording] = useState(false);
  // const [myChanged, setMyChanged] = useState(false);
  const { keyTermId } = useArtifactType();

  const {
    toolsChanged,
    toolChanged,
    startSave,
    saveRequested,
    clearRequested,
    clearCompleted,
    // isChanged,
  } = useContext(UnsavedContext).state;
  const t: IKeyTermsStrings = useSelector(keyTermsSelector, shallowEqual);
  const saving = useRef(false);
  const { showMessage } = useSnackBar();

  const handleSetCanSave = (valid: boolean) => {
    if (valid !== canSaveRef.current) {
      canSaveRef.current = valid;
      setCanSave(valid);
      setCanSaveRecording(valid);
      if (valid) toolChanged(toolId, true);
    }
  };

  const editorRef = useRef<HTMLDivElement>(null);

  const onRecording = (r: boolean) => {
    setRecording(r);
    // Save sits above the recorder; bring it back even when the editor is
    // taller than the visible part of the table.
    if (!r && editorRef.current) scrollBelowHeader(editorRef.current);
  };

  // The editor sits in a scrolling table and the recorder keeps growing after
  // recording starts, so follow its size to keep Stop on screen (TT-7533).
  useEffect(() => {
    const editor = editorRef.current;
    if (!recording || !editor) return;
    const observer = new ResizeObserver(() =>
      keepRecorderBottomVisible(editor)
    );
    observer.observe(editor);
    return () => observer.disconnect();
  }, [recording]);

  const handleTextChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (recording) {
      showMessage(t.recording);
      return;
    }
    setCurText(e.target.value);
    onTextChange && onTextChange(e.target.value, row);
    toolChanged(toolId, true);
  };

  const handleRecord = () => {
    setPlaying(false);
    setItemPlaying(false);
    setCommentPlaying(false, true);
    setStartRecord(true);
    setCommentRecording(true);
    onSetRecordRow(row);
  };

  const handleOk = () => {
    if (saving.current) {
      showMessage(t.saving);
      return;
    }
    saving.current = true;
    //start the passage recorder if it's going...
    if (!saveRequested(toolId)) {
      startSave(toolId);
    }
    onOk(row);
    setStatusText(t.saving);
    if (doRecordRef.current) setCommentRecording(false);
  };

  const reset = () => {
    if (doRecordRef.current) setCommentRecording(false);
    setStatusText('');
    setCurText('');
    doRecordRef.current = false;
    clearCompleted(toolId);
    saving.current = false;
    onSetRecordRow(undefined);
  };

  const handleCancel = () => {
    onCancel();
    reset();
  };

  useEffect(() => {
    return () => {
      if (doRecordRef.current) setCommentRecording(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // WHen cancelling this logic tries to save
  useEffect(() => {
    if (saveRequested(toolId)) handleOk();
    else {
      saving.current = false;
      setStatusText('');
      if (clearRequested(toolId)) handleCancel();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsChanged]);

  useEffect(() => {
    if (startRecord)
      try {
        waitForIt(
          'stop playing',
          () => !playing && !itemPlaying && !commentPlaying,
          () => false,
          100
        ).then(() => {
          doRecordRef.current = true;
          setStartRecord(false);
        });
      } catch {
        //do it anyway...
        doRecordRef.current = true;
        setStartRecord(false);
      }
  }, [startRecord, playing, itemPlaying, commentPlaying]);

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.target.length]);

  const handleMouseDownSave = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
  };

  const hasContent = () => doRecordRef.current || Boolean(curText);

  return (
    <ColumnDiv ref={editorRef}>
      <FormControl sx={{ width: 'max-content' }} variant="outlined">
        <InputLabel htmlFor="outlined-adornment-term">{'\u200B'}</InputLabel>
        <StyledInput
          id="outlined-adornment-term"
          sx={{ borderRadius: '24px', py: 0, mb: 1 }}
          value={curText}
          disabled={!onTextChange}
          onChange={handleTextChange}
          size="small"
          multiline
          placeholder={t.addTargetWord}
          startAdornment={
            <InputAdornment position="start">
              <Tooltip title={t.record}>
                <IconButton
                  id="record-translation"
                  aria-label="record target term"
                  onClick={handleRecord}
                  onMouseDown={handleMouseDownSave}
                  disabled={commentRecording || recording || !onTextChange}
                  edge="start"
                >
                  <MicIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </InputAdornment>
          }
          endAdornment={
            <InputAdornment position="end">
              {hasContent() && (
                <>
                  <Tooltip title={t.save}>
                    <span>
                      <IconButton
                        id="save-translation"
                        aria-label="save target term"
                        onClick={handleOk}
                        onMouseDown={handleMouseDownSave}
                        disabled={recording || (!canSave && !curText)}
                        edge="end"
                      >
                        <CheckIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title={t.cancel}>
                    <span>
                      <IconButton
                        id="cancel-translation"
                        aria-label="save target term"
                        onClick={handleCancel}
                        onMouseDown={handleMouseDownSave}
                        disabled={recording}
                        edge="end"
                      >
                        <CancelIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </>
              )}
            </InputAdornment>
          }
        />
      </FormControl>
      {doRecordRef.current && (
        <MediaRecord
          toolId={toolId}
          onRecording={onRecording}
          afterUploadCb={afterUploadCb}
          pendingRestore={pendingRestore}
          passageId={passageId}
          artifactId={keyTermId}
          defaultFilename={fileName}
          allowWave={false}
          setCanSave={handleSetCanSave}
          setStatusText={setStatusText}
          height={200}
          width={350}
          autoStart={true}
          allowDeltaVoice={false}
          allowNoNoise={false}
        />
      )}
      <StatusMessage variant="caption">{statusText}</StatusMessage>
    </ColumnDiv>
  );
}
