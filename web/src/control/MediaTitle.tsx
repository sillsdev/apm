import {
  useState,
  ChangeEvent,
  MouseEvent,
  useEffect,
  useRef,
  useContext,
  useMemo,
} from 'react';
import {
  Box,
  BoxProps,
  IconButton,
  InputLabel,
  InputAdornment,
  FormControl,
  Typography,
  TypographyProps,
  Tooltip,
  TextField,
  FormControlLabel,
} from '@mui/material';
// import SendIcon from '@mui/icons-material/Send';
import RecordOrUploadIcon from '../control/RecordOrUpload';
import PlayIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import { styled } from '@mui/material';
import { useSelector, shallowEqual } from 'react-redux';
import { IMediaTitleStrings, ISharedStrings } from '../model';
import { useSnackBar } from '../hoc/SnackBar';
import {
  mediaTitleSelector,
  pickerSelector,
  sharedSelector,
} from '../selector';
import { waitForIt } from '../utils';
import MediaPlayer from '../components/MediaPlayer';
import { LangTag, LanguagePicker } from 'mui-language-picker';
import { ILanguage } from './Language';
import { UnsavedContext } from '../context/UnsavedContext';
import TitleTabs from '../components/TitleTabs';
import { useTitleRecorderLock } from '../components/useTitleRecorderLock';
import BigDialog from '../hoc/BigDialog';
import { useGlobal } from '../context/useGlobal';

interface IStartProps {
  titlekey: string;
  mediaId: string;
  handlePlay: (e: any) => void;
  handleMouseDownSave: (event: MouseEvent<HTMLButtonElement>) => void;
  recording: boolean;
  disabled: boolean | undefined;
  playing: boolean;
  handleRecord: (e: any) => void;
  onRecording?: (recording: boolean) => void;
}
const TitleStart = ({
  titlekey,
  mediaId,
  handlePlay,
  handleMouseDownSave,
  recording,
  disabled,
  playing,
  handleRecord,
  onRecording,
}: IStartProps) => {
  const t: IMediaTitleStrings = useSelector(mediaTitleSelector, shallowEqual);

  return (
    <InputAdornment position="start">
      <>
        {onRecording && !disabled && (
          <Tooltip title={t.recordOrUpload}>
            <IconButton
              id={`${titlekey}record`}
              aria-label="record"
              onClick={handleRecord}
              onMouseDown={handleMouseDownSave}
              disabled={recording}
              edge="start"
            >
              <RecordOrUploadIcon />
            </IconButton>
          </Tooltip>
        )}
        {mediaId && (
          <Tooltip title={t.playPause}>
            <IconButton
              id={`${titlekey}play`}
              aria-label="play"
              onClick={handlePlay}
              onMouseDown={handleMouseDownSave}
              disabled={false}
              edge="start"
            >
              {playing ? (
                <PauseIcon fontSize="small" />
              ) : (
                <PlayIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>
        )}
      </>
    </InputAdornment>
  );
};

// see: https://mui.com/material-ui/customization/how-to-customize/
export interface ColumnDivProps extends BoxProps {
  noLabel?: boolean;
}
export const ColumnDiv = styled(Box, {
  shouldForwardProp: (prop) => prop !== 'noLabel',
})<ColumnDivProps>(({ noLabel }) => ({
  display: 'flex',
  flexDirection: 'column',
  ...(noLabel
    ? {
        '& legend': { display: 'none' },
      }
    : {}),
}));

const StatusMessage = styled(Typography)<TypographyProps>(({ theme }) => ({
  marginRight: theme.spacing(2),
  alignSelf: 'center',
  color: theme.palette.primary.dark,
}));

interface IProps {
  titlekey: string;
  label: string;
  mediaId: string;
  title: string;
  defaultFilename: string;
  language?: ILanguage;
  onTextChange?: (txt: string) => string;
  onLangChange?: (lang: ILanguage) => void;
  useplan?: string;
  helper?: string;
  canRecord?: () => boolean | Promise<boolean>;
  onRecording?: (recording: boolean) => void;
  onMediaIdChange: (mediaId: string) => void;
  disabled?: boolean;
  required?: boolean;
  passageId?: string;
  /** Section id for titleMediafile restore after pending retry (TT-7363). */
  sectionId?: string;
}

/** The unsaved-changes tool ids a MediaTitle registers: its title and its recording. */
export const mediaTitleToolIds = (titlekey: string) => [
  'MediaTitle-' + titlekey,
  'MediaTitle-' + titlekey + 'rec',
];

export default function MediaTitle(props: IProps) {
  const {
    titlekey,
    label,
    mediaId,
    title,
    defaultFilename,
    language,
    helper,
    canRecord,
    onTextChange,
    onLangChange,
    onRecording,
    onMediaIdChange,
    useplan,
    disabled,
    required,
    passageId,
    sectionId,
  } = props;
  const [canSaveRecording, setCanSaveRecording] = useState(false);
  const [curText, setCurTextx] = useState(title ?? '');
  const curTextRef = useRef(curText);
  const isFocusedRef = useRef(false);
  const prevTitleKeyRef = useRef(titlekey);
  const [startRecord, setStartRecord] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [helperText, setHelperText] = useState('');
  const [showRecorder, setShowRecorder] = useState(false);
  const langRef = useRef(language);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [srcMediaId, setSrcMediaId] = useState('');
  const langEl = useRef<any>(undefined);
  const t: IMediaTitleStrings = useSelector(mediaTitleSelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const saving = useRef(false);
  const lt = useSelector(pickerSelector, shallowEqual);
  const { showMessage } = useSnackBar();
  const {
    toolChanged,
    toolsChanged,
    startSave,
    saveRequested,
    saveCompleted,
    clearRequested,
    clearCompleted,
    // isChanged,
  } = useContext(UnsavedContext).state;

  // Track playing media globally to coordinate playback (only one plays at a time)
  const [playingMediaId, setPlayingMediaId] = useGlobal('playingMediaId');
  const setCurText = (text: string) => {
    setCurTextx(text);
    curTextRef.current = text;
  };
  useEffect(() => setHelperText(helper ?? ''), [helper]);

  useEffect(() => {
    if (saveRequested(toolId) && !saving.current) {
      if (canSaveRecording) handleOk();
      else {
        saveCompleted(toolId);
      }
    } else if (clearRequested(toolId)) {
      reset();
      clearCompleted(toolId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsChanged, canSaveRecording]);

  const [toolId, recToolId] = useMemo(
    () => mediaTitleToolIds(titlekey),
    [titlekey]
  );
  const { saving: recorderSaving, setAttachingTitle } =
    useTitleRecorderLock(recToolId);

  useEffect(() => {
    if (prevTitleKeyRef.current !== titlekey) {
      prevTitleKeyRef.current = titlekey;
      isFocusedRef.current = false;
      setCurText(title ?? '');
      return;
    }
    if (!isFocusedRef.current) {
      setCurText(title ?? '');
    }
  }, [title, titlekey]);

  useEffect(() => {
    langRef.current = language;
    if (language) setLanguageTitle(language);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  const onMyRecording = (r: boolean) => {
    if (r) {
      toolChanged(toolId, true);
      toolChanged(recToolId, true);
    }
    setRecording(r);
    onRecording && onRecording(r);
    setCanSaveRecording(true);
  };

  const handleTextChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (recording) {
      showMessage(t.recording);
      return;
    }
    const value = e.target.value;
    setCurText(value);
    if (onTextChange) {
      const err = onTextChange(value);
      setHelperText(err);
    }
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    const value = curTextRef.current;
    if (onTextChange && value.trim() !== (title ?? '')) {
      const err = onTextChange(value.trim());
      setHelperText(err);
    }
  };

  const handlePlay = (e: any) => {
    e.stopPropagation();
    //on first play...tell the media player to download the media
    if (!playing && mediaId && srcMediaId !== mediaId) {
      setSrcMediaId(mediaId);
    }
    const newPlaying = !playing;
    setPlaying(newPlaying);
    // Update the global playing media ID so other players can stop
    setPlayingMediaId(newPlaying ? mediaId : '');
  };
  const handleRecord = async (e: any) => {
    e.stopPropagation();
    if (canRecord) {
      const allowed = await canRecord();
      if (!allowed) {
        return;
      }
    }
    setPlaying(false);
    setStartRecord(true);
  };
  const setLanguageTitle = (lang: ILanguage) =>
    setCurText(lang?.bcp47 ? `${lang.languageName} (${lang?.bcp47})` : '');

  const setCode = (bcp47: string) => {
    if (langRef.current) {
      langRef.current = { ...langRef.current, bcp47 };
      setLanguageTitle(langRef.current);
      onLangChange && onLangChange(langRef.current);
    }
  };

  const setLangname = (languageName: string) => {
    if (langRef.current) {
      langRef.current = { ...langRef.current, languageName };
      setLanguageTitle(langRef.current);
      onLangChange && onLangChange(langRef.current);
    }
  };

  const setFont = (font: string) => {
    if (langRef.current) {
      langRef.current = { ...langRef.current, font };
      onLangChange && onLangChange(langRef.current);
    }
  };

  const setInfo = (info: LangTag) => {
    if (langRef.current) {
      langRef.current = { ...langRef.current, info };
      onLangChange && onLangChange(langRef.current);
    }
  };

  const handleOk = (e?: any) => {
    e?.stopPropagation();
    if (saving.current) {
      showMessage(t.saving);
      return;
    }
    saving.current = true;
    if (onRecording && !saveRequested(recToolId)) {
      startSave(recToolId);
    }
    setStatusText(t.saving);
    onMyRecording(false);
  };

  const handleLangPick = (e: any) => {
    langEl.current?.click();
    e.stopPropagation();
  };

  const reset = () => {
    setRecording(false);
    setShowRecorder(false);
    setStatusText('');
    saving.current = false;
    onMyRecording(false);
    setCanSaveRecording(false);
    toolChanged(toolId, false);
    toolChanged(recToolId, false);
  };

  // Stop playing when another media starts playing elsewhere (e.g., in action column)
  useEffect(() => {
    if (playingMediaId !== mediaId && playing) {
      setPlaying(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playingMediaId, mediaId]);

  useEffect(() => {
    if (startRecord)
      waitForIt(
        'stop playing',
        () => !playing, //canRecord(),
        () => false,
        100
      ).finally(() => {
        setStartRecord(false);
        setShowRecorder(true);
      });
  }, [startRecord, playing]);

  const handleMouseDownSave = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== 'TAB') e.stopPropagation();
  };

  const playEnded = () => {
    setPlaying(false);
    // Clear the global playing media ID when playback ends
    if (playingMediaId === mediaId) {
      setPlayingMediaId('');
    }
  };

  const TitleText = useMemo(
    () => (
      <TextField
        id={`${titlekey}adornment`}
        label={label}
        value={curText}
        onClick={language ? handleLangPick : undefined}
        onChange={handleTextChange}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        helperText={helperText}
        size="small"
        multiline
        disabled={disabled}
        required={required}
        InputProps={{
          startAdornment: (
            <TitleStart
              titlekey={titlekey}
              mediaId={mediaId}
              handlePlay={handlePlay}
              handleMouseDownSave={handleMouseDownSave}
              recording={recording}
              disabled={disabled}
              playing={playing}
              handleRecord={handleRecord}
              onRecording={onRecording}
            />
          ),
        }}
      />
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      curText,
      title,
      titlekey,
      recording,
      mediaId,
      canSaveRecording,
      disabled,
      helperText,
      playing,
    ]
  );

  const handleMediaIdChange = (mediaId: string) => {
    showMessage(ts.uploadSuccess);
    onMediaIdChange(mediaId);
  };

  const handleNoClose = () => {
    if (recorderSaving) showMessage(t.saving);
    else if (canSaveRecording) showMessage(t.unsavedChanges);
    else setShowRecorder(false);
  };

  return (
    <ColumnDiv noLabel={label === '\uFEFF'}>
      <FormControl
        sx={{ width: 'max-content', py: 1 }}
        variant="outlined"
        disabled={disabled}
      >
        <InputLabel htmlFor={`${titlekey}adornment`}>{'\u200B'}</InputLabel>
        {TitleText}
        {language && (
          <FormControlLabel
            sx={{ display: 'none' }}
            id={`${titlekey}language`}
            ref={langEl}
            control={
              <LanguagePicker
                value={language?.bcp47 ?? 'und'}
                name={language.languageName}
                font={language.font}
                setCode={setCode}
                setName={setLangname}
                setFont={setFont}
                setInfo={setInfo}
                t={lt}
              />
            }
            label=""
          />
        )}
      </FormControl>
      {showRecorder && (
        <BigDialog
          title={t.provideAudio.replace('{0}', curText)}
          isOpen={showRecorder}
          onOpen={handleNoClose}
          showTopCloseButton={!recorderSaving}
        >
          <TitleTabs
            onRecording={onMyRecording}
            defaultFilename={defaultFilename}
            mediaId={mediaId}
            titlekey={titlekey}
            onMediaIdChange={handleMediaIdChange}
            onDialogVisible={() => setShowRecorder(false)}
            myPlanId={useplan}
            passageId={passageId}
            sectionId={sectionId}
            playing={playing}
            saving={recorderSaving}
            onAttachingTitle={setAttachingTitle}
          />
        </BigDialog>
      )}
      <MediaPlayer
        srcMediaId={srcMediaId}
        requestPlay={playing}
        onEnded={playEnded}
        onCancel={playEnded}
      />
      <StatusMessage variant="caption">{statusText}</StatusMessage>
    </ColumnDiv>
  );
}
