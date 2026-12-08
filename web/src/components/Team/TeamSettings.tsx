import React, { useEffect, useState } from 'react';
import {
  DialogMode,
  ICardsStrings,
  ISharedStrings,
  ITtsVoicesStrings,
  Organization,
} from '../../model';
import {
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Box,
  styled,
  AccordionDetailsProps,
  FormLabel,
  Stack,
  FormControl,
  FormControlLabel,
  Checkbox,
  IconButton,
  Typography,
  Badge,
  Button,
  Tooltip,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Options } from '../../control';
import { TeamContext } from '../../context/TeamContext';
import SettingsIcon from '@mui/icons-material/Settings';
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver';
import BigDialog from '../../hoc/BigDialog';
import { BigDialogBp } from '../../hoc/BigDialogBp';
import SelectSponsor from '../../business/voice/SelectSponsor';
import { shallowEqual, useSelector } from 'react-redux';
import {
  cardsSelector,
  sharedSelector,
  ttsVoicesSelector,
} from '../../selector';
import { useGlobal } from '../../context/useGlobal';
import {
  isBoldTeamWorkflow,
  orgDefaultPermissions,
  orgDefaultWorkflowProgression,
  useRole,
  useTeamWorkflowProcess,
  WorkflowProgression,
} from '../../crud';
import { isElectron } from '../../../api-variable';

import { FeatureSlug } from './FeatureSlug';
import ReferenceTextVoicesDialog, {
  type TtsVoiceSettings,
} from './ReferenceTextVoices/ReferenceTextVoicesDialog';

const Details = styled(AccordionDetails)<AccordionDetailsProps>(
  ({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    '& .MuiBox-root': {
      paddingTop: theme.spacing(0),
    },
  })
);

export interface IFeatures {
  noNoise?: boolean;
  deltaVoice?: boolean;
  aiTranscribe?: boolean;
  [key: string]: any;
}

interface IValues {
  features: IFeatures;
  workflowProgression: string;
  permissions: boolean;
}

interface IProps {
  mode: DialogMode;
  team?: Organization;
  values: IValues;
  setValue: (what: string, value: string, init?: boolean) => void;
  /** Voice settings for a team not yet added; saved with the team. */
  ttsVoices?: TtsVoiceSettings;
  setTtsVoices?: (value: TtsVoiceSettings) => void;
  /** Selected workflow process while adding a team (no org steps yet). */
  process?: string;
  /** Locks every setting, e.g. while the team saves. */
  disabled?: boolean;
}

export function TeamSettings(props: IProps) {
  const {
    mode,
    team,
    values,
    setValue,
    ttsVoices,
    setTtsVoices,
    process,
    disabled,
  } = props;
  const ctx = React.useContext(TeamContext);
  const [permissions, setPermissions] = useState(true);
  const [voiceVisible, setVoiceVisible] = useState(false);
  const [ttsVoicesVisible, setTtsVoicesVisible] = useState(false);
  const [, setOrg] = useGlobal('organization');
  const [offline] = useGlobal('offline'); //verified this is not used in a function 2/18/25
  const [offlineOnly] = useGlobal('offlineOnly'); //verified this is not used in a function 2/18/25
  const { userIsOrgAdmin } = useRole();
  const { personalTeam } = ctx.state;
  const t: ICardsStrings = useSelector(cardsSelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const tv: ITtsVoicesStrings = useSelector(ttsVoicesSelector, shallowEqual);
  const isAdd = mode === DialogMode.add;
  const teamWorkflow = useTeamWorkflowProcess(team?.id);
  // Bold has no Internalize step, so Reference Text Voices do not apply.
  const isBold = isAdd
    ? isBoldTeamWorkflow(process)
    : isBoldTeamWorkflow(teamWorkflow);
  // Admins of this team, not the selected one that canSetOrgDefault checks.
  // TT-7829: none for offline-only; the Reference Texts they voice are read
  // through our API, which needs a login.
  const showTtsVoices =
    !offlineOnly &&
    !isBold &&
    (isAdd ? !!setTtsVoices : !!team?.id && userIsOrgAdmin(team.id));
  // Same online rule as canSetOrgDefault.
  const canSetTtsVoices = !offline;
  const workflowOptions = [
    t.workflowProgressionPassage,
    t.workflowProgressionStep,
  ];
  const [workflowProgression, setWorkflowProgression] = useState(
    values?.workflowProgression ?? WorkflowProgression.Passage
  );

  useEffect(() => {
    setOrg(team?.id ?? '');
    return () => {
      setOrg('');
    };
    // DO NOT ADD SETORG!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team?.id]);

  useEffect(() => {
    setWorkflowProgression(
      values?.workflowProgression ?? WorkflowProgression.Passage
    );
  }, [values?.workflowProgression]);

  useEffect(() => {
    setPermissions(values?.permissions);
  }, [values?.permissions]);

  const setProgression = (label: string) => {
    // map localized label back to the stable key
    const val =
      label === t.workflowProgressionStep
        ? WorkflowProgression.Step
        : WorkflowProgression.Passage;
    setWorkflowProgression(val);
    setValue(orgDefaultWorkflowProgression, val);
  };

  const handleFeatures = (feat: string) => (_e: any, checked: boolean) => {
    setValue(feat, checked?.toString());
  };

  const handleRefresh = () => {
    setValue('refresh', '');
  };
  const handlePermissionSwitch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setValue(orgDefaultPermissions, e.target.checked.toString());
    setPermissions(e.target.checked);
  };
  return (
    <Box sx={{ width: '100%', my: 1 }}>
      <Accordion>
        <AccordionSummary
          expandIcon={<ExpandMoreIcon />}
          aria-controls="panel0a-content"
          id="panel0a-header"
        >
          {t.settings}
        </AccordionSummary>
        <Details id="panel0a-content">
          {/* FormControl passes disabled to the checkboxes and radios inside */}
          <FormControl disabled={disabled} fullWidth>
            <Stack spacing={1}>
              {team?.id !== personalTeam && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={permissions}
                      onChange={handlePermissionSwitch}
                    />
                  }
                  labelPlacement="end"
                  label={t.projectPermissions}
                />
              )}
              <Options
                label={t.workflowProgression}
                defaultValue={
                  workflowProgression === WorkflowProgression.Step
                    ? t.workflowProgressionStep
                    : t.workflowProgressionPassage
                }
                options={workflowOptions}
                onChange={setProgression}
              />
              {showTtsVoices && (
                <Box>
                  <Tooltip title={canSetTtsVoices ? '' : ts.mustBeOnline}>
                    {/* span keeps the tooltip on a disabled button */}
                    <span>
                      <Button
                        id="ttsVoices"
                        variant="outlined"
                        startIcon={<RecordVoiceOverIcon />}
                        disabled={!canSetTtsVoices || disabled}
                        onClick={() => setTtsVoicesVisible(true)}
                      >
                        {tv.title}
                      </Button>
                    </span>
                  </Tooltip>
                </Box>
              )}

              <FormControl
                component="fieldset"
                disabled={disabled}
                sx={{ border: '1px solid grey', mr: 1, px: 2 }}
              >
                <FormLabel sx={{ color: 'secondary.main' }}>
                  {t.experimentalFeatures}
                </FormLabel>
                {!offline && (
                  <Stack direction="row" spacing={1}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={
                            values?.features?.[FeatureSlug.NoNoise] ?? false
                          }
                          onChange={handleFeatures(FeatureSlug.NoNoise)}
                        />
                      }
                      label={
                        <Badge badgeContent={ts.ai}>{t.reduceNoise}</Badge>
                      }
                    />
                  </Stack>
                )}
                {!offline && (
                  <Stack direction="row" spacing={1}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={
                            values?.features?.[FeatureSlug.DeltaVoice] ?? false
                          }
                          onChange={handleFeatures(FeatureSlug.DeltaVoice)}
                        />
                      }
                      label={
                        <Badge badgeContent={ts.ai}>{t.convertVoice}</Badge>
                      }
                    />
                    {mode !== DialogMode.add && (
                      <IconButton
                        onClick={() => setVoiceVisible(true)}
                        disabled={
                          !values?.features?.[FeatureSlug.DeltaVoice] ||
                          disabled
                        }
                      >
                        <SettingsIcon />
                      </IconButton>
                    )}
                  </Stack>
                )}
                {!offline && (
                  <Stack direction="row" spacing={1}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={
                            values?.features?.[FeatureSlug.AiTranscribe] ??
                            false
                          }
                          onChange={handleFeatures(FeatureSlug.AiTranscribe)}
                        />
                      }
                      label={
                        <Badge badgeContent={ts.ai}>{t.recognizeSpeech}</Badge>
                      }
                    />
                  </Stack>
                )}
                {isElectron && (
                  <Stack direction="row" spacing={1}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={
                            values?.features?.[FeatureSlug.Normalize] ?? false
                          }
                          onChange={handleFeatures(FeatureSlug.Normalize)}
                        />
                      }
                      label={t.normalize}
                    />
                  </Stack>
                )}
              </FormControl>
            </Stack>
          </FormControl>
        </Details>
      </Accordion>

      <BigDialog
        title={t.convertVoiceSettings}
        isOpen={voiceVisible}
        onOpen={() => setVoiceVisible(false)}
        description={<Typography>{t.convertPrompt}</Typography>}
        bp={BigDialogBp.sm}
      >
        <SelectSponsor
          team={team}
          refresh={handleRefresh}
          onOpen={() => setVoiceVisible(false)}
        />
      </BigDialog>
      {ttsVoicesVisible && isAdd && (
        <ReferenceTextVoicesDialog
          value={ttsVoices}
          onSave={setTtsVoices}
          onClose={() => setTtsVoicesVisible(false)}
        />
      )}
      {ttsVoicesVisible && !isAdd && team?.id && (
        <ReferenceTextVoicesDialog
          team={team.id}
          onClose={() => setTtsVoicesVisible(false)}
        />
      )}
    </Box>
  );
}

export default TeamSettings;
