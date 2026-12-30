import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import type Memory from '@orbit/memory';
import {
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  FormControlLabel,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import CloudDoneOutlinedIcon from '@mui/icons-material/CloudDoneOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import HideSourceIcon from '@mui/icons-material/HideSource';
import UndoIcon from '@mui/icons-material/Undo';
import {
  IAudioReplaceStrings,
  IMainStrings,
  IMediaTitleStrings,
  ISharedStrings,
  Replacement,
} from '../../model';
import { MediaFileD } from '../../model/mediafile';
import { MediaReplacementD } from '../../model/mediareplacement';
import {
  audioReplaceSelector,
  mainSelector,
  mediaTitleSelector,
  sharedSelector,
} from '../../selector';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import { useGetGlobal, useGlobal } from '../../context/useGlobal';
import { AlertSeverity, useSnackBar } from '../../hoc/SnackBar';
import { useOrbitData } from '../../hoc/useOrbitData';
import {
  getVernacularMediaRec,
  originalReplacementIds,
  related,
  unversionedRenderingUrl,
  unversionedReplacements,
  useAssociateReplacementsWithVersion,
  useAttachRendering,
  useClearUnversionedReplacements,
  useDeleteReplacement,
  useDeleteUnversionedReplacements,
  useDiscardUnversionedRendering,
  useLoadMediaBlob,
  useSaveRendering,
  useSaveReplacement,
  useSaveUnversionedReplacements,
  useUnversionedRenderingBlob,
  useUpdateReplacement,
  versionReplacements,
} from '../../crud';
import { findRecord } from '../../crud/tryFindRecord';
import { useRenderReplacements } from '../../crud/useRenderReplacements';
import { useMobile, useMyNavigate } from '../../utils';
import { infoMsg } from '../../utils/infoMsg';
import { logError, Severity } from '../../utils/logErrorService';
import { toError } from '../../utils/toError';
import { AudioPlayer, type AudioPlayerHandle } from '../AudioPlayer';
import AddReplacementDialog from './AddReplacementDialog';
import { formatTime } from '../../control/formatTime';
import { composeReplacements } from '../../utils/audioUtils';
import {
  composedToOriginalTime,
  type OffsetEntry,
  originalToComposedTime,
} from '../../utils/composedTime';
import { AudioAiError, AudioAiErrorCode } from '../../utils/audioAiError';

interface IProps {
  passageId: string;
  speaker: string;
  initialSelection: { start: number; end: number } | null;
  onExit: () => void;
  onExitCanceled: () => void;
}

type UndoEntry = { type: 'edit' | 'delete'; before: Replacement };

/** The rendered audio: the unversioned rendering or an AI-rendered active version. */
interface Rendering {
  audio: Blob;
  isUnversioned: boolean;
}

interface RenderedAudio {
  rendering: Rendering | null;
  replacements: Replacement[];
}

const sameReplacementContent = (a: Replacement, b: Replacement) =>
  a.title === b.title &&
  a.note === b.note &&
  a.name === b.name &&
  a.selection.start === b.selection.start &&
  a.selection.end === b.selection.end &&
  a.audio === b.audio;

/** A replacement's audio file. */
const replacementMedia = (memory: Memory, replacementId: string) =>
  findRecord(
    memory,
    'mediafile',
    related(
      findRecord(memory, 'mediareplacement', replacementId),
      'replacementMediafile'
    ) ?? ''
  ) as MediaFileD | undefined;

export function ReplaceAudio({
  passageId,
  speaker,
  initialSelection,
  onExit,
  onExitCanceled,
}: IProps) {
  const navigate = useMyNavigate();
  const t: IAudioReplaceStrings = useSelector(
    audioReplaceSelector,
    shallowEqual
  );
  const tm: IMainStrings = useSelector(mainSelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const tt: IMediaTitleStrings = useSelector(mediaTitleSelector, shallowEqual);
  const { setHideOverlay: setHideMobileHeader } = usePassageDetailContext();
  const { isMobile } = useMobile();
  const [memory] = useGlobal('memory');
  const [errorReporter] = useGlobal('errorReporter');
  const getGlobal = useGetGlobal();
  const [, setGlobalBusy] = useGlobal('importexportBusy');
  const [, setBusyMessage] = useGlobal('busyMessage');
  const passageAudio = getVernacularMediaRec(passageId, memory) as MediaFileD;
  const renderSourceId = related(passageAudio, 'renderSourceMedia') as
    string | null;
  const updateReplacement = useUpdateReplacement(passageId);
  const deleteReplacement = useDeleteReplacement();
  const deleteUnversionedReplacements = useDeleteUnversionedReplacements();
  const discardUnversionedRendering = useDiscardUnversionedRendering();
  const clearUnversionedReplacements = useClearUnversionedReplacements();
  const associateReplacementsWithVersion =
    useAssociateReplacementsWithVersion();
  const mediaReplacements =
    useOrbitData<MediaReplacementD[]>('mediareplacement');
  const { uploadRecordings, saveUnversionedReplacements } =
    useSaveUnversionedReplacements(passageId);
  const saveReplacement = useSaveReplacement(passageId);
  const saveRendering = useSaveRendering(passageId);
  const attachRendering = useAttachRendering(passageId);
  const loadMediaBlob = useLoadMediaBlob();
  const loadUnversionedRendering = useUnversionedRenderingBlob(passageId);

  const { showMessage } = useSnackBar();
  const playerRef = useRef<AudioPlayerHandle>(null);
  // Set when the page closes, so a running rendering stops being polled; the job keeps running on the server.
  const pageClosedRef = useRef(false);
  const { savedJob, clearJob, requestRendering, resumeRendering } =
    useRenderReplacements(passageAudio?.id, pageClosedRef);
  // This is the renderSource version, if present; otherwise, the passage version
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [menuAnchorEl, setMenuAnchorEl] = useState<null | HTMLElement>(null);
  const [selection, setSelection] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [replacements, setReplacements] = useState<Replacement[]>([]);
  const [saving, setSaving] = useState(false);
  const [editingReplacement, setEditingReplacement] =
    useState<Replacement | null>(null);
  const [renderedBlob, setRenderedBlob] = useState<Rendering | null>(null);
  const [showRendered, setShowRendered] = useState(false);
  // The Reset target: the replacements the rendering was made from or, without
  // rendered audio, those that the page loaded with.
  const [activeReplacements, setActiveReplacements] = useState<Replacement[]>(
    []
  );
  const [versionNote, setVersionNote] = useState('');
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);

  const [composedAudio, setComposedAudio] = useState<Blob | null>(null);
  const [highlights, setHighlights] = useState<
    { start: number; end: number; color: string }[]
  >([]);
  const offsetMapRef = useRef<OffsetEntry[]>([]);
  // When editing a replacement, holds the composed audio/highlights/offsetMap
  // computed from all replacements EXCEPT the one being edited.
  const editSourceRef = useRef<{
    blob: Blob;
    highlights: { start: number; end: number; color: string }[];
    offsetMap: OffsetEntry[];
  } | null>(null);

  // Only the top header row shows while this page is open.
  useEffect(() => {
    setHideMobileHeader(true);
    return () => setHideMobileHeader(false);
  }, [setHideMobileHeader]);

  const setBusy = (message: string | null) => {
    if (pageClosedRef.current) return;
    setGlobalBusy(message !== null);
    setBusyMessage(message ?? '');
  };

  const leave = () => {
    setBusy(null);
    pageClosedRef.current = true;
    onExit();
  };

  const haveReplacementsChanged = useMemo(() => {
    if (replacements.length !== activeReplacements.length) return true;
    return replacements.some(
      (r) => !activeReplacements.find((s) => sameReplacementContent(r, s))
    );
  }, [replacements, activeReplacements]);

  const hasUnsavedChanges = !!renderedBlob && haveReplacementsChanged;

  /** Loads an AI-rendered version and the replacements it was made from. */
  const loadRenderedVersion = async (audio: Blob): Promise<RenderedAudio> => {
    const sourceReplacements = await versionReplacements(
      memory,
      passageId,
      passageAudio.id,
      loadMediaBlob
    );
    // Unversioned replacements from mid-session cannot be preserved after
    // a rendering is already present.
    await clearUnversionedReplacements(passageId);
    return {
      rendering: { audio, isUnversioned: false },
      replacements: sourceReplacements,
    };
  };

  const loadSaved = async (
    activeAudio: Blob,
    jobIsRunning: boolean
  ): Promise<RenderedAudio> => {
    const loadUnversioned = () =>
      unversionedReplacements(memory, passageId, loadMediaBlob);

    if (jobIsRunning)
      return { rendering: null, replacements: await loadUnversioned() };

    if (unversionedRenderingUrl(memory, passageId)) {
      const audio = await loadUnversionedRendering();
      return {
        rendering: audio ? { audio, isUnversioned: true } : null,
        replacements: await loadUnversioned(),
      };
    }

    if (renderSourceId) return loadRenderedVersion(activeAudio);

    return { rendering: null, replacements: await loadUnversioned() };
  };

  // Load passage audio, rendered audio, and existing replacements
  const loadInitial = async (cancelled: () => boolean) => {
    setBusy('');

    const activeAudio = await loadMediaBlob(passageAudio.id);
    if (cancelled()) return;
    if (!activeAudio) {
      showMessage(ts.fileNotFound);
      return;
    }

    // If the active version is AI-rendered, the source is its source version; otherwise, use the raw passage audio
    let source = activeAudio;
    if (renderSourceId) {
      const renderSource = await loadMediaBlob(renderSourceId);
      if (!renderSource) {
        showMessage(ts.fileNotFound);
        return;
      }
      source = renderSource;
    }

    setVersionNote(passageAudio?.attributes?.note ?? '');

    const currentJob = savedJob();
    const rendering = await loadSaved(activeAudio, !!currentJob);
    setRenderedBlob(rendering.rendering);
    setActiveReplacements(rendering.replacements);
    setReplacements(rendering.replacements);

    // If there is an AI rendering, and the user has no selection being imported, show the rendering
    if (rendering.rendering && !initialSelection) setShowRendered(true);

    const composed = await composeReplacements(source, rendering.replacements);
    setComposedAudio(composed.blob);
    setHighlights(composed.highlights);
    offsetMapRef.current = composed.offsetMap;
    // Set last: the page counts as loading until sourceBlob is set.
    setSourceBlob(source);

    if (currentJob) {
      waitForRendering(async () => ({
        audio: await resumeRendering(currentJob),
        madeFrom: rendering.replacements,
      }));
    } else setBusy(null);
  };

  useEffect(() => {
    let cancelled = false;
    pageClosedRef.current = false;
    loadInitial(() => cancelled);
    return () => {
      cancelled = true;
      setBusy(null);
      pageClosedRef.current = true;
    };
  }, []);

  // When the replacements change, compose their clips into the passage audio
  useEffect(() => {
    if (!sourceBlob) return; // Still loading; loadInitial composes the first audio.
    if (replacements.length === 0) {
      setComposedAudio(null);
      setHighlights([]);
      offsetMapRef.current = [];
      return;
    }

    let cancelled = false;

    composeReplacements(sourceBlob, replacements).then((result) => {
      if (!cancelled) {
        setComposedAudio(result.blob);
        setHighlights(result.highlights);
        offsetMapRef.current = result.offsetMap;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [replacements]);

  const confirmExit = () => {
    setConfirmExitOpen(false);
    leave();
  };

  const cancelExit = () => {
    setConfirmExitOpen(false);
    onExitCanceled();
  };

  // Guard browser refresh / tab close
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  // Exit, header Back and browser Back all go back in the browser history
  const handleBack = useEffectEvent(() => {
    if (hasUnsavedChanges) setConfirmExitOpen(true);
    else leave();
  });

  useEffect(() => {
    window.addEventListener('popstate', handleBack);
    return () => window.removeEventListener('popstate', handleBack);
  }, []);

  // Apply the initial selection once the page has loaded
  useEffect(() => {
    if (!sourceBlob || !initialSelection) return;

    const hasConflict = replacements.some(
      (r) =>
        initialSelection.start < r.selection.end &&
        initialSelection.end > r.selection.start
    );
    if (hasConflict) {
      showMessage(t.selectionOverlaps);
      return;
    }

    playerRef.current?.updateSelection({
      start: originalToComposedTime(
        initialSelection.start,
        offsetMapRef.current
      ),
      end: originalToComposedTime(initialSelection.end, offsetMapRef.current),
    });
  }, [sourceBlob]);

  useEffect(() => {
    if (!selection) return;
    const hasConflict = replacements.some(
      (r) =>
        selection.start < r.selection.end && selection.end > r.selection.start
    );
    if (hasConflict) {
      playerRef.current?.updateSelection(null);
      playerRef.current?.setTime(0);
      playerRef.current?.resetZoom();
    }
  }, [replacements]);

  const handleDialogContinue = async (data: {
    title: string;
    note: string;
    name: string;
    selection: { start: number; end: number };
    replacementDuration: number;
    audio: Blob;
  }) => {
    setSaving(true);
    try {
      const isEdit = !!editingReplacement;
      // When editing, selection coordinates are in edit-excluded composed time,
      // so we must use the edit-excluded offset map to convert back to original time.
      const activeOffsetMap = isEdit
        ? (editSourceRef.current?.offsetMap ?? [])
        : offsetMapRef.current;
      const newSelection = {
        start: composedToOriginalTime(data.selection.start, activeOffsetMap),
        end: composedToOriginalTime(data.selection.end, activeOffsetMap),
      };

      const audioChanged = !isEdit || data.audio !== editingReplacement.audio;
      const newAudio = audioChanged ? data.audio : undefined;

      if (isEdit) {
        setUndoStack((prev) => [
          ...prev,
          { type: 'edit', before: editingReplacement! },
        ]);
        if (!renderedBlob)
          await updateReplacement(editingReplacement.id, {
            title: data.title,
            note: data.note,
            name: data.name,
            selectionStart: newSelection.start,
            selectionEnd: newSelection.end,
            audio: newAudio,
          });
        setReplacements((prev) =>
          prev.map((r) =>
            r.id === editingReplacement.id
              ? {
                  ...r,
                  title: data.title,
                  note: data.note,
                  name: data.name,
                  audio: newAudio ?? r.audio,
                  selection: newSelection,
                }
              : r
          )
        );
      } else {
        const replacement: Omit<Replacement, 'id'> = {
          title: data.title,
          note: data.note,
          name: data.name,
          selection: newSelection,
          audio: data.audio,
          versionId: null,
        };
        const id = renderedBlob
          ? crypto.randomUUID()
          : await saveReplacement(replacement);
        // The save failed and has already said so; the dialog stays open.
        if (!id) return;
        setReplacements((prev) => [...prev, { ...replacement, id }]);
      }

      setAddDialogOpen(false);
      setEditingReplacement(null);
      editSourceRef.current = null;

      playerRef.current?.updateSelection(null);
      playerRef.current?.setTime(0);
      playerRef.current?.resetZoom();
    } catch {
      // save/update failed — dialog stays open
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteReplacement = async (id: string) => {
    const target = replacements.find((r) => r.id === id);
    if (!target) return;
    setSaving(true);
    try {
      if (!renderedBlob) await deleteReplacement(id);
      setUndoStack((prev) => [...prev, { type: 'delete', before: target }]);
      setReplacements((prev) => prev.filter((r) => r.id !== id));
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async () => {
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    setSaving(true);
    try {
      if (entry.type === 'edit') {
        const current = replacements.find((r) => r.id === entry.before.id);
        const audioChanged = current?.audio !== entry.before.audio;
        if (!renderedBlob)
          await updateReplacement(entry.before.id, {
            title: entry.before.title,
            note: entry.before.note,
            name: entry.before.name,
            selectionStart: entry.before.selection.start,
            selectionEnd: entry.before.selection.end,
            audio: audioChanged ? entry.before.audio : undefined,
          });
        setReplacements((prev) =>
          prev.map((r) => (r.id === entry.before.id ? entry.before : r))
        );
        setUndoStack((prev) => prev.slice(0, -1));
      } else if (renderedBlob) {
        setReplacements((prev) => [...prev, entry.before]);
        setUndoStack((prev) => prev.slice(0, -1));
      } else {
        const newId = await saveReplacement(entry.before);
        if (!newId) return;

        const oldId = entry.before.id;
        setUndoStack((prev) =>
          prev
            .slice(0, -1)
            .map((e) =>
              e.before.id === oldId
                ? { ...e, before: { ...e.before, id: newId } }
                : e
            )
        );
        setActiveReplacements((prev) =>
          prev.map((s) => (s.id === oldId ? { ...s, id: newId } : s))
        );
        setReplacements((prev) => [...prev, { ...entry.before, id: newId }]);
      }
    } finally {
      setSaving(false);
    }
  };

  const [keepReplacements, setKeepReplacements] = useState(true);

  const [confirmRenderOpen, setConfirmRenderOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [confirmDiscardExitOpen, setConfirmDiscardExitOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const handleRenderClick = () => {
    if (renderedBlob?.isUnversioned) {
      setConfirmRenderOpen(true);
    } else {
      renderReplacements();
    }
  };

  const isActive = (r: Replacement) =>
    activeReplacements.some(
      (a) => a.id === r.id && sameReplacementContent(a, r)
    );

  /** Goes back to the AI-rendered version, keeping the changes on screen. */
  const returnToRenderedVersion = async () => {
    try {
      const activeAudio = await loadMediaBlob(passageAudio.id);
      if (!activeAudio) return;
      const loaded = await loadRenderedVersion(activeAudio);
      setRenderedBlob(loaded.rendering);
      setActiveReplacements(loaded.replacements);
      setVersionNote(passageAudio.attributes?.note ?? '');
    } catch (err) {
      logError(
        Severity.error,
        errorReporter,
        infoMsg(toError(err), 'show AI-rendered version failed')
      );
    }
  };

  /**
   * Waits for a rendering, shows it, and clears its saved job. If the page
   * closed first, the job is kept, so the page waits for it again when it opens.
   */
  const waitForRendering = async (
    render: () => Promise<{ audio: Blob; madeFrom: Replacement[] }>
  ) => {
    setBusy(t.renderWait);
    try {
      const { audio, madeFrom } = await render();
      await saveRendering(audio);
      setActiveReplacements(madeFrom);
      setRenderedBlob({ audio, isUnversioned: true });
      setUndoStack([]);
      setShowRendered(true);
      setVersionNote('');
    } catch (err) {
      if (err instanceof AudioAiError && err.code === AudioAiErrorCode.canceled)
        return; // The page closed.
      showMessage(t.renderFailed, AlertSeverity.Error);
      // The job is saved only once the server has accepted it.
      if (savedJob() && renderSourceId) await returnToRenderedVersion();
    }
    setBusy(null);
    await clearJob();
  };

  const renderReplacements = async () => {
    setConfirmRenderOpen(false);
    // The request checks too, but only after the recordings have uploaded.
    if (getGlobal('offline') || !getGlobal('connected')) {
      showMessage(ts.mustBeOnline);
      return;
    }
    await waitForRendering(async () => {
      // Without rendered audio, the replacements are already saved.
      const uploads = renderedBlob
        ? await uploadRecordings(
            replacements.filter((r) => r.versionId || !isActive(r))
          )
        : undefined;
      let madeFrom = replacements;
      const audio = await requestRendering({
        source: sourceBlob!,
        replacements,
        onAccepted: async () => {
          if (!uploads) return;
          madeFrom = await saveUnversionedReplacements(replacements, uploads);
          setReplacements(madeFrom);
          setRenderedBlob(null);
          setUndoStack([]);
        },
      });
      return { audio, madeFrom };
    });
  };

  const handleUseThisVersion = async () => {
    setBusy('');
    try {
      const versionId = await attachRendering(
        renderSourceId ?? passageAudio.id,
        versionNote,
        speaker
      );
      await associateReplacementsWithVersion(passageId, versionId);
      navigate(-1);
    } catch (err) {
      console.error('use this version error:', toError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDiscardAndExitClick = () => {
    setMenuAnchorEl(null);
    setConfirmDiscardExitOpen(true);
  };

  const discardAndExit = async () => {
    setConfirmDiscardExitOpen(false);
    setBusy('');
    try {
      if (hasUnsavedChanges && keepReplacements) {
        const uploads = await uploadRecordings(
          replacements.filter((r) => !isActive(r))
        ).catch(() => undefined); // uploadRecordings has logged it.
        if (!uploads) {
          showMessage(tt.uploadFailed, AlertSeverity.Error);
          return;
        }
        await saveUnversionedReplacements(replacements, uploads);
      }
      setRenderedBlob(null); // Turns off the leave warning.
      await discardUnversionedRendering(passageId);
      await deleteUnversionedReplacements(passageId, keepReplacements);
      navigate(-1);
    } finally {
      setBusy(null);
    }
  };

  const handleEditClick = async (r: Replacement) => {
    const otherReplacements = replacements.filter((rep) => rep.id !== r.id);
    editSourceRef.current = await composeReplacements(
      sourceBlob!,
      otherReplacements
    );
    setEditingReplacement(r);
    setAddDialogOpen(true);
  };

  // When editing, the dialog's range is the replacement's span, but in the
  // timing that doesn't have that replacement's audio.
  const replacementDialogSelection =
    editingReplacement && editSourceRef.current
      ? {
          start: originalToComposedTime(
            editingReplacement.selection.start,
            editSourceRef.current.offsetMap
          ),
          end: originalToComposedTime(
            editingReplacement.selection.end,
            editSourceRef.current.offsetMap
          ),
        }
      : selection;

  const handleReset = async () => {
    setBusy('');
    try {
      if (renderedBlob) setReplacements(activeReplacements);
      else {
        await deleteUnversionedReplacements(passageId);
        const resaved: Replacement[] = [];
        // One at a time: each save holds its replacement until its upload finishes.
        for (const r of activeReplacements) {
          const copy = { ...r, versionId: null };
          const id = await saveReplacement(copy);
          if (!id) return; // The save failed and has already said so.
          resaved.push({ ...copy, id });
        }
        setReplacements(resaved);
        setActiveReplacements(resaved);
      }
      setUndoStack([]);

      playerRef.current?.setTime(0);
      playerRef.current?.updateSelection(null);
    } finally {
      setBusy(null);
    }
  };

  const previousRecordings = useMemo(
    () =>
      [...originalReplacementIds(memory, passageId, mediaReplacements)]
        .map((id) => replacementMedia(memory, id))
        .filter((m) => m !== undefined),
    [memory, passageId, mediaReplacements]
  );

  type ReplacementRow =
    | { type: 'existing'; replacement: Replacement; sortKey: number }
    | { type: 'add'; sortKey: number };

  const replacementRows = useMemo(() => {
    const rows: ReplacementRow[] = replacements.map((r) => ({
      type: 'existing' as const,
      replacement: r,
      sortKey: r.selection.start,
    }));

    if (selection) {
      const isSelectionStartingOverReplacement = replacements.some((r) => {
        const startInComposed = originalToComposedTime(
          r.selection.start,
          offsetMapRef.current
        );
        return Math.abs(startInComposed - selection.start) < 0.2;
      });
      if (!isSelectionStartingOverReplacement) {
        const selOrigStart = composedToOriginalTime(
          selection.start,
          offsetMapRef.current
        );
        rows.push({ type: 'add', sortKey: selOrigStart });
      }
    }

    return rows.sort((a, b) => a.sortKey - b.sortKey);
  }, [replacements, selection]);

  // On wider screens the bottom controls are raised and centered at a max width.
  const bottomControlSx = isMobile
    ? undefined
    : { display: 'flex', mx: 'auto', maxWidth: 500, mb: 4 };

  const savedStatus = hasUnsavedChanges ? t.unsaved : t.saved;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* ─── Header ───────────────────────────────────────────── */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          bgcolor: 'primary.extraLight',
          px: 1.5,
          py: 1,
          gap: 1,
          minWidth: 0,
        }}
      >
        <GraphicEqIcon />
        <Typography sx={{ fontWeight: 600 }} noWrap>
          {t.replaceAi}
        </Typography>

        <Box sx={{ display: 'flex', alignItems: 'center', ml: 'auto', gap: 1 }}>
          {saving ? (
            <CircularProgress size={16} />
          ) : (
            !hasUnsavedChanges && <CloudDoneOutlinedIcon fontSize="small" />
          )}
          <Typography variant="body2">
            {saving ? ts.saving : savedStatus}
          </Typography>
        </Box>

        <Button
          id="pdReplaceAudioExit"
          size="small"
          onClick={() => navigate(-1)}
          sx={{
            ml: 1,
            border: '1px solid rgba(0,0,0,0.23)',
          }}
        >
          {tm.exit}
        </Button>

        <IconButton
          size="small"
          onClick={(e) => setMenuAnchorEl(e.currentTarget)}
        >
          <MoreVertIcon />
        </IconButton>
        <Menu
          anchorEl={menuAnchorEl}
          open={Boolean(menuAnchorEl)}
          onClose={() => setMenuAnchorEl(null)}
        >
          <MenuItem onClick={handleDiscardAndExitClick}>
            <HideSourceIcon fontSize="small" sx={{ mr: 1 }} />
            {t.discardAndExit}
          </MenuItem>
        </Menu>
      </Box>

      {/* ─── Main Content ─────────────────────────────────────── */}
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          px: 2,
          pt: 2,
        }}
      >
        {/* Audio player */}
        <AudioPlayer
          ref={playerRef}
          audioSource={
            showRendered
              ? renderedBlob?.audio
              : (composedAudio ?? sourceBlob ?? undefined)
          }
          height={80}
          enableDragSelection
          onSelectionChange={showRendered ? undefined : setSelection}
          highlights={showRendered ? [] : highlights}
        />

        {/* Rendered audio toggle / Reset */}
        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>
          {undoStack.length > 0 && !showRendered && (
            <IconButton size="small" onClick={handleUndo}>
              <UndoIcon fontSize="small" />
            </IconButton>
          )}
          {haveReplacementsChanged ? (
            <Button onClick={() => setConfirmResetOpen(true)}>{t.reset}</Button>
          ) : (
            renderedBlob && (
              <FormControlLabel
                control={
                  <Switch
                    checked={showRendered}
                    onChange={(_, checked) => setShowRendered(checked)}
                  />
                }
                label={t.seeRendered}
                sx={{ ml: 'auto', mr: 0 }}
              />
            )
          )}
        </Box>

        {/* Replacement rows + Add Replacement row in chronological order */}
        {!showRendered &&
          replacementRows.map((row) => {
            // Add Replacement
            if (row.type === 'add') {
              return (
                <Stack
                  key="add-replacement"
                  direction="row"
                  alignItems="center"
                  spacing={2}
                  sx={{ mt: 1 }}
                >
                  <Typography variant="body2">
                    {formatTime(selection!.start)} -{' '}
                    {formatTime(selection!.end)}
                  </Typography>
                  <Box
                    sx={{
                      flex: 1,
                      display: 'flex',
                      justifyContent: 'flex-end',
                    }}
                  >
                    <Button
                      color="primary"
                      sx={{ width: '100%', maxWidth: 500 }}
                      onClick={() => setAddDialogOpen(true)}
                    >
                      <AddIcon />
                      {t.addReplacement}
                    </Button>
                  </Box>
                </Stack>
              );
            }

            // Replacements
            const r = row.replacement;
            return (
              <Stack
                key={r.id}
                direction="row"
                alignItems="center"
                spacing={2}
                sx={{ mt: 1 }}
              >
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {r.title}
                </Typography>
                <Typography variant="body2">
                  {formatTime(
                    originalToComposedTime(
                      r.selection.start,
                      offsetMapRef.current
                    )
                  )}{' '}
                  -{' '}
                  {formatTime(
                    originalToComposedTime(
                      r.selection.end,
                      offsetMapRef.current
                    )
                  )}
                </Typography>
                <Box sx={{ flex: 1 }} />
                <IconButton
                  size="small"
                  onClick={() => handleEditClick(r)}
                  disabled={saving}
                >
                  <EditIcon fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  onClick={() => handleDeleteReplacement(r.id)}
                  disabled={saving}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Stack>
            );
          })}

        {/* Helper text — absolutely positioned so it doesn't shift when rows appear above */}
        <Box
          sx={{
            position: 'absolute',
            top: 400,
            left: 16,
            right: 16,
            textAlign: 'center',
          }}
        >
          {showRendered && (
            <Typography variant="body2">
              {t.reviewRendered.replace('{0}', ts.useThisVersion)}
              <br />
              {t.toggleToEdit.split('{0}')[0]}
              <Switch
                size="small"
                checked
                aria-hidden
                slotProps={{ input: { tabIndex: -1 } }}
                sx={{ verticalAlign: 'middle', pointerEvents: 'none' }}
              />
              {t.toggleToEdit.split('{0}')[1]}
            </Typography>
          )}
          {!showRendered && !selection && replacements.length === 0 && (
            <Typography variant="body2">{t.dragToMark}</Typography>
          )}
          {!showRendered && selection && replacements.length === 0 && (
            <Typography variant="body2">{t.tapToAdd}</Typography>
          )}
        </Box>
      </Box>

      {/* Pinned to the bottom of the screen so the page can size to its content */}
      <Box
        sx={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          px: 2,
          pb: 3,
        }}
      >
        {showRendered ? (
          <>
            <TextField
              fullWidth
              placeholder={t.notePlaceholder}
              value={versionNote}
              onChange={(e) => setVersionNote(e.target.value)}
              disabled={!renderedBlob?.isUnversioned}
              size="small"
              sx={{ ...bottomControlSx, mb: 1 }}
            />
            <Button
              fullWidth
              color="primary"
              onClick={handleUseThisVersion}
              disabled={!renderedBlob?.isUnversioned}
              sx={bottomControlSx}
            >
              {ts.useThisVersion}
            </Button>
          </>
        ) : (
          <Button
            fullWidth
            color={
              replacementRows.some((r) => r.type === 'add')
                ? undefined
                : 'primary'
            }
            disabled={
              replacements.length === 0 ||
              (renderedBlob !== null && !haveReplacementsChanged)
            }
            onClick={handleRenderClick}
            sx={bottomControlSx}
          >
            {t.renderReplacements}
          </Button>
        )}
      </Box>

      {/* ─── Confirm Reset Dialog ─────────────────────────── */}
      <Dialog
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
      >
        <DialogContent>
          <DialogContentText>
            {renderedBlob ? t.resetToRendering : t.resetToLoaded}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmResetOpen(false)} color="primary">
            {ts.cancel}
          </Button>
          <Button
            onClick={() => {
              setConfirmResetOpen(false);
              handleReset();
            }}
          >
            {t.reset}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ─── Confirm Re-render Dialog ─────────────────────── */}
      <Dialog
        open={confirmRenderOpen}
        onClose={() => setConfirmRenderOpen(false)}
      >
        <DialogContent>
          <DialogContentText>{t.renderOverwrite}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmRenderOpen(false)} color="primary">
            {ts.cancel}
          </Button>
          <Button onClick={renderReplacements}>{ts.confirm}</Button>
        </DialogActions>
      </Dialog>

      {/* ─── Confirm Exit Dialog ──────────────────────────── */}
      <Dialog open={confirmExitOpen} onClose={cancelExit}>
        <DialogContent>
          <DialogContentText>{t.exitWarning}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={cancelExit} color="primary">
            {ts.cancel}
          </Button>
          <Button onClick={confirmExit}>{ts.confirm}</Button>
        </DialogActions>
      </Dialog>

      {/* ─── Confirm Discard And Exit Dialog ──────────────── */}
      <Dialog
        open={confirmDiscardExitOpen}
        onClose={() => {
          setConfirmDiscardExitOpen(false);
          setKeepReplacements(true);
        }}
      >
        <DialogContent>
          <DialogContentText>
            {t.discardWarning.replace('{0}', ts.useThisVersion)}
          </DialogContentText>
          <FormControlLabel
            control={
              <Checkbox
                checked={keepReplacements}
                onChange={(_, checked) => setKeepReplacements(checked)}
              />
            }
            label={t.keepRecordings}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setConfirmDiscardExitOpen(false);
              setKeepReplacements(true);
            }}
            color="primary"
          >
            {ts.cancel}
          </Button>
          <Button onClick={discardAndExit}>{ts.confirm}</Button>
        </DialogActions>
      </Dialog>

      {/* ─── Add / Edit Replacement Dialog ────────────────── */}
      {replacementDialogSelection && addDialogOpen && (
        <AddReplacementDialog
          originalComposedAudio={
            editSourceRef.current?.blob ?? composedAudio ?? sourceBlob!
          }
          selection={replacementDialogSelection}
          speaker={speaker}
          existingHighlights={
            editingReplacement
              ? (editSourceRef.current?.highlights ?? [])
              : highlights.filter(
                  (h) =>
                    h.start !== replacementDialogSelection.start &&
                    h.end !== replacementDialogSelection.end
                )
          }
          onCancel={() => {
            setAddDialogOpen(false);
            setEditingReplacement(null);
            editSourceRef.current = null;
          }}
          onContinue={handleDialogContinue}
          editData={editingReplacement ?? undefined}
          previousRecordings={previousRecordings}
          saving={saving}
        />
      )}
    </Box>
  );
}

export default ReplaceAudio;
