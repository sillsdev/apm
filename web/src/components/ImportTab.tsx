/* eslint-disable react-hooks/exhaustive-deps */
import { useEffect, useState, useContext, useRef, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { TokenContext } from '../context/TokenProvider';
import { errorStatus, IAxiosStatus } from '../store/AxiosStatus';
import {
  Project,
  IImportStrings,
  IState,
  Passage,
  MediaFile,
  Section,
  User,
  GroupMembership,
  Group,
  ISharedStrings,
  localizeActivityState,
  IActivityStateStrings,
  IApiError,
  OrganizationD,
} from '../model';
import Confirm from './AlertDialog';
import {
  Typography,
  LinearProgress,
  AppBar,
  AppBarProps,
  Dialog,
  DialogProps,
  DialogTitle,
  DialogContent,
  DialogActions,
  styled,
  SxProps,
  RadioGroup,
  Radio,
  FormControlLabel,
  FormControl,
  TextField,
  MenuItem,
  CircularProgress,
  Box,
} from '@mui/material';
import Memory from '@orbit/memory';
import JSONAPISource from '@orbit/jsonapi';
import { shallowEqual } from 'react-redux';
import * as actions from '../store';
import MediaUploadDialog from './MediaUploadDialog';
import { UploadType } from './UploadType';
import { useSnackBar, AlertSeverity } from '../hoc/SnackBar';
import { useElectronImport } from '../routes/ElectronImport';
import { useGlobal } from '../context/useGlobal';
import {
  remoteIdNum,
  remoteIdGuid,
  useOrganizedBy,
  SetUserLanguage,
  passageDescText,
} from '../crud';
import { isElectron } from '../../api-variable';
import { HeadHeight } from '../layout';
import {
  localUserKey,
  LocalKey,
  logError,
  Severity,
  axiosError,
  tryParseJSON,
  useDataChanges,
  doSort,
  clearNeedItfSync,
} from '../utils';
import { Button, ActionRow } from '../control';
import { useSelector } from 'react-redux';
import { activitySelector, importSelector, sharedSelector } from '../selector';
import { useDispatch } from 'react-redux';
import {
  ImportProjectITFFromElectronProps,
  ImportProjectFromExternalProps,
  ImportProjectToElectronProps,
  ImportSyncFromElectronProps,
} from '../store';
import { RecordIdentity, RecordKeyMap } from '@orbit/records';
import {
  DataGrid,
  type GridColDef,
  type GridColumnVisibilityModel,
  type GridSortModel,
} from '@mui/x-data-grid';
import { useAdminTeams } from './useAdminTeams';
import BurritoUploadDialog from './BurritoUpload';
import { MainAPI } from '@model/main-api';
import {
  buildStructure,
  WrapperStructure,
} from '../utils/parseBurritoMetadata';
import { convertWrapperToPTFs } from '../utils/burritoConversion';
import FilterContent from './FilterContent';
import { preprocessTextTranslationBurritoToUsfm } from '../burrito/preprocessTextTranslationBurritoToUsfm';
import { readItfEmbeddedProject } from '../utils/readItfEmbeddedProject';
import { importMountAction } from './shouldStartItfSyncUpload';
import { findRecords } from '../crud/tryFindRecord';
import { createMemoryResolver } from '../utils/catchUpQueue';
import { resumeParkedTasks } from '../utils/catchUpSteps';

const ipc = window?.api as MainAPI;

// Module-level: a component ref resets on Strict Mode remount, which would
// fire uploadSyncITF twice and send itfs twice.
let lastItfSyncBuffer: Buffer | undefined;

const headerProps = {
  display: 'flex',
  flexDirection: 'row',
  justifyContent: 'center',
} as SxProps;

/** Successful import/sync puts a JSON change report in errMsg; hide raw JSON and malformed fragments in titles/messages. */
function userVisibleImportErrMsg(errMsg: string | undefined): string {
  const raw = errMsg?.trim() ?? '';
  if (!raw) return '';
  if (tryParseJSON(raw) !== false) return '';
  const lead = raw.trimStart();
  if (lead.startsWith('[') || lead.startsWith('{')) return '';
  return raw;
}

interface ITeamSelectorProps {
  selectedTeamId: string;
  onTeamChange: (teamId: string) => void;
  label?: string;
  includeNewTeam?: boolean;
  teams: OrganizationD[];
  selectLabel?: string;
  createNewLabel?: string;
}

export const TeamSelector = (props: ITeamSelectorProps) => {
  const {
    selectedTeamId,
    onTeamChange,
    label,
    includeNewTeam = true,
    teams,
    selectLabel,
    createNewLabel,
  } = props;
  return (
    <FormControl fullWidth sx={{ mt: 2, mb: 2 }}>
      <TextField
        select
        label={label || selectLabel}
        value={selectedTeamId}
        onChange={(e) => onTeamChange(e.target.value)}
        variant="outlined"
      >
        {includeNewTeam && (
          <MenuItem value="new">{createNewLabel || 'Create New Team'}</MenuItem>
        )}
        {teams.map((team) => (
          <MenuItem key={team.id} value={team.id}>
            {team.attributes.name}
          </MenuItem>
        ))}
      </TextField>
    </FormControl>
  );
};

const StyledDialog = styled(Dialog)<DialogProps>(({ theme }) => ({
  '& .MuiDialog-paper': {
    maxWidth: '90%',
    minWidth: '600px',
    maxHeight: '85%',
  },
  '& .MuiTable-root': {
    tableLayout: 'auto',
    paddingRight: theme.spacing(1),
  },
}));

const ProgressBar = styled(AppBar)<AppBarProps>(({ theme }) => ({
  top: `calc(${HeadHeight}px - ${theme.spacing(1)})`,
  zIndex: 100,
  width: '100%',
}));

interface IRow {
  plan: string;
  section: string;
  passage: string;
  other: string;
  old: string;
  imported: string;
}

const initialColumnVisibilityModel: GridColumnVisibilityModel = {
  other: false,
};

interface IProps {
  project?: string;
  planName?: string;
  syncBuffer?: Buffer | undefined;
  syncFile?: string | undefined;
  /** TT-7913: change report of a web catch-up import already done; shown only. */
  report?: string;
  isOpen: boolean;
  offerPtf: boolean;
  onOpen: (val: boolean) => void;
}
export function ImportTab(props: IProps) {
  const {
    isOpen,
    onOpen,
    project,
    planName,
    syncBuffer,
    syncFile,
    offerPtf,
    report,
  } = props;
  const t: IImportStrings = useSelector(importSelector, shallowEqual);
  const ta: IActivityStateStrings = useSelector(activitySelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const allBookData = useSelector((state: IState) => state.books.bookData);
  const importStatus = useSelector(
    (state: IState) => state.importexport.importexportStatus
  );
  const dispatch = useDispatch();
  const setLanguage = (lang: string) =>
    dispatch(actions.setLanguage(lang) as any);
  const orbitError = (ex: IApiError) =>
    dispatch(actions.doOrbitError(ex) as any);
  const importComplete = () => dispatch(actions.importComplete() as any);
  const importProjectToElectron = (props: ImportProjectToElectronProps) =>
    dispatch(actions.importProjectToElectron(props) as any);
  const importProjectITFFromElectron = (
    props: ImportProjectITFFromElectronProps
  ) => dispatch(actions.importProjectITFFromElectron(props) as any);
  const importProjectFromExternal = (props: ImportProjectFromExternalProps) =>
    dispatch(actions.importFromExternal(props) as any);
  const importSyncFromElectron = (props: ImportSyncFromElectronProps) =>
    dispatch(actions.importSyncFromElectron(props) as any);

  const locale = useSelector((state: IState) => state.strings.lang);
  const [, setBusy] = useGlobal('importexportBusy');
  const importingRef = useRef(false);
  const [coordinator] = useGlobal('coordinator');
  const memory = coordinator?.getSource('memory') as Memory;
  const remote = coordinator?.getSource('remote') as JSONAPISource;
  const [errorReporter] = useGlobal('errorReporter');
  const [user] = useGlobal('user');
  const [isOffline] = useGlobal('offline'); //verified this is not used in a function 2/18/25
  const token = useContext(TokenContext)?.state?.accessToken ?? null;
  const { showMessage } = useSnackBar();
  const [changeData, setChangeDatax] = useState(Array<IRow>());
  const changeDataRef = useRef(changeData);
  const [importTitle, setImportTitle] = useState('');
  const [confirmAction, setConfirmAction] = useState<
    string | React.JSX.Element
  >('');
  const [fileName, setFileName] = useState<string>('');
  const [importProject, setImportProject] = useState<string>('');
  const [uploadVisible, setUploadVisible] = useState(false);
  const [filterVisible, setFilterVisible] = useState(false);
  const [filterData, setFilterData] = useState<WrapperStructure>({
    label: '',
    books: [],
  });
  const [selectedImportType, setSelectedImportType] = useState<UploadType>(
    UploadType.PTF
  );
  const [burritoPrepareProgress, setBurritoPrepareProgress] = useState<
    | {
        phase: 'convert';
        bookIndex: number;
        bookTotal: number;
        bookLabel: string;
      }
    | {
        phase: 'read';
        fileIndex: number;
        fileTotal: number;
      }
    | null
  >(null);
  const [showImportTypeSelection, setShowImportTypeSelection] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('new');
  const teams = useAdminTeams();
  const { getOrganizedBy } = useOrganizedBy();
  const forceDataChanges = useDataChanges();
  const { handleElectronImport, getElectronImportData } = useElectronImport();
  const getImportFileRef = useRef(false);
  const headerRow = () =>
    t.plan +
    '\t' +
    getOrganizedBy(true) +
    '\t' +
    t.passage +
    '\t' +
    t.other +
    '\t' +
    t.old +
    '\t' +
    t.imported;
  const copyRow = (row: IRow) =>
    row.plan +
    '\t' +
    row.section +
    '\t' +
    row.passage +
    '\t' +
    row.other +
    '\t' +
    row.old +
    '\t' +
    row.imported;
  const handleCopy = () => {
    navigator.clipboard
      .writeText(
        [headerRow()].concat(changeData.map((r) => copyRow(r))).join('\n')
      )
      .catch(() => {
        showMessage(t.copyfail);
      });
  };

  const onFilterVisible = (visible: boolean) => {
    setFilterVisible(visible);
  };
  const uploadCancel = () => {
    setUploadVisible(false);
    handleClose();
  };
  const filterSubmit = (data: WrapperStructure | null) => {
    if (data) {
      setFilterData(data);
    }
    if (filterResolveRef.current) {
      filterResolveRef.current(data);
      filterResolveRef.current = null; // Clean up
    }
    onFilterVisible(false);
  };
  const filterResolveRef = useRef<
    ((data: WrapperStructure | null) => void) | null
  >(null);

  const columns: GridColDef<IRow>[] = [
    { field: 'plan', headerName: t.plan, width: 200 },
    { field: 'section', headerName: getOrganizedBy(true), width: 100 },
    { field: 'passage', headerName: t.passage, width: 100 },
    { field: 'other', headerName: t.other, width: 100 },
    {
      field: 'old',
      headerName: t.old,
      width: 220,
      align: 'left',
      cellClassName: 'word-wrap',
    },
    {
      field: 'imported',
      headerName: t.imported,
      width: 220,
      align: 'left',
      cellClassName: 'word-wrap',
    },
  ];
  const sortModel: GridSortModel = [
    { field: 'plan', sort: 'asc' },
    { field: 'section', sort: 'asc' },
  ];
  const [columnVisibilityModel, setColumnVisibilityModel] =
    useState<GridColumnVisibilityModel>({ ...initialColumnVisibilityModel });

  const sortedRows = useMemo(() => {
    return [...changeData]
      .map((r, i) => ({ ...r, id: i }))
      .sort(doSort(sortModel));
  }, [changeData, sortModel]);

  const setChangeData = (data: IRow[]) => {
    changeDataRef.current = data;
    setChangeDatax(data);
  };
  useEffect(() => {
    setImportTitle('');
    setChangeData([]);
    const action = importMountAction({
      isElectron,
      hasSyncFile: Boolean(syncFile),
      syncBuffer,
      lastStarted: lastItfSyncBuffer,
      offerPtf,
      hasReport: Boolean(report),
    });
    if (action === 'report' && report) {
      setChangeData(getChangeData(report));
      setImportTitle(t.onlineChangeReport);
    } else if (action === 'sync' && syncBuffer && syncFile) {
      lastItfSyncBuffer = syncBuffer;
      uploadSyncITF(syncBuffer, syncFile);
    } else if (action === 'choose') {
      // Need to ask user if they want to import PTF or ITF
      setShowImportTypeSelection(true);
    } else if (action === 'pick') {
      setSelectedImportType(isOffline ? UploadType.PTF : UploadType.ITF);
      if (!getImportFileRef.current)
        getImportFile(isOffline ? UploadType.PTF : UploadType.ITF);
    }
  }, []);

  const getImportFile = async (type: UploadType) => {
    setShowImportTypeSelection(false);
    if (type === UploadType.PTF && isOffline) {
      // For offline PTF, we use electronImport which uses the Electron file picker
      getImportFileRef.current = true;
      await electronImport();
      getImportFileRef.current = false;
    } else {
      setUploadVisible(true);
    }
  };

  const handleImportTypeSelected = () => {
    getImportFile(selectedImportType);
  };

  const setImporting = (importing: boolean, errMsg?: string) => {
    importingRef.current = importing;
    setBusy(importing);
    if (!importing) {
      importComplete();
      setImportTitle(errMsg || t.importComplete);
      if (!errMsg && changeDataRef.current.length === 0) {
        handleClose();
      }
    }
  };
  const handleActionConfirmed = () => {
    setImporting(true);
    handleElectronImport(importProjectToElectron, orbitError);
    setConfirmAction('');
  };
  const handleActionRefused = () => {
    setConfirmAction('');
    setBusy(false);
    handleClose();
  };

  const electronImport = async () => {
    const importData = await getElectronImportData(project || '');
    if (importData.valid) {
      setFileName(importData.fileName);
      setImportProject(importData.projectName);
      if (importData.warnMsg) {
        setConfirmAction(importData.warnMsg);
      } else {
        //no warning...so set confirmed
        handleActionConfirmed();
      }
    } else handleActionRefused();
  };

  const handleFileUpload = (
    files: File[],
    importAction: (props: any) => void,
    props: Record<string, any>
  ) => {
    if (!files || files.length === 0) {
      showMessage(t.noFile);
      return;
    }
    setImporting(true);
    importAction({
      files,
      ...props,
    });
    setUploadVisible(false);
  };

  const uploadPTFOnline = (files: File[]) => {
    const teamIdNum =
      selectedTeamId === 'new'
        ? 0
        : remoteIdNum(
            'organization',
            selectedTeamId,
            memory?.keyMap as RecordKeyMap
          );
    handleFileUpload(files, importProjectFromExternal, {
      teamId: teamIdNum,
      token,
      errorReporter,
      pendingmsg: t.importPending,
      fileProcessingMsg: t.fileProcessing,
      completemsg: t.importComplete,
      newTeamChainFailed: t.newTeamChainFailed,
    });
  };

  const uploadITF = async (files: File[]) => {
    if (!files || files.length === 0) {
      showMessage(t.noFile);
      return false;
    }

    // Home/Welcome import has no `project` prop → sync endpoint can succeed without a
    // 406-style error. Preflight the ITF to ensure it references a project present in memory.
    if (!project && memory) {
      try {
        const embedded = await readItfEmbeddedProject(files[0]);
        if (!embedded) {
          showMessage(t.invalidITF, AlertSeverity.Error);
          return false;
        }

        const projects = findRecords(memory, 'project');

        const embeddedGuid =
          remoteIdGuid('project', embedded.id, memory.keyMap as RecordKeyMap) ||
          embedded.id;

        const found = projects?.some((p) => p.id === embeddedGuid);
        if (!found) {
          const display = embedded.name || embedded.id;
          showMessage(
            t.projectNotFound.replace('{0}', display),
            AlertSeverity.Error
          );
          return false;
        }
      } catch (err) {
        logError(
          Severity.error,
          errorReporter,
          err instanceof Error ? err : String(err)
        );
        showMessage(t.invalidITF, AlertSeverity.Error);
        return false;
      }
    }

    handleFileUpload(files, importProjectITFFromElectron, {
      projectid: project
        ? remoteIdNum('project', project, memory?.keyMap as RecordKeyMap)
        : 0,
      token,
      errorReporter,
      pendingmsg: t.importPending,
      completemsg: t.importComplete,
    });
    return true;
  };
  const uploadSyncITF = (buffer: Buffer, fileName: string) => {
    setImportTitle(t.importSyncUp);
    setImporting(true);
    importSyncFromElectron({
      filename: fileName,
      file: buffer,
      token,
      errorReporter,
      pendingmsg: t.importPending,
      completemsg: t.importComplete,
    });
  };

  const getFilterConfirmation = (
    struct: WrapperStructure
  ): Promise<WrapperStructure | null> => {
    return new Promise((resolve) => {
      setFilterData(struct);
      onFilterVisible(true);
      filterResolveRef.current = resolve; // Store resolve function
    });
  };

  const uploadBurrito = async (directories: string[], isZip: boolean) => {
    const teamIdNum =
      selectedTeamId === 'new'
        ? 0
        : remoteIdNum(
            'organization',
            selectedTeamId,
            memory?.keyMap as RecordKeyMap
          );
    try {
      const ptfPaths = (
        await Promise.all(
          directories.flatMap(async (dir): Promise<string[]> => {
            const struct = await buildStructure(dir, locale);

            setFilterData(struct);
            setFilterVisible(true);
            const filteredConfirmed = await getFilterConfirmation(struct);
            if (!filteredConfirmed) {
              return [];
            }
            const books = filteredConfirmed.books;
            if (books.length === 0) {
              return [];
            }

            // Renderer-only: ensure `textTranslation` contains `text/usfm` so the
            // Node migration script can populate `mediafile.transcription`.
            await preprocessTextTranslationBurritoToUsfm(dir);

            flushSync(() => {
              setBurritoPrepareProgress({
                phase: 'convert',
                bookIndex: 1,
                bookTotal: books.length,
                bookLabel: books[0]?.label ?? '',
              });
            });
            const ptfPaths = await convertWrapperToPTFs(
              filteredConfirmed,
              dir,
              (p) => {
                if (p.kind === 'book') {
                  setBurritoPrepareProgress({
                    phase: 'convert',
                    bookIndex: p.index,
                    bookTotal: p.total,
                    bookLabel: p.bookLabel,
                  });
                }
              }
            );
            if (isZip) {
              await ipc.deleteFolder(dir);
            }
            return ptfPaths;
          })
        )
      ).flat();

      if (ptfPaths.length === 0) {
        setBurritoPrepareProgress(null);
        showMessage(t.noFile);
        return;
      }

      flushSync(() => {
        setBurritoPrepareProgress({
          phase: 'read',
          fileIndex: 1,
          fileTotal: ptfPaths.length,
        });
      });

      const ptfs = await Promise.all(
        ptfPaths.map(async (filePath, idx) => {
          setBurritoPrepareProgress({
            phase: 'read',
            fileIndex: idx + 1,
            fileTotal: ptfPaths.length,
          });
          const content = await ipc.read(filePath);
          const fileName = filePath.split(/[/\\]/).pop() || 'unknown';
          const buffer = new Uint8Array(content as Uint8Array);
          return new File([buffer], fileName);
        })
      );

      setBurritoPrepareProgress(null);
      handleFileUpload(ptfs, importProjectFromExternal, {
        teamId: teamIdNum,
        token,
        errorReporter,
        pendingmsg: t.importPending,
        fileProcessingMsg: t.fileProcessing,
        completemsg: t.importComplete,
        newTeamChainFailed: t.newTeamChainFailed,
      });

      for (const ptfPath of ptfPaths) {
        await ipc.delete(ptfPath);
      }
    } catch (err) {
      setBurritoPrepareProgress(null);
      showMessage(
        err instanceof Error ? err.message : t.unknownError,
        AlertSeverity.Error
      );
    }
  };

  const translateError = (err: IAxiosStatus): string => {
    logError(Severity.error, errorReporter, axiosError(err));
    switch (err.errStatus) {
      case 301:
        localStorage.setItem(localUserKey(LocalKey.url), '/');
        return t.projectDeleted.replace('{0}', err.errMsg);
      case 401:
        return ts.expiredToken;
      case 406:
        return t.projectNotFound.replace('{0}', err.errMsg);
      case 422:
        const json = tryParseJSON(err.errMsg);
        if (Array.isArray(json)) {
          let msg = '';
          json.forEach((fr) => {
            const thiserr = errorStatus(fr.Status, fr.Message);
            msg += translateError(thiserr) + '\n';
          });
          return msg;
        }
        return t.invalidITF + ' ' + err.errMsg;
      case 450:
        return t.invalidProject;
      case 413:
        return t.fileTooLarge.replace('{0}', err.errMsg);
    }
    return t.unknownError + ' ' + err.errMsg;
  };
  const sectionFromPassage = (passage: Passage, remote: boolean) => {
    const sectionid = passage.relationships?.section?.data as RecordIdentity;
    if (sectionid) {
      return memory.cache.query((q) =>
        q.findRecord({
          type: 'section',
          id: remote
            ? (remoteIdGuid(
                'section',
                sectionid.id,
                memory?.keyMap as RecordKeyMap
              ) as string)
            : sectionid.id,
        })
      ) as Section;
    }
    return undefined;
  };

  const planFromSection = (section: Section, remote: boolean) => {
    const planid = section.relationships?.plan?.data as RecordIdentity;
    if (planid) {
      return memory.cache.query((q) =>
        q.findRecord({
          type: 'plan',
          id: remote
            ? (remoteIdGuid(
                'plan',
                planid.id,
                memory?.keyMap as RecordKeyMap
              ) as string)
            : planid.id,
        })
      ) as Section;
    }
    return undefined;
  };
  interface IData {
    data: any;
  }
  interface IChanges {
    type: string;
    online: IData;
    imported: IData;
  }
  const getChangeData = (changeReport: string | IChanges[]) => {
    if (changeReport === '') return [];
    const data = [] as IRow[];
    if (!Array.isArray(changeReport))
      changeReport = tryParseJSON(changeReport) as unknown as IChanges[];
    if (Array.isArray(changeReport)) {
      changeReport.forEach((c: IChanges) => {
        let passage: Passage | undefined;
        let section: Section | undefined;
        let old = '';
        let imported = '';
        let other = '';
        let plan = '';
        switch (c?.type) {
          case 'project':
            //expecting only deleted
            const project = c.imported.data as Project;
            imported = ' ';
            old = t.projectDeleted.replace('{0}', project.attributes.name);
            localStorage.setItem(localUserKey(LocalKey.url), '/');
            break;
          case 'mediafile':
            const mediafile = c.imported.data as MediaFile;
            const passageid = mediafile.relationships?.passage
              ?.data as RecordIdentity;
            if (passageid) {
              passage = memory.cache.query((q) =>
                q.findRecord({
                  type: 'passage',
                  id: remoteIdGuid(
                    'passage',
                    passageid.id,
                    memory?.keyMap as RecordKeyMap
                  ) as string,
                })
              ) as Passage;
              section = sectionFromPassage(passage, false);
              if (section)
                plan = planFromSection(section, false)?.attributes.name || '';
            }
            const online = c.online.data as MediaFile;
            if (
              online.attributes.transcription !==
              mediafile.attributes.transcription
            ) {
              imported =
                t.transcription + ':' + mediafile.attributes.transcription;
              old =
                t.transcription +
                ':' +
                (c.online.data as MediaFile).attributes.transcription;
            }
            if (
              online.attributes.transcriptionstate !==
              mediafile.attributes.transcriptionstate
            ) {
              imported +=
                t.state +
                ':' +
                localizeActivityState(
                  mediafile.attributes.transcriptionstate,
                  ta
                );
              old +=
                t.state +
                ':' +
                localizeActivityState(online.attributes.transcriptionstate, ta);
            }
            break;
          case 'section':
            const oldsection = c.online.data as Section;
            section = c.imported.data as Section;
            if (section) {
              plan = planFromSection(section, true)?.attributes.name || '';
              imported = '';
              old = '';
              if (
                oldsection.relationships?.editor?.data &&
                (section?.relationships?.editor?.data as RecordIdentity)?.id !==
                  (oldsection?.relationships?.editor.data as RecordIdentity).id
              ) {
                const editor = section?.relationships?.editor?.data
                  ? (memory.cache.query((q) =>
                      q.findRecord({
                        type: 'user',
                        id: remoteIdGuid(
                          'user',
                          (
                            section?.relationships?.editor
                              .data as RecordIdentity
                          ).id,
                          memory?.keyMap as RecordKeyMap
                        ) as string,
                      })
                    ) as User)
                  : undefined;
                const oldeditor = memory.cache.query((q) =>
                  q.findRecord({
                    type: 'user',
                    id: remoteIdGuid(
                      'user',
                      (oldsection?.relationships?.editor.data as RecordIdentity)
                        .id,
                      memory?.keyMap as RecordKeyMap
                    ) as string,
                  })
                ) as User;
                imported +=
                  ts.editor +
                  ':' +
                  (editor ? editor.attributes.name : t.unassigned) +
                  '   ';
                old += ts.editor + ':' + oldeditor?.attributes.name + '   ';
              }
              if (
                oldsection.relationships?.transcriber?.data &&
                (section.relationships?.transcriber?.data as RecordIdentity)
                  ?.id !==
                  (
                    oldsection.relationships?.transcriber
                      ?.data as RecordIdentity
                  )?.id
              ) {
                const transcriber = section.relationships?.transcriber?.data
                  ? (memory.cache.query((q) =>
                      q.findRecord({
                        type: 'user',
                        id: remoteIdGuid(
                          'user',
                          (
                            section?.relationships?.transcriber
                              .data as RecordIdentity
                          ).id,
                          memory?.keyMap as RecordKeyMap
                        ) as string,
                      })
                    ) as User)
                  : undefined;
                const oldtranscriber = memory.cache.query((q) =>
                  q.findRecord({
                    type: 'user',
                    id: remoteIdGuid(
                      'user',
                      (
                        oldsection?.relationships?.transcriber
                          .data as RecordIdentity
                      ).id,
                      memory?.keyMap as RecordKeyMap
                    ) as string,
                  })
                ) as User;
                imported +=
                  ts.transcriber +
                  ':' +
                  (transcriber ? transcriber.attributes.name : t.unassigned) +
                  '   ';
                old +=
                  ts.transcriber +
                  ':' +
                  oldtranscriber?.attributes.name +
                  '   ';
              } /*
              if (section.attributes.state !== oldsection.attributes.state) {
                imported += t.state + ':' + section.attributes.state;
                old += t.state + ':' + oldsection.attributes.state;
              } */
            }
            break;
          case 'user':
            const usr = c.imported.data as User;
            usr.attributes.givenName = c.imported.data.attributes['given-name'];
            usr.attributes.familyName =
              c.imported.data.attributes['family-name'];
            const olduser = c.online.data as User;
            olduser.attributes.givenName =
              c.online.data.attributes['given-name'];
            olduser.attributes.familyName =
              c.online.data.attributes['family-name'];
            other = usr.attributes.email?.toLowerCase();
            imported = '';
            old = '';
            if (usr.attributes.name !== olduser.attributes.name) {
              imported +=
                t.username.replace(' ', '_') +
                ':' +
                usr.attributes.name +
                '   ';
              old +=
                t.username.replace(' ', '_') +
                ':' +
                olduser.attributes.name +
                '   ';
            }
            if (usr.attributes.familyName !== olduser.attributes.familyName) {
              imported +=
                t.family.replace(' ', '_') +
                ':' +
                usr.attributes.familyName +
                '   ';
              old +=
                t.family.replace(' ', '_') +
                ':' +
                olduser.attributes.familyName +
                '   ';
            }
            if (usr.attributes.givenName !== olduser.attributes.givenName) {
              imported +=
                t.given.replace(' ', '_') +
                ':' +
                usr.attributes.givenName +
                '   ';
              old +=
                t.given.replace(' ', '_') +
                ':' +
                olduser.attributes.givenName +
                '   ';
            }
            if (usr.attributes.phone !== olduser.attributes.phone) {
              imported +=
                t.phone.replace(' ', '_') + ':' + usr.attributes.phone + '   ';
              old +=
                t.phone.replace(' ', '_') +
                ':' +
                olduser.attributes.phone +
                '   ';
            }
            if (usr.attributes.locale !== olduser.attributes.locale) {
              imported +=
                t.locale.replace(' ', '_') +
                ':' +
                usr.attributes.locale +
                '   ';
              old +=
                t.locale.replace(' ', '_') +
                ':' +
                olduser.attributes.locale +
                '   ';
            }
            if (usr.attributes.timezone !== olduser.attributes.timezone) {
              imported +=
                t.timezone.replace(' ', '_') +
                ':' +
                usr.attributes.timezone +
                '   ';
              old +=
                t.timezone.replace(' ', '_') +
                ':' +
                olduser.attributes.timezone +
                '   ';
            }
            break;
          case 'groupmembership':
            const gm = c.imported.data as GroupMembership;
            const group = memory.cache.query((q) =>
              q.findRecord({
                type: 'group',
                id: remoteIdGuid(
                  'group',
                  (gm?.relationships?.group.data as RecordIdentity).id,
                  memory?.keyMap as RecordKeyMap
                ) as string,
              })
            ) as Group;
            other = group.attributes.name;
            imported = t.fontsize + ':' + gm.attributes.fontSize;
            old =
              t.fontsize +
              ':' +
              (c.online.data as GroupMembership).attributes.fontSize;
            break;
          default:
        }
        if (imported.length > 0)
          data.push({
            plan: plan,
            section: section
              ? section.attributes.sequencenum + ' ' + section.attributes.name
              : '',
            passage: passage ? passageDescText(passage, allBookData) : '',
            other: other,
            old: old,
            imported: imported,
          } as IRow);
      });
    }

    if (data.findIndex((r) => r.other !== '') > -1)
      setColumnVisibilityModel({});
    else setColumnVisibilityModel({ ...initialColumnVisibilityModel });
    return data;
  };

  useEffect(() => {
    if (importStatus) {
      if (importStatus.errStatus) {
        const json = tryParseJSON(importStatus.errMsg);
        let msg: string;
        if (json) {
          msg =
            translateError(
              errorStatus(importStatus.errStatus, JSON.stringify(json.errors))
            ) + '\n';
          const chdata = getChangeData(json.report as string);
          setChangeData([...changeData].concat(chdata));
          msg += chdata.length > 0 ? t.onlineChangeReport : '\n';
        } else {
          msg = translateError(importStatus);
        }
        setImporting(false, msg);
      } else {
        if (importStatus.complete) {
          //import completed ok but might have message
          if (syncFile) clearNeedItfSync();
          const chdata = getChangeData(importStatus.errMsg);
          setChangeData([...changeData].concat(chdata));
          const syncExtra = userVisibleImportErrMsg(importStatus.errMsg);
          setImportTitle(
            chdata.length > 0
              ? t.onlineChangeReport
              : t.importSyncDown + ' ' + syncExtra
          );
          if (remote)
            forceDataChanges()
              // TT-7913: edits parked at startup for this ITF's records
              // (parkHeldBackForStartup) can go now; never rejects.
              .then(() =>
                syncFile
                  ? resumeParkedTasks(remote, createMemoryResolver(memory))
                  : undefined
              )
              .then(() => setImporting(false));
          else {
            SetUserLanguage(memory, user, setLanguage);
            setImporting(false);
          }
        }
      }
    } else {
      if (syncFile && importTitle === t.importComplete) {
        handleClose();
      }
    }
  }, [importStatus]);

  const handleClose = () => {
    if (importingRef.current) {
      showMessage(t.importPending);
      return;
    }
    onOpen(false);
  };
  const isString = (what: any) => typeof what === 'string';

  const statusMsg = (status: IAxiosStatus | undefined) => {
    if (!status || status.statusMsg === 'Import Complete') return '';
    const extra = userVisibleImportErrMsg(status.errMsg);
    return status.statusMsg + (extra ? ': ' + extra : '');
  };

  return (
    <StyledDialog
      open={isOpen}
      onClose={handleClose}
      disableEscapeKeyDown={true}
      aria-labelledby="importDlg"
      disableEnforceFocus
    >
      <DialogTitle id="importDlg">
        {syncBuffer || report
          ? t.importSync
          : t.importProject + ' ' + (planName || '')}
      </DialogTitle>
      <DialogContent>
        <div>
          <Typography variant="h5">{importTitle}</Typography>
          <br />
          {!showImportTypeSelection && (
            <>
              <Typography variant="subtitle2" sx={headerProps}>
                {fileName}
              </Typography>
              <Typography variant="h4" sx={headerProps}>
                {importProject}
              </Typography>
              <br />
              <Typography variant="body1" sx={headerProps}>
                {statusMsg(importStatus)}
              </Typography>
              {changeData.length > 0 && (
                <ActionRow>
                  <Button
                    id="importCopy"
                    key="copy"
                    aria-label={t.copy}
                    title={t.copy}
                    onClick={handleCopy}
                  >
                    {t.copy}
                  </Button>
                </ActionRow>
              )}
              {changeData.length > 0 && (
                <DataGrid
                  columns={columns}
                  rows={sortedRows}
                  disableColumnSorting
                  disableRowSelectionOnClick
                  initialState={{
                    columns: { columnVisibilityModel },
                  }}
                />
              )}
              {!importStatus || (
                <ProgressBar position="fixed" color="inherit">
                  <LinearProgress variant="indeterminate" />
                </ProgressBar>
              )}
            </>
          )}
          {showImportTypeSelection && (
            <FormControl component="fieldset" sx={{ mt: 1, mb: 2 }}>
              <Typography variant="subtitle1" sx={{ mb: 2 }}>
                {t.selectImportFileType}
              </Typography>
              <RadioGroup
                value={selectedImportType}
                onChange={(e) =>
                  setSelectedImportType(parseInt(e.target.value) as UploadType)
                }
              >
                <FormControlLabel
                  value={UploadType.PTF}
                  control={<Radio />}
                  label={!isOffline ? t.externalSource : t.offlineImport}
                />
                {selectedImportType === UploadType.PTF && !isOffline && (
                  <TeamSelector
                    selectedTeamId={selectedTeamId}
                    onTeamChange={setSelectedTeamId}
                    teams={teams}
                    selectLabel={t.selectTeam}
                    createNewLabel={t.createNewTeam}
                  />
                )}
                {isElectron && (
                  <>
                    <FormControlLabel
                      value={UploadType.Burrito}
                      control={<Radio />}
                      label={
                        !isOffline ? t.externalSourceBurrito : t.offlineImport
                      }
                    />

                    {selectedImportType === UploadType.Burrito &&
                      !isOffline && (
                        <TeamSelector
                          selectedTeamId={selectedTeamId}
                          onTeamChange={setSelectedTeamId}
                          teams={teams}
                          selectLabel={t.selectTeam}
                          createNewLabel={t.createNewTeam}
                        />
                      )}
                  </>
                )}
                <FormControlLabel
                  value={UploadType.ITF}
                  control={<Radio />}
                  label={t.incrementalImport}
                />
              </RadioGroup>
            </FormControl>
          )}

          {uploadVisible && selectedImportType !== UploadType.Burrito && (
            <MediaUploadDialog
              isOpen={uploadVisible}
              onClose={() => setUploadVisible(false)}
              uploadType={selectedImportType}
              uploadMethod={
                selectedImportType === UploadType.PTF
                  ? uploadPTFOnline
                  : uploadITF
              }
              cancelMethod={uploadCancel}
            />
          )}
          {uploadVisible && selectedImportType === UploadType.Burrito && (
            <BurritoUploadDialog
              open={selectedImportType === UploadType.Burrito}
              onSubmit={(dirPath, isZip) => uploadBurrito([dirPath], isZip)}
              onCancel={uploadCancel}
            />
          )}
          {burritoPrepareProgress !== null && (
            <Dialog
              open
              disableEscapeKeyDown
              maxWidth="sm"
              fullWidth
              PaperProps={{
                sx: { zIndex: (theme) => theme.zIndex.modal + 2 },
              }}
            >
              <DialogTitle>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <CircularProgress size={22} thickness={5} />
                  {t.burritoPreparingLocal}
                </Box>
              </DialogTitle>
              <DialogContent>
                <LinearProgress
                  variant="determinate"
                  value={
                    burritoPrepareProgress.phase === 'convert'
                      ? burritoPrepareProgress.bookTotal > 0
                        ? (burritoPrepareProgress.bookIndex /
                            burritoPrepareProgress.bookTotal) *
                          100
                        : 0
                      : burritoPrepareProgress.fileTotal > 0
                        ? (burritoPrepareProgress.fileIndex /
                            burritoPrepareProgress.fileTotal) *
                          100
                        : 0
                  }
                />
                <Typography variant="body2" sx={{ mt: 2 }}>
                  {burritoPrepareProgress.phase === 'convert'
                    ? t.burritoConvertingBook
                        .replace(
                          '{0}',
                          String(burritoPrepareProgress.bookIndex)
                        )
                        .replace(
                          '{1}',
                          String(burritoPrepareProgress.bookTotal)
                        )
                        .replace('{2}', burritoPrepareProgress.bookLabel)
                    : t.burritoReadingFiles
                        .replace(
                          '{0}',
                          String(burritoPrepareProgress.fileIndex)
                        )
                        .replace(
                          '{1}',
                          String(burritoPrepareProgress.fileTotal)
                        )}
                </Typography>
              </DialogContent>
            </Dialog>
          )}
          {filterVisible && (
            <FilterContent
              filterVisible={filterVisible}
              onFilterVisible={onFilterVisible}
              filterSubmit={filterSubmit}
              filterData={filterData}
              uploadCancel={uploadCancel}
            />
          )}
          {confirmAction === '' || (
            <Confirm
              jsx={
                isString(confirmAction) ? (
                  <span></span>
                ) : (
                  (confirmAction as React.JSX.Element)
                )
              }
              text={
                (isString(confirmAction) ? confirmAction + '  ' : '') +
                t.continue
              }
              yesResponse={handleActionConfirmed}
              noResponse={handleActionRefused}
            />
          )}
        </div>
      </DialogContent>
      <DialogActions
        sx={{
          pb: 2,
          display: 'flex',
          flexDirection: 'row',
          justifyContent: 'flex-end',
        }}
      >
        <Button
          id="importClose"
          onClick={handleClose}
          variant="outlined"
          color="primary"
          disabled={importStatus !== undefined}
        >
          {t.close}
        </Button>
        {showImportTypeSelection && (
          <Button
            id="importContinue"
            onClick={handleImportTypeSelected}
            variant="contained"
            color="primary"
            autoFocus
          >
            {t.continue}
          </Button>
        )}
      </DialogActions>
    </StyledDialog>
  );
}
export default ImportTab;
