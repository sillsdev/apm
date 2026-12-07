import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useGlobal } from '../../context/useGlobal';
import { logError, Severity } from '../../utils/logErrorService';
import Confirm from '../AlertDialog';
import {
  TextField,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  LinearProgress,
} from '@mui/material';
import {
  OrganizationD,
  IDialog,
  DialogMode,
  ICardsStrings,
  OptionType,
  BibleD,
  ProjectD,
} from '../../model';
import { shallowEqual, useSelector } from 'react-redux';
import { cardsSelector } from '../../selector';
import DeleteExpansion from '../DeleteExpansion';
import { TeamContext } from '../../context/TeamContext';
import {
  defaultWorkflow,
  findRecord,
  orgDefaultFeatures,
  orgDefaultLangProps,
  orgDefaultPermissions,
  orgDefaultTtsFilterRefText,
  orgDefaultTtsVoices,
  orgDefaultWorkflowProgression,
  WorkflowProgression,
  pubDataLangProps,
  related,
  useOrgDefaults,
} from '../../crud';
import PublishExpansion from '../PublishExpansion';
import { UnsavedContext } from '../../context/UnsavedContext';
import { useUserCanPublish, useJsonParams } from '../../utils';
import { useBibleSettings } from './useBibleSettings';
import { useWaitForToolSaves } from '../../context/useWaitForToolSaves';
import { useOrbitData } from '../../hoc/useOrbitData';
import { RecordIdentity } from '@orbit/records';
import TeamSettings from './TeamSettings';
import type { TtsVoiceSettings } from './ReferenceTextVoices/ReferenceTextVoicesDialog';
import { Render } from '../../assets/brands';
import { Button, GrowingSpacer } from '../../control';
import StickyRedirect from '../StickyRedirect';
import { useLocation } from 'react-router-dom';
import { isElectron } from '../../../api-variable';
import BurritoLogo from '../../control/BurritoLogo';
import { useSnackBar, AlertSeverity } from '../../hoc/SnackBar';
import { findRecords } from '../../crud/tryFindRecord';

interface IFeatures {
  [key: string]: any;
}

export interface ITeamDialog {
  team: OrganizationD;
  bible?: BibleD;
  process?: string;
  bibleMediafile: string;
  isoMediafile: string;
  noNoise?: boolean;
  deltaVoice?: boolean;
  aiTranscribe?: boolean;
  resetProjectPermissions: boolean;
}
interface IProps extends IDialog<ITeamDialog> {
  onDelete?: (team: RecordIdentity) => void;
  disabled?: boolean;
}
export function TeamDialog(props: IProps) {
  const { mode, values, isOpen, disabled, onOpen, onCommit, onDelete } = props;
  const { pathname } = useLocation();
  const organizations = useOrbitData<OrganizationD[]>('organization');
  const projects = useOrbitData<ProjectD[]>('project');
  const [name, setName] = React.useState('');
  const [defaultParams, setDefaultParams] = React.useState('');
  const [view, setView] = useState('');
  const { setParam } = useJsonParams();
  const [changed, setChanged] = React.useState(false);
  const ctx = React.useContext(TeamContext);
  const { personalTeam } = ctx.state;
  const t: ICardsStrings = useSelector(cardsSelector, shallowEqual);
  const [memory] = useGlobal('memory');
  const [errorReporter] = useGlobal('errorReporter');
  const [process, setProcess] = useState<string>();
  const [processOptions, setProcessOptions] = useState<OptionType[]>([]);
  const savingRef = useRef(false);
  const [saving, setSavingx] = useState(false);
  const recordingRef = useRef(false);
  const [recording, setRecordingx] = useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [features, setFeatures] = useState<IFeatures>({});
  // Add mode only: edit mode saves voices to the team's defaults directly.
  const [ttsVoices, setTtsVoices] = useState<TtsVoiceSettings>();
  const { toolsChanged, clearRequested } = useContext(UnsavedContext).state;
  const waitForToolSaves = useWaitForToolSaves();
  const bibleSettings = useBibleSettings(values?.team, isOpen);
  const { canUserPublish } = useUserCanPublish();
  const { showMessage } = useSnackBar();

  const teamHasProject = useMemo(() => {
    const teamId = values?.team?.id;
    if (!teamId) return false;
    return projects.some((p) => related(p, 'organization') === teamId);
  }, [projects, values?.team?.id]);

  const [workflowProgression, setWorkflowProgression] = useState<string>(
    WorkflowProgression.Passage
  );
  const [permissions, setPermissions] = useState(false);
  const [savedPermission, setSavedPermission] = useState(false);
  const [resetProjects, setResetProjects] = useState(false);

  const { getDefault } = useOrgDefaults();
  const reset = () => {
    setName('');
    setDefaultParams('');
    setChanged(false);
    setProcess(undefined);
    setSaving(false);
    setConfirm(false);
    setWorkflowProgression(WorkflowProgression.Passage);
    setPermissions(false);
    setFeatures({});
    setTtsVoices(undefined);
    onOpen && onOpen(false);
    Object.keys(toolsChanged).forEach((t) => clearRequested(t));
  };
  const handleClose = () => {
    if (changed) {
      setConfirm(true);
    } else reset();
  };
  const dontDoIt = () => {
    setConfirm(false);
  };
  const setSaving = (saving: boolean) => {
    setSavingx(saving);
    savingRef.current = saving;
  };
  const setRecording = (recording: boolean) => {
    setRecordingx(recording);
    recordingRef.current = recording;
  };
  const handleCommit = (process: string | undefined) => async () => {
    if (savingRef.current) return;
    setSaving(true);
    try {
      await waitForToolSaves();
    } catch (err) {
      logError(Severity.error, errorReporter, err as Error);
      showMessage((err as Error).message);
      setSaving(false);
      return;
    }
    const current =
      mode === DialogMode.edit && values?.team
        ? values.team
        : ({ attributes: {} } as OrganizationD);
    // Dialogs opened from TeamSettings (voice conversion, Reference Text
    // voices) save org defaults straight to memory, so start from the
    // record there rather than the copy this dialog opened with.
    const latest = current.id
      ? (findRecord(memory, 'organization', current.id) as
          OrganizationD | undefined)
      : undefined;
    let df = setParam(
      orgDefaultWorkflowProgression,
      workflowProgression,
      latest?.attributes?.defaultParams ??
        current.attributes?.defaultParams ??
        defaultParams
    );
    df = setParam(orgDefaultFeatures, features, df);
    df = setParam(orgDefaultPermissions, permissions, df);
    // The language picked in the publishing section; df above starts from the
    // saved record, which does not have it yet.
    const langProps = (
      JSON.parse(defaultParams || '{}') as Record<string, unknown>
    )[orgDefaultLangProps];
    if (langProps !== undefined)
      df = setParam(orgDefaultLangProps, langProps, df);
    if (ttsVoices) {
      df = setParam(orgDefaultTtsVoices, ttsVoices.ranking, df);
      df = setParam(orgDefaultTtsFilterRefText, ttsVoices.filter, df);
    }
    const team = {
      ...current,
      attributes: {
        ...current.attributes,
        name: name.trim(),
        defaultParams: df,
      },
    } as OrganizationD;

    onCommit(
      {
        team,
        ...bibleSettings.getSaveValues(team.id),
        process: process || defaultWorkflow,
        resetProjectPermissions: resetProjects,
      },
      async () => {
        reset();
      }
    );
  };
  const setValue = (what: string, value: string, init?: boolean) => {
    // The language is both the team default and the Bible's.
    if (what === pubDataLangProps)
      setDefaultParams(
        setParam(orgDefaultLangProps, value, defaultParams) || ''
      );
    if (!bibleSettings.setValue(what, value))
      switch (what) {
        case orgDefaultWorkflowProgression:
          setWorkflowProgression(value);
          break;
        case orgDefaultPermissions:
          const newPermission = value === 'true';
          setPermissions(newPermission);
          setResetProjects(newPermission !== savedPermission && !newPermission);
          break;
        case 'noNoise':
        case 'deltaVoice':
        case 'aiTranscribe':
        case 'normalize':
          setFeatures({ ...features, [what]: value === 'true' });
          break;
        case 'refresh':
          break;
        default:
          return;
      }
    if (!init) {
      setChanged(true);
    }
  };

  const handleTtsVoices = (value: TtsVoiceSettings) => {
    setTtsVoices(value);
    setChanged(true);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.persist();
    if (values?.team.attributes.name !== e.target.value) setChanged(true);
    setName(e.target.value);
  };

  const handleDelete = () => {
    if (savingRef.current) return;
    setSaving(true);
    const team = { ...values?.team } as RecordIdentity;
    onDelete && onDelete(team);
    setSaving(false);
  };

  const handleProcess = (e: any) => {
    setProcess(e.target.value);
    if (e.target.value?.toLowerCase() === 'bold') {
      showMessage(t.boldProcessInfo, AlertSeverity.Info);
      setWorkflowProgression(WorkflowProgression.Step);
      setFeatures({ ...features, aiTranscribe: true });
      setTtsVoices(undefined);
    }
  };

  const nameInUse = (newName: string): boolean => {
    const trimmed = newName.trim();
    if (trimmed === '') return false;
    if (trimmed === (values?.team?.attributes?.name ?? '').trim()) return false;
    return Boolean(
      organizations.find((o) => (o?.attributes?.name ?? '').trim() === trimmed)
    );
  };

  useEffect(() => {
    if (isOpen) {
      if (!defaultParams) {
        setDefaultParams(values?.team.attributes?.defaultParams || '{}');

        if (values?.team) {
          const wfp = getDefault(orgDefaultWorkflowProgression, values.team);
          setWorkflowProgression(
            wfp === WorkflowProgression.Step
              ? WorkflowProgression.Step
              : WorkflowProgression.Passage
          );
          setFeatures(getDefault(orgDefaultFeatures, values.team) as IFeatures);
          const permission =
            getDefault(orgDefaultPermissions, values.team) ?? false; //if default is true use this values.team.id !== personalTeam
          setPermissions(permission as boolean);
          setSavedPermission(permission as boolean);
          setName(values.team.attributes?.name || '');
        }
      }
    } else reset();

    if (isOpen && mode === DialogMode.add && processOptions.length === 0) {
      const opts = findRecords(memory, 'workflowstep');
      const newProcess = opts.reduce((prev, cur) => {
        return prev.indexOf(cur.attributes.process) !== -1
          ? prev
          : prev.concat(cur.attributes.process);
      }, Array<string>());
      setProcessOptions(
        newProcess.map((p) => ({
          value: p,
          label: t.getString(p)?.replace('{0}', Render) || p,
        }))
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, isOpen]);

  if (view !== '' && view !== pathname) {
    return <StickyRedirect to={view} />;
  }

  return (
    <div>
      <Dialog
        id="teamDialog"
        open={isOpen}
        onClose={saving ? undefined : handleClose}
        aria-labelledby="teamDlg"
        disableEnforceFocus
      >
        <DialogTitle id="teamDlg">
          {mode === DialogMode.add
            ? t.addTeam
            : onDelete
              ? t.teamSettings
              : t.personalSettings}
        </DialogTitle>
        <DialogContent>
          {saving && <LinearProgress id="busy" variant="indeterminate" />}
          {values?.team.id !== personalTeam && (
            <TextField
              autoFocus
              margin="dense"
              id="teamName"
              label={t.teamName}
              value={name}
              helperText={
                !saving && name.trim() && nameInUse(name) && t.nameInUse
              }
              required
              onChange={handleChange}
              fullWidth
              disabled={saving}
            />
          )}
          <TeamSettings
            mode={mode}
            team={values?.team}
            values={{ features, workflowProgression, permissions }}
            setValue={setValue}
            ttsVoices={ttsVoices}
            setTtsVoices={mode === DialogMode.add ? handleTtsVoices : undefined}
            process={
              mode === DialogMode.add ? process || defaultWorkflow : undefined
            }
            disabled={saving}
          />
          {mode !== DialogMode.add && canUserPublish && (
            <PublishExpansion
              t={t}
              team={values?.team}
              onChanged={setChanged}
              onRecording={setRecording}
              setValue={setValue}
              disabled={saving}
              {...bibleSettings.expansionProps}
            />
          )}
          {mode === DialogMode.add && (
            <TextField
              id="process"
              select
              label={t.process}
              value={
                processOptions
                  .map((o) => o.value)
                  .includes(process || defaultWorkflow)
                  ? process || defaultWorkflow
                  : ''
              }
              onChange={handleProcess}
              disabled={saving}
              sx={{ my: 2, width: '300px' }}
            >
              {processOptions
                .sort((i, j) => (i.label <= j.label ? -1 : 1))
                .map((o: OptionType, i) => (
                  <MenuItem key={i} value={o.value}>
                    {o.label}
                  </MenuItem>
                ))}
            </TextField>
          )}
          {mode === DialogMode.edit && values?.team.id !== personalTeam && (
            <div>
              <DeleteExpansion
                title={t.deleteTeam}
                explain={t.explainTeamDelete}
                handleDelete={handleDelete}
                inProgress={saving}
              />
            </div>
          )}
        </DialogContent>
        <DialogActions>
          {isElectron && (
            <Button
              disableTypography
              id="burrito"
              onClick={() => setView(`/burrito/${values?.team.id}`)}
              disabled={!teamHasProject}
            >
              <BurritoLogo />
            </Button>
          )}
          <GrowingSpacer />
          <Button
            id="teamCancel"
            onClick={handleClose}
            color="primary"
            disabled={saving}
          >
            {t.cancel}
          </Button>
          <Button
            id="teamCommit"
            onClick={handleCommit(process)}
            color="primary"
            disabled={
              disabled ||
              recording ||
              saving ||
              !name.trim() ||
              nameInUse(name) ||
              !changed ||
              bibleSettings.hasInvalidId
            }
          >
            {mode === DialogMode.add ? t.add : t.save}
          </Button>
        </DialogActions>
        {confirm && (
          <Confirm
            text={t.closeNoSave}
            no={t.cancel}
            noResponse={dontDoIt}
            yes={t.yes}
            yesResponse={reset}
          />
        )}
      </Dialog>
    </div>
  );
}

export default TeamDialog;
