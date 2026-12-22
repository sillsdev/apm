import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import type Memory from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import {
  Backdrop,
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
  ISharedStrings,
  Replacement,
} from '../../model';
import { MediaFileD } from '../../model/mediafile';
import { MediaReplacementD } from '../../model/mediareplacement';
import {
  audioReplaceSelector,
  mainSelector,
  sharedSelector,
} from '../../selector';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import { useGlobal } from '../../context/useGlobal';
import { useSnackBar } from '../../hoc/SnackBar';
import { useOrbitData } from '../../hoc/useOrbitData';
import {
  getVernacularMediaRec,
  mediaReplacementsForPlans,
  originalReplacementIds,
  related,
  remoteId,
  unversionedReplacements,
  useAssociateReplacementsWithVersion,
  useAttachRendering,
  useDeleteReplacement,
  useDeleteUnversionedReplacements,
  useDiscardUnversionedRendering,
  useFetchUrlNow,
  useSaveRendering,
  useSaveReplacement,
  useUnversionedRenderingBlob,
  useUpdateReplacement,
} from '../../crud';
import { findRecord } from '../../crud/tryFindRecord';
import {
  storedInfillingTask,
  useInfillingTaskSave,
} from '../../crud/infillingTask';
import { blobToBase64, loadBlobAsync, useMyNavigate } from '../../utils';
import { toError } from '../../utils/toError';
import { AudioPlayer, type AudioPlayerHandle } from '../AudioPlayer';
import AddReplacementDialog from './AddReplacementDialog';
import { formatTime } from '../../control/formatTime';
import { extensionFromAudioContentType } from '../../utils/mimeTypes';
import { composeReplacements } from '../../utils/audioUtils';
import {
  AudioAiFunc,
  type IRequestAudio,
  useAudioAi,
} from '../../utils/useAudioAi';
import { AudioAiError, AudioAiErrorCode } from '../../utils/audioAiError';

interface IProps {
  passageId: string;
  speaker: string;
  initialSelection: { start: number; end: number } | null;
  onExit: () => void;
  onExitCanceled: () => void;
}

type UndoEntry = { type: 'edit' | 'delete'; before: Replacement };

interface OffsetEntry {
  composedStart: number;
  composedEnd: number;
  offset: number;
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

/** Map a time in composed-audio space back to original-passage time. */
function composedToOriginalTime(t: number, offsetMap: OffsetEntry[]): number {
  let prevOffset = 0;
  for (const entry of offsetMap) {
    if (t < entry.composedStart) return t - prevOffset;
    if (t < entry.composedEnd) return entry.composedStart - prevOffset;
    prevOffset = entry.offset;
  }
  return t - prevOffset;
}

/** Map a time in original-passage space to composed-audio time. */
function originalToComposedTime(t: number, offsetMap: OffsetEntry[]): number {
  let prevOffset = 0;
  for (const entry of offsetMap) {
    const originalStart = entry.composedStart - prevOffset;
    if (t <= originalStart) return t + prevOffset;
    prevOffset = entry.offset;
  }
  return t + prevOffset;
}

/** The replacements as the rendering job takes them. */
const buildReplacementPayloads = (reps: Replacement[]) =>
  Promise.all(
    reps.map(async (r) => {
      const format = extensionFromAudioContentType(r.audio.type) ?? 'wav';
      const dataUrl = (await blobToBase64(r.audio)) as string;
      return {
        start: r.selection.start,
        end: r.selection.end,
        audio_format: format,
        audio_base64: dataUrl.split(',')[1],
      };
    })
  );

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
  const { setHideOverlay: setHideMobileHeader } = usePassageDetailContext();
  const [memory] = useGlobal('memory');
  const passageAudio = getVernacularMediaRec(passageId, memory) as MediaFileD;
  const renderSourceId = related(passageAudio, 'renderSourceMedia') as
    string | null;
  const updateReplacement = useUpdateReplacement(passageId);
  const deleteReplacement = useDeleteReplacement();
  const deleteUnversionedReplacements = useDeleteUnversionedReplacements();
  const discardUnversionedRendering = useDiscardUnversionedRendering();
  const associateReplacementsWithVersion =
    useAssociateReplacementsWithVersion();
  const mediaReplacements =
    useOrbitData<MediaReplacementD[]>('mediareplacement');
  const saveReplacement = useSaveReplacement(passageId);
  const saveRendering = useSaveRendering(passageId);
  const attachRendering = useAttachRendering(passageId);
  const fetchUrl = useFetchUrlNow();
  const loadUnversionedRendering = useUnversionedRenderingBlob(passageId);
  const { requestAudioAi, resumeAudioAi } = useAudioAi();
  const saveInfillingTask = useInfillingTaskSave();

  const { showMessage } = useSnackBar();
  const playerRef = useRef<AudioPlayerHandle>(null);
  // Set when the page closes, so a running rendering stops being polled; the job keeps running on the server.
  const pageClosedRef = useRef(false);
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
  const [renderedBlob, setRenderedBlob] = useState<Blob | null>(null);
  const [showRendered, setShowRendered] = useState(false);
  const [hasUnversionedRendering, setHasUnversionedRendering] = useState(false);
  // The active replacements are not necessarily what's saved in the DB, though they often are. They are the Reset target.
  // If you have unversioned replacements and an unversioned rendering, where DB changes happen immediately, if you edit the replacements, how do you Reset?
  const [activeReplacements, setActiveReplacements] = useState<Replacement[]>(
    []
  );
  // null: not busy; '': spinner only; otherwise the message shown under the spinner
  const [isBusy, setIsBusy] = useState<string | null>('');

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

  const haveReplacementsChanged = useMemo(() => {
    if (replacements.length !== activeReplacements.length) return true;
    return replacements.some(
      (r) => !activeReplacements.find((s) => sameReplacementContent(r, s))
    );
  }, [replacements, activeReplacements]);

  // If they have rendered but unversioned audio, but the replacements have changed since that rendering, it would be very strange to
  // exit and return to a rendered audio that doesn't match the set of replacements, especially if the rendering is unversioned.
  // If you have unversioned replacements and an unversioned rendering, where DB changes happen immediately, if you edit the replacements, you can't Reset
  const shouldGuardNavigation =
    !!renderedBlob && haveReplacementsChanged && isBusy === null;

  // Load passage audio, rendered audio, and existing replacements
  const loadInitial = async (cancelled: () => boolean) => {
    setIsBusy('');

    // The file url comes from the server, so it needs the server id.
    const activeServerId = remoteId(
      'mediafile',
      passageAudio.id,
      memory.keyMap as RecordKeyMap
    );
    const activeAudio = await loadBlobAsync(
      activeServerId
        ? await fetchUrl({ id: activeServerId, cancelled: () => false })
        : ''
    );
    if (cancelled()) return;
    if (!activeAudio) {
      showMessage(ts.fileNotFound);
      return;
    }

    // If the active version is AI-rendered, the source is its source version; otherwise, use the raw passage audio
    let source = activeAudio;
    if (renderSourceId) {
      const sourceServerId = remoteId(
        'mediafile',
        renderSourceId,
        memory.keyMap as RecordKeyMap
      );
      const renderSource = await loadBlobAsync(
        sourceServerId
          ? await fetchUrl({ id: sourceServerId, cancelled: () => false })
          : ''
      );
      if (!renderSource) {
        showMessage(ts.fileNotFound);
        return;
      }
      source = renderSource;
    }

    setVersionNote(passageAudio?.attributes?.note ?? '');

    // If there's an unversioned blob, that's the latest; otherwise, if the active version is AI-rendered, use that
    const unversionedBlob = await loadUnversionedRendering();
    const renderedBlob =
      unversionedBlob ?? (renderSourceId ? activeAudio : null);
    setRenderedBlob(renderedBlob);
    setHasUnversionedRendering(!!unversionedBlob);

    // If there is an AI rendering, and the user has no selection being imported, show the rendering
    if (!!renderedBlob && !initialSelection) {
      setShowRendered(true);
    }

    const unversioned = await unversionedReplacements(
      memory,
      passageId,
      fetchUrl
    );
    let replacements = unversioned;
    if (unversioned.length > 0) {
      setReplacements(unversioned);
      setActiveReplacements(unversioned);
    } else {
      // No unversioned replacements — make unversioned copies of active replacements
      // Copy each replacement as unversioned (no versionId)
      const versionedReps = mediaReplacementsForPlans(memory).filter(
        (r) =>
          related(r, 'passage') === passageId &&
          related(r, 'outputMediafile') === passageAudio?.id
      );
      const active: Replacement[] = [];
      const copies: Replacement[] = [];
      // One at a time: each save holds its replacement until its upload finishes.
      for (const r of versionedReps) {
        const media = replacementMedia(memory, r.id);
        // The file url comes from the server, so it needs the server id.
        const serverId =
          media &&
          remoteId('mediafile', media.id, memory.keyMap as RecordKeyMap);
        const audio = await loadBlobAsync(
          serverId
            ? await fetchUrl({ id: serverId, cancelled: () => false })
            : ''
        );
        if (!audio) continue;
        const replacement: Replacement = {
          id: r.id,
          title: media?.attributes?.topic ?? '',
          note: media?.attributes?.note ?? '',
          name: media?.attributes?.performedBy ?? '',
          selection: {
            start: r.attributes.selectionStart,
            end: r.attributes.selectionEnd,
          },
          audio,
          versionId: passageAudio.id,
        };
        active.push(replacement);
        const copy = { ...replacement, versionId: null };
        const id = await saveReplacement(copy);
        if (id) copies.push({ ...copy, id });
      }

      replacements = copies;
      setReplacements(copies);
      setActiveReplacements(active);
    }

    const composed = await composeReplacements(source, replacements);
    setComposedAudio(composed.blob);
    setHighlights(composed.highlights);
    offsetMapRef.current = composed.offsetMap;
    // Set last: the page counts as loading until sourceBlob is set.
    setSourceBlob(source);

    const currentJobExists = storedInfillingTask(passageAudio);
    if (currentJobExists) {
      waitForRendering(replacements, async (cb) =>
        resumeAudioAi({
          func: AudioAiFunc.infillingReplace,
          cancelRef: pageClosedRef,
          cb,
          ...currentJobExists,
        })
      );
    } else setIsBusy(null);
  };

  useEffect(() => {
    let cancelled = false;
    pageClosedRef.current = false;
    loadInitial(() => cancelled);
    return () => {
      cancelled = true;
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

  const confirmExit = async () => {
    setConfirmExitOpen(false);
    // If you have an unversioned rendering, reset to those replacements;
    // otherwise, you can delete your working copy
    if (hasUnversionedRendering) {
      await handleReset();
    } else {
      deleteUnversionedReplacements(passageId);
    }
    onExit();
  };

  const cancelExit = () => {
    setConfirmExitOpen(false);
    onExitCanceled();
  };

  // Guard browser refresh / tab close
  useEffect(() => {
    if (!shouldGuardNavigation) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [shouldGuardNavigation]);

  // Exit, header Back and browser Back all go back in the browser history
  const handleBack = useEffectEvent(() => {
    if (shouldGuardNavigation) setConfirmExitOpen(true);
    else onExit();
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
        const id = await saveReplacement(replacement);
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
      await deleteReplacement(id);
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
    if (hasUnversionedRendering) {
      setConfirmRenderOpen(true);
    } else {
      renderReplacements();
    }
  };

  /**
   * Waits for the rendering of `replacements`, shows it, and clears the job
   * saved on the passage audio. If the page closed first, the job is kept, so
   * the page waits for it again when it opens.
   */
  const waitForRendering = async (
    replacements: Replacement[],
    start: (cb: IRequestAudio['cb']) => Promise<void>
  ) => {
    setIsBusy(t.renderWait);
    try {
      const renderedBlob = await new Promise<File>((resolve, reject) =>
        start((result) =>
          result instanceof File ? resolve(result) : reject(result)
        ).catch(reject)
      );
      await saveRendering(renderedBlob);
      setActiveReplacements([...replacements]);
      setRenderedBlob(renderedBlob);
      setHasUnversionedRendering(true);
      setUndoStack([]);
      setShowRendered(true);
      setVersionNote('');
    } catch (err) {
      if (err instanceof AudioAiError && err.code === AudioAiErrorCode.canceled)
        return; // The page closed.
      console.error('renderReplacements error:', toError(err));
    }
    setIsBusy(null);
    await saveInfillingTask(passageAudio.id, undefined);
  };

  const renderReplacements = async () => {
    setConfirmRenderOpen(false);
    const format = extensionFromAudioContentType(sourceBlob!.type) ?? 'wav';
    // Uploads share one S3 folder, so a fixed name would collide across users.
    const file = new File([sourceBlob!], `${crypto.randomUUID()}.${format}`, {
      type: sourceBlob!.type,
    });
    await waitForRendering(replacements, async (cb) =>
      requestAudioAi({
        func: AudioAiFunc.infillingReplace,
        cancelRef: pageClosedRef,
        file,
        payload: {
          fileUrl: file.name,
          replacements: JSON.stringify(
            await buildReplacementPayloads(replacements)
          ),
        },
        cb,
        // Saved so the page can wait for this job again if it closes first.
        onStarted: (taskId) =>
          void saveInfillingTask(passageAudio.id, {
            taskId,
            startedAt: Date.now(),
          }),
      })
    );
  };

  const handleUseThisVersion = async () => {
    setIsBusy('');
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
      setIsBusy(null);
    }
  };

  const handleDiscardAndExitClick = () => {
    setMenuAnchorEl(null);
    setConfirmDiscardExitOpen(true);
  };

  const discardAndExit = async () => {
    setConfirmDiscardExitOpen(false);
    setRenderedBlob(null);
    setIsBusy('');
    try {
      await deleteUnversionedReplacements(passageId, keepReplacements);
      await discardUnversionedRendering(passageId);
      navigate(-1);
    } finally {
      setIsBusy(null);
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
    setIsBusy('');
    try {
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
      setUndoStack([]);

      playerRef.current?.setTime(0);
      playerRef.current?.updateSelection(null);
    } finally {
      setIsBusy(null);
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

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Backdrop
        open={isBusy !== null}
        sx={{
          zIndex: (theme) => theme.zIndex.modal + 1,
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <CircularProgress color="inherit" />
        {isBusy && (
          <Typography
            sx={{
              bgcolor: 'custom.black',
              color: 'white',
              px: 2,
              py: 1,
              borderRadius: 2,
            }}
          >
            {isBusy}
          </Typography>
        )}
      </Backdrop>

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
            <CloudDoneOutlinedIcon fontSize="small" />
          )}
          <Typography variant="body2">
            {saving ? ts.saving : t.saved}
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
              ? renderedBlob!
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
              disabled={!hasUnversionedRendering}
              size="small"
              sx={{ mb: 1 }}
            />
            <Button
              fullWidth
              color="primary"
              onClick={handleUseThisVersion}
              disabled={!hasUnversionedRendering}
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
          open={addDialogOpen}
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
        />
      )}
    </Box>
  );
}

export default ReplaceAudio;
