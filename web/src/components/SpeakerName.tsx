import * as React from 'react';
import { useGlobal } from '../context/useGlobal';
import { ICommunityStrings, ISharedStrings, MediaFileD } from '../model';
import TextField from '@mui/material/TextField';
import Autocomplete, {
  AutocompleteCloseReason,
  createFilterOptions,
} from '@mui/material/Autocomplete';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import IntellectualProperty from '../model/intellectualProperty';
import ProvideRights from './ProvideRights';
import { communitySelector, sharedSelector } from '../selector';
import { shallowEqual, useSelector } from 'react-redux';
import { ArtifactTypeSlug, findRecord, related } from '../crud';
import { Typography, Stack } from '@mui/material';
import { useOrbitData } from '../hoc/useOrbitData';
import { useSnackBar } from '../hoc/SnackBar';
import { Button } from '../control/Button';

export interface NameOptionType {
  inputValue?: string;
  name: string;
}

const filter = createFilterOptions<NameOptionType>();

const SPEAKER_CANCEL_ID = 'speakerCancel';
// Upload dialog's Cancel button (MediaUploadContent / AudioTab).
const UPLOAD_CANCEL_ID = 'uploadCancel';

/** Non-empty trimmed name, or null if the value is missing / whitespace-only. */
export function normalizedSpeakerName(
  raw: string | undefined | null
): string | null {
  if (raw == null) return null;
  const t = raw.trim();
  return t.length === 0 ? null : t;
}

/** The speaker whose name matches `name`, ignoring case and outer spaces. */
export function findSpeaker(speakers: NameOptionType[], name: string) {
  const normalized = normalizedSpeakerName(name);
  if (!normalized) return undefined;
  const n = normalized.toLocaleLowerCase();
  return speakers.find((s) => {
    const sn = normalizedSpeakerName(s.name);
    return sn != null && sn.toLocaleLowerCase() === n;
  });
}

/** Text for an option: typed text, an "Add …" option's name, or a speaker. */
export const getOptionLabel = (option: string | NameOptionType) => {
  if (typeof option === 'string') {
    return option;
  }
  if (option.inputValue) {
    return option.inputValue;
  }
  return option.name;
};

type ISelectDialogProps = Pick<
  IProps,
  'name' | 'planId' | 'noNewVoice' | 'team' | 'aiip'
> & {
  open: boolean;
  speakers: NameOptionType[];
  onCommit: (name: string) => void;
  onCancel: () => void;
};

function SpeakerSelectDialog({
  open,
  name,
  speakers,
  planId,
  noNewVoice,
  team,
  aiip,
  onCommit,
  onCancel,
}: ISelectDialogProps) {
  // A new speaker (not yet on the list) the user picked; it becomes the
  // speaker only once rights are provided. null = nothing pending.
  const [pendingSpeaker, setPendingSpeaker] = React.useState<string | null>(
    null
  );
  const value = React.useMemo<NameOptionType>(
    () => ({ name: pendingSpeaker ?? name }),
    [pendingSpeaker, name]
  );
  const typedTextRef = React.useRef<string>('');
  const { showMessage } = useSnackBar();
  const t: ICommunityStrings = useSelector(communitySelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);

  // rights given now or "later"
  const handleRightsProvided = () => {
    if (pendingSpeaker) onCommit(pendingSpeaker);
  };

  const handleNameChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    typedTextRef.current = event.target.value;
  };

  const handleSelect = (newValue: string | NameOptionType | null) => {
    const nextName = normalizedSpeakerName(getOptionLabel(newValue ?? ''));
    // Handled now; don't re-select it on a later blur.
    typedTextRef.current = '';
    // Cleared / empty: nothing pending, keep dialog open.
    if (!nextName) {
      setPendingSpeaker(null);
      return;
    }

    if (findSpeaker(speakers, nextName)) {
      onCommit(nextName);
      return;
    }

    if (noNewVoice) {
      showMessage(t.noVoiceCreation);
      setPendingSpeaker(null);
      return;
    }
    setPendingSpeaker(nextName);
  };

  const handleLeave = (
    event: React.SyntheticEvent,
    reason: AutocompleteCloseReason
  ) => {
    const nextFocus = (event as React.FocusEvent).relatedTarget;
    const nextFocusId =
      nextFocus instanceof HTMLElement ? nextFocus.id : undefined;
    if (
      reason === 'blur' &&
      typedTextRef.current &&
      nextFocusId !== UPLOAD_CANCEL_ID &&
      nextFocusId !== SPEAKER_CANCEL_ID
    )
      handleSelect(typedTextRef.current);
  };

  return (
    <Dialog
      open={open}
      onClose={(_event, reason) => {
        if (reason !== 'backdropClick') onCancel();
      }}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle>
        <Stack direction="row" spacing={1} alignItems="center">
          <SupportAgentIcon />
          <span>{t.selectSpeaker}</span>
        </Stack>
      </DialogTitle>
      <DialogContent>
        <Autocomplete
          value={value}
          onChange={(_event, newValue) => handleSelect(newValue)}
          onClose={handleLeave}
          filterOptions={(options, params) => {
            const filtered = filter(options, params);

            const { inputValue } = params;
            const trimmed = normalizedSpeakerName(inputValue);
            const isExisting =
              trimmed != null &&
              options.some(
                (option) => normalizedSpeakerName(option.name) === trimmed
              );
            if (trimmed && !isExisting) {
              filtered.push({
                inputValue: trimmed,
                name: t.addSpeaker.replace('{0}', trimmed),
              });
            }

            return filtered;
          }}
          selectOnFocus
          clearOnBlur
          handleHomeEndKeys
          id="speaker-name"
          options={speakers}
          getOptionLabel={getOptionLabel}
          renderOption={(props, option, state) => (
            <li {...props} key={`spkr-opt-${state.index}`}>
              {option.name}
            </li>
          )}
          sx={{ width: '100%', marginTop: '5px' }}
          freeSolo
          renderInput={(params) => {
            const { size, InputLabelProps, ...restParams } = params;
            const { className, ...restInputLabelProps } = InputLabelProps || {};
            return (
              <TextField
                required
                {...restParams}
                {...(size && { size })}
                slotProps={{
                  inputLabel: {
                    ...restInputLabelProps,
                    ...(className && { className }),
                  },
                }}
                label={t.speaker}
                onChange={handleNameChange}
              />
            );
          }}
        />
        {pendingSpeaker && (
          <>
            <Typography sx={{ my: 2 }}>
              {aiip ? t.voiceRights : t.releaseRights}
            </Typography>
            <ProvideRights
              planId={planId}
              speaker={pendingSpeaker}
              recordType={ArtifactTypeSlug.IntellectualProperty}
              onRights={handleRightsProvided}
              team={team}
              aiip={aiip}
            />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button id={SPEAKER_CANCEL_ID} onClick={onCancel}>
          {ts.cancel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface IProps {
  name: string;
  planId?: string;
  noNewVoice?: boolean | undefined;
  onChange?: ((name: string) => void) | undefined;
  onRights?: ((hasRights: boolean) => void) | undefined;
  team?: string | undefined;
  aiip: boolean;
  disabled?: boolean | undefined;
}

export function SpeakerName({
  name,
  planId,
  noNewVoice,
  onChange,
  onRights,
  team,
  aiip,
  disabled,
}: IProps) {
  const ipRecs = useOrbitData<IntellectualProperty[]>('intellectualproperty');
  const [showSelectDialog, setShowSelectDialog] = React.useState(false);
  // Bumped on each open so the dialog remounts with fresh pending state.
  const [dialogKey, setDialogKey] = React.useState(0);
  const [organization] = useGlobal('organization');
  const [memory] = useGlobal('memory');
  const t: ICommunityStrings = useSelector(communitySelector, shallowEqual);

  const speakers = React.useMemo((): NameOptionType[] => {
    const orgId = team || organization;
    const orgIp = ipRecs.filter((r) => related(r, 'organization') === orgId);

    const newSpeakers: NameOptionType[] = [];
    if (aiip) {
      orgIp.forEach((r) => {
        const mediaRec = findRecord(
          memory,
          'mediafile',
          related(r, 'releaseMediafile')
        ) as MediaFileD;
        if (mediaRec?.attributes?.transcription) {
          newSpeakers.push({ name: r.attributes.rightsHolder });
        }
      });
    } else {
      newSpeakers.push(
        ...orgIp.map((r) => ({ name: r.attributes.rightsHolder }))
      );
    }

    newSpeakers.sort((a, b) => a.name.localeCompare(b.name));
    return newSpeakers;
  }, [ipRecs, team, organization, aiip, memory]);

  // TODO cleanup: this effect pushes derived info ("name is a known rights
  // holder") into parent state. Parents should derive it instead, e.g. extract
  // the speakers list into a hook and compute hasRights from it, or have every
  // parent trust a preselected speaker (SelectVoice doesn't: it relies on this
  // effect to enable Convert for its saved default voice). Do it
  // with the speaker-rights consistency follow-up, since it changes how parents
  // track rights.
  React.useEffect(() => {
    if (findSpeaker(speakers, name)) {
      onRights?.(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speakers, name]);

  const handleOpenSelectDialog = () => {
    setDialogKey((k) => k + 1);
    setShowSelectDialog(true);
  };

  const handleCommit = (newName: string) => {
    setShowSelectDialog(false);
    onChange?.(newName);
    onRights?.(true);
  };

  const handleCancel = () => {
    setShowSelectDialog(false);
  };

  const buttonText = name?.trim() === '' ? t.selectSpeaker + '...' : name;

  return (
    <>
      <Button
        color={name?.trim() === '' ? 'primary' : 'secondary'}
        disabled={disabled}
        startIcon={<SupportAgentIcon />}
        onClick={handleOpenSelectDialog}
      >
        {buttonText}
      </Button>
      <SpeakerSelectDialog
        key={dialogKey}
        open={showSelectDialog}
        name={name}
        speakers={speakers}
        planId={planId}
        noNewVoice={noNewVoice}
        team={team}
        aiip={aiip}
        onCommit={handleCommit}
        onCancel={handleCancel}
      />
    </>
  );
}

export default SpeakerName;
