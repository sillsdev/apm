import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useGlobal } from '../../context/useGlobal';
import Confirm from '../AlertDialog';
import {
  TextField,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  LinearProgress,
  Alert,
} from '@mui/material';
import {
  OrganizationD,
  IDialog,
  DialogMode,
  ICardsStrings,
  IPublishLevelStrings,
  OptionType,
  BibleD,
  ProjectD,
} from '../../model';
import { shallowEqual, useSelector } from 'react-redux';
import { cardsSelector, publishLevelSelector } from '../../selector';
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
  pubDataCopyright,
  pubDataLangProps,
  pubDataNoteLabel,
  related,
  resolveBibleForSave,
  useBible,
  useOrgDefaults,
} from '../../crud';
import PublishExpansion from '../PublishExpansion';
import { UnsavedContext } from '../../context/UnsavedContext';
import { useUserCanPublish, useJsonParams, waitForIt } from '../../utils';
import { useOrbitData } from '../../hoc/useOrbitData';
import { RecordIdentity } from '@orbit/records';
import TeamSettings from './TeamSettings';
import type { TtsVoiceSettings } from './ReferenceTextVoices/ReferenceTextVoicesDialog';
import { Akuo, ObtHelps, Render } from '../../assets/brands';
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
  /** Opened from publish because the team has no Bible: warn, open the Bible
   * settings, and allow only publishing changes (even for admins). */
  fromPublish?: boolean;
}
export function TeamDialog(props: IProps) {
  const {
    mode,
    values,
    isOpen,
    disabled,
    fromPublish,
    onOpen,
    onCommit,
    onDelete,
  } = props;
  const { pathname } = useLocation();
  const bibles = useOrbitData<BibleD[]>('bible');
  const organizations = useOrbitData<OrganizationD[]>('organization');
  const projects = useOrbitData<ProjectD[]>('project');
  const [name, setName] = React.useState('');
  const [iso, setIso] = React.useState('');
  const [bible, setBible] = React.useState<BibleD | undefined>(values?.bible);
  const [bibleId, setBibleId] = React.useState('');
  const [readonly, setReadonly] = useState(false);
  const [owner, setOwner] = useState('');
  const [bibleIdError, setBibleIdError] = useState('');
  const [bibleName, setBibleName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [defaultParams, setDefaultParams] = React.useState('');
  const [view, setView] = useState('');
  const bibleMediafileRef = useRef('');
  const isoMediafileRef = useRef('');
  const [publishingData, setPublishingData] = React.useState('{}');
  const { setParam } = useJsonParams();
  const [changed, setChanged] = React.useState(false);
  const ctx = React.useContext(TeamContext);
  const { personalTeam } = ctx.state;
  const t: ICardsStrings = useSelector(cardsSelector, shallowEqual);
  const [memory] = useGlobal('memory');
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
  const { anySaving, toolsChanged, startSave, clearRequested } =
    useContext(UnsavedContext).state;
  const { getBible, getBibleOwner, getOrgBible } = useBible();
  const { canUserPublish } = useUserCanPublish();
  const { showMessage } = useSnackBar();
  const l: IPublishLevelStrings = useSelector(
    publishLevelSelector,
    shallowEqual
  );
  let title = t.teamSettings;
  if (mode === DialogMode.add) title = t.addTeam;
  else if (!onDelete && values?.team.id === personalTeam)
    title = t.personalSettings;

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
    setBibleId('');
    setBibleIdError('');
    setBible(undefined);
    setDescription('');
    setPublishingData('');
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
  const setBibleMediafile = (value: string) => {
    bibleMediafileRef.current = value;
  };
  const setIsoMediafile = (value: string) => {
    isoMediafileRef.current = value;
  };
  const handleCommit = (process: string | undefined) => () => {
    if (savingRef.current) return;
    setSaving(true);
    startSave();
    //wait a beat for the save to register
    setTimeout(() => {
      waitForIt(
        'anySaving',
        () => !anySaving(),
        () => false,
        10000
      ).finally(() => {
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

        let newbible: BibleD | undefined = undefined;
        if (bibleId.length > 0 && bibleIdError === '') {
          const base = resolveBibleForSave(
            bibleId,
            getBible(bibleId),
            bible,
            owner,
            team.id
          );
          if (base)
            newbible = {
              ...base,
              attributes: {
                ...base.attributes,
                bibleId,
                bibleName,
                description,
                iso,
                publishingData,
              },
            } as BibleD;
        }
        onCommit(
          {
            team,
            bible: newbible,
            bibleMediafile: bibleMediafileRef.current,
            isoMediafile: isoMediafileRef.current,
            process: process || defaultWorkflow,
            resetProjectPermissions: resetProjects,
          },
          async () => {
            reset();
          }
        );
      });
    }, 100);
  };
  const setValue = (what: string, value: string, init?: boolean) => {
    switch (what) {
      case 'iso':
        setIso(value);
        break;
      case 'bibleId':
        setBibleId(value);
        break;
      case 'bibleIdError':
        setBibleIdError(value);
        break;
      case 'bibleName':
        setBibleName(value);
        break;
      case 'description':
        setDescription(value);
        break;
      case 'bibleMediafile':
        setBibleMediafile(value);
        break;
      case 'isoMediafile':
        setIsoMediafile(value);
        break;
      case pubDataCopyright:
        setPublishingData(
          setParam(pubDataCopyright, value, publishingData) || ''
        );
        break;
      case pubDataNoteLabel:
        setPublishingData(
          setParam(pubDataNoteLabel, value, publishingData) || ''
        );
        break;
      case pubDataLangProps:
        setDefaultParams(
          setParam(orgDefaultLangProps, value, defaultParams) || ''
        );
        setPublishingData(
          setParam(pubDataLangProps, value, publishingData) || ''
        );
        break;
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
          setBible(getOrgBible(values.team.id));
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

  useEffect(() => {
    if (isOpen)
      if (bibleId && bibleId.length > 5) {
        const existing = getBible(bibleId);
        if (existing) {
          if (bible !== existing) setBible(existing);
        } else if (owner && owner !== values?.team.id) {
          setBible({
            type: 'bible',
            attributes: {
              bibleId,
              bibleName,
              description,
              iso,
              publishingData,
            },
          } as BibleD);
        }
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bibleId]);

  useEffect(() => {
    setReadonly((owner && owner !== values?.team.id) || bibleId.length === 0);
  }, [owner, bibleIdError, bibleId, values]);

  useEffect(() => {
    if (bible) {
      setBibleId(bible.attributes?.bibleId || '');
      setIso(bible?.attributes?.iso || '');
      setBibleName(bible?.attributes?.bibleName || '');
      setDescription(bible?.attributes?.description || '');
      setIsoMediafile(related(bible, 'isoMediafile') as string);
      setBibleMediafile(related(bible, 'bibleMediafile') as string);
      setPublishingData(bible?.attributes?.publishingData || '{}');
      setOwner(bible.id ? getBibleOwner(bible.id) : '');
    } else setOwner('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bible]);

  if (view !== '' && view !== pathname) {
    return <StickyRedirect to={view} />;
  }

  return (
    <div>
      <Dialog
        id="teamDialog"
        open={isOpen}
        onClose={handleClose}
        aria-labelledby="teamDlg"
        disableEnforceFocus
      >
        <DialogTitle id="teamDlg">{title}</DialogTitle>
        <DialogContent>
          {saving && <LinearProgress id="busy" variant="indeterminate" />}
          {fromPublish && (
            <Alert id="bibleRequired" severity="error" sx={{ my: 1 }}>
              {l.bibleRequired.replace('{0}', Akuo).replace('{1}', ObtHelps)}
            </Alert>
          )}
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
              disabled={fromPublish}
              fullWidth
            />
          )}
          {!fromPublish && (
            <TeamSettings
              mode={mode}
              team={values?.team}
              values={{ features, workflowProgression, permissions }}
              setValue={setValue}
              ttsVoices={ttsVoices}
              setTtsVoices={
                mode === DialogMode.add ? handleTtsVoices : undefined
              }
              process={
                mode === DialogMode.add ? process || defaultWorkflow : undefined
              }
            />
          )}
          {mode !== DialogMode.add && canUserPublish && (
            <PublishExpansion
              t={t}
              team={values?.team}
              bible={bible}
              onChanged={setChanged}
              onRecording={setRecording}
              setValue={setValue}
              bibles={bibles}
              expanded={fromPublish}
              readonly={readonly}
              foreignOwner={Boolean(owner && owner !== values?.team.id)}
              ownerName={
                owner && owner !== values?.team.id
                  ? organizations.find((o) => o.id === owner)?.attributes?.name
                  : undefined
              }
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
          {mode === DialogMode.edit &&
            onDelete &&
            values?.team.id !== personalTeam && (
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
          {isElectron && !fromPublish && (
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
              (bibleIdError !== '' && bibleId.length > 0)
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
